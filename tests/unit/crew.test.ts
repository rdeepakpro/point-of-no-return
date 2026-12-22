import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, expect, it } from 'vitest';
import { config, identifier, validate } from '../../src/crew/config.js';
import { retryTime, usage } from '../../src/crew/tirion.js';
import { findings } from '../../src/crew/findings.js';
import { check } from '../../src/crew/diff.js';
import { Events, verify } from '../../src/crew/events.js';
import { lock } from '../../src/crew/lock.js';
import { clerkFacts, facts, report } from '../../src/crew/report.js';
import { order } from '../../src/crew/patrol.js';
import { environment } from '../../src/crew/process.js';
import { land, publish } from '../../src/crew/landing.js';
import type { Job } from '../../src/crew/ports.js';
import { clock, fake, item } from '../fixtures/crew.js';

const roots: string[] = [];
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'night-'));
  roots.push(root);
  return new Events(root, clock());
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true }); });

function openJob(): Job {
  return { ...item, attempt: 1, branch: 'repair', reason: '', feedback: '', loss: '', sha: 'head1', pr: 42,
    after: { ...item.before, verdict: 'SAFE' }, outcome: 'open' };
}

it('checks the remote before treating a stale GitHub head as a changed branch', async () => {
  const c = fake(setup()), job = openJob();
  c.github.find = () => Promise.resolve({ number: 42, head: 'old', state: 'OPEN' });
  c.git.remote = () => Promise.resolve('head1');
  await land(c, job);
  expect(job.outcome).toBe('open');
  c.git.remote = () => Promise.resolve('different');
  await land(c, job);
  expect(job.outcome).toBe('head_changed');
});

it.each(['CLOSED', 'MERGED', 'OPEN'])('does not wait on an unrelated or closed %s PR', async state => {
  const c = fake(setup()), start = c.log.clock.now();
  c.github.find = () => Promise.resolve({ number: state === 'OPEN' ? 99 : 42, head: 'old', state });
  await expect(publish(c, openJob())).rejects.toThrow('Unrelated');
  expect(c.log.clock.now()).toBe(start);
});

it('refuses upstream, path escapes and nonpositive caps', () => {
  const c = config();
  expect(() => validate({ ...c, fork: c.upstream.toUpperCase() })).toThrow('upstream');
  expect(() => validate({ ...c, identity: { name: 'crew', email: 'crew@users.noreply.github.com.example' } })).toThrow('identity');
  expect(() => identifier('../bad')).toThrow();
  expect(() => validate({ ...c, caps: { ...c.caps, models: 0 } })).toThrow();
  expect(Object.keys(environment('tirion'))).not.toContain('GH_TOKEN');
});
it('excludes concurrent crews and reclaims a stale owner', () => {
  const { root } = setup();
  const first = lock(root, () => 'then');
  expect(() => lock(root, () => 'then')).toThrow('locked');
  const release = lock(root, () => 'now');
  first();
  expect(() => lock(root, () => 'now')).toThrow('locked');
  release();
});
it('detects tampering, missing links, elapsed gaps and restarts', async () => {
  const log = setup();
  log.emit('start');
  await log.clock.sleep(50000);
  log.emit('heartbeat');
  await log.clock.sleep(181000);
  log.emit('resume');
  expect(verify(log.rows)).toMatchObject({ gaps: 1, longestMs: 50000 });
  expect(log.rows.map(r => r.type)).toContain('gap');
  expect(() => verify(log.rows.slice(1))).toThrow('chain');
  expect(() => verify(log.rows.map(r => ({ ...r, pid: -1 })))).toThrow('chain');
});
it('archives a torn suffix and chains the recovery event', () => {
  const log = setup();
  log.emit('start');
  appendFileSync(log.root + '/events.jsonl', '{"seq":2');
  const recovered = new Events(log.root, log.clock);
  expect(recovered.rows.at(-1)?.type).toBe('torn');
  expect(existsSync(log.root + '/torn.log')).toBe(true);
  expect(verify(recovered.rows).events).toBe(2);
});
it('discards an invented number and uses the plain report', () => {
  const log = setup();
  log.emit('verdict', { verdict: 'BROKEN' }, 'M:0:scan');
  const data = facts(log.rows, config());
  report(log.root, data, 'Repaired 987654321 items.');
  const markdown = () => readFileSync(log.root + '/report.md', 'utf8');
  expect(markdown()).toContain('discarded');
  expect(markdown()).not.toContain('987654321');
  report(log.root, data, 'Rehearsed 1 migration.');
  expect(markdown()).toContain('Rehearsed 1 migration.');
});
it('separates untouched work, accepted repairs and decisions in the morning report', async () => {
  const log = setup();
  for (const name of ['Ready', 'Landed', 'Pending', 'Failed', 'Interrupted']) {
    log.emit('verdict', { verdict: 'BROKEN' }, `${name}:0:scan`);
  }
  log.emit('verdict', { verdict: 'SAFE' }, 'Healthy:0:scan');
  log.emit('step', { node: 'mend' }, 'Interrupted:1:step');
  log.emit('return', {}, 'Failed:1:return');
  log.emit('outcome', { status: 'exhausted', reason: 'wrong schema' }, 'Failed:3:outcome');
  log.emit('outcome', { status: 'dry_run', kind: 'full' }, 'Ready:1:outcome');
  const loss = '1 row of chat_rollout_user stays lost';
  log.emit('outcome', { status: 'merged', kind: 'partial', loss }, 'Landed:1:outcome');
  log.emit('usage_limit', { retry: log.clock.now() + 7200000 });
  await log.clock.sleep(3900000);
  log.emit('stop');
  const data = facts(log.rows, config());
  expect(clerkFacts(data)).toMatchObject({ repairsAccepted: 2, repairsReturned: 1, lostData: [loss],
    limitWaitHours: 1, limitWaitMinutes: 5 });
  expect(clerkFacts(data).firstDecision).toContain('wrong schema');
  report(log.root, data);
  const md = readFileSync(log.root + '/report.md', 'utf8');
  expect(md).toContain('Ready, not published (dry run)\n\n- Ready:');
  expect(md).toContain(`Rollback crashed; repaired and merged (partial), ${loss}`);
  expect(md).toContain('Not reached\n\n- Pending:');
  expect(md).toContain('1h 5m waiting');
  expect(md).toContain('SAFE before: 1');
  expect(md).not.toContain('Healthy');
  expect(md).not.toContain('→');
  const human = md.split('## Needs a human')[1]?.split('##')[0];
  expect(human).toContain('Failed:');
  expect(human).toContain('Interrupted:');
  expect(human).not.toMatch(/Pending:|Ready:/);
});
it('renders historical truncated differences as prose without inferring a proof', () => {
  const log = setup();
  log.emit('verdict', { verdict: 'BROKEN' }, 'M:0:scan');
  log.emit('outcome', { status: 'exhausted', reason: '[{"changed":{"data":[{"name":"public.t","beforeCount":1,"afterCount":0,' }, 'M:3:outcome');
  expect(facts(log.rows, config()).items[0]).toMatchObject({ reason: '1 row of t stays lost', kind: 'none' });
});
it('bounds provider reset seconds and falls back for missing or invalid times', () => {
  const now = 1797950513000;
  const retry = (value: string) => retryTime(`{"resets_at":${value}}`, now, 500);
  for (const value of ['null', '1797950513', '1797950512', '1798641714', '1797950514000', '1797950514.5']) {
    expect(retry(value)).toBe(now + 500);
  }
  expect(retry('1798641713')).toBe(now + 8 * 86400000 + 30000);
});
it('reads compound durations, token counts and the final completion only', () => {
  const prefix = 'tirion: completed in ';
  expect(usage(prefix + '1m 36s · gpt-6.3-astra · 17,456 input · 177 output')).toEqual({
    model: 'gpt-6.3-astra', input: 17456, output: 177, durationMs: 96000 });
  expect(usage(prefix + '1s\n' + prefix + '1h 2m 3s 456ms · input tokens: 20 · output=9'))
    .toMatchObject({ input: 20, output: 9, durationMs: 3723456 });
  expect(usage(prefix + '2.5s input=100 output=22')).toMatchObject({ input: 100, output: 22, durationMs: 2500 });
  expect(usage('no completion')).toEqual({ model: 'unknown', input: 0, output: 0, durationMs: 0 });
});
it('subtracts shifted SonarJS findings with multiplicity using TypeScript syntax only', () => {
  const before = 'class A { down(n: number) { run(n - n) } }';
  const diff = (after: string) => findings({ before, after, files: ['a.ts'] });
  expect(diff('\n' + before)).toEqual([]);
  expect(diff(before.replace('run(n - n)', 'run(n - n); stop(n - n)'))).toEqual([expect.stringContaining('sonarjs/no-identical-expressions')]);
});
it('prioritizes released breakage then newest first', () => {
  const recent = { ...item, timestamp: 5 };
  const unreleased = { ...recent, before: { ...item.before, released: false } };
  const lossy = { ...recent, before: { ...item.before, verdict: 'LOSSY' as const } };
  expect([lossy, unreleased, item, recent].sort(order)).toEqual([recent, item, unreleased, lossy]);
});
it('allows only the exact imported runner insertion in a parameterless down', () => {
  const original = 'import type { QueryRunner } from "typeorm"; class A { down(): Promise<void> { old() } }';
  const add = (before: string, param = 'queryRunner: QueryRunner') => check('a.ts', { files: ['a.ts'], before,
    after: before.replace('down(', `down(${param}`).replace('old()', 'fix()') });
  expect(add(original)).toBe('');
  expect(add(original.slice(original.indexOf('class')))).toBe('Changed outside down');
  expect(add(original.replace('QueryRunner', 'QueryRunner as Other'))).toBe('Changed outside down');
  expect(add(original.replace('down()', 'down(x: number)'), 'queryRunner: QueryRunner, ')).toBe('Changed outside down');
  for (const param of ['q: QueryRunner', 'queryRunner?: QueryRunner', 'queryRunner: QueryRunner, x: number']) {
    expect(add(original, param)).toBe('Changed outside down');
  }
});
it('compares source outside down exactly and rejects dishonest bodies', () => {
  const before = 'class A { up(){} down(){ old() } }';
  const diff = (after: string) => check('a.ts', { files: ['a.ts'], before, after });
  expect(diff(before.replace('old()', 'fix()'))).toBe('');
  for (const code of ['const queryRunner = arguments[0] as QueryRunner', 'try {} catch {}', 'import("x")', 'require("x")', 'const n: any = 1', '// NOSONAR\nfix()']) {
    expect(diff(before.replace('old()', code))).not.toBe('');
  }
  expect(diff('import x from "x"; ' + before)).not.toBe('');
  expect(diff(before.replace('up()', 'up() '))).not.toBe('');
});
