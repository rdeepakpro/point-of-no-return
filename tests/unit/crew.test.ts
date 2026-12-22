import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, expect, it } from 'vitest';
import { config, identifier, validate } from '../../src/crew/config.js';
import { usage } from '../../src/crew/tirion.js';
import { findings } from '../../src/crew/findings.js';
import { check } from '../../src/crew/diff.js';
import { Events, verify } from '../../src/crew/events.js';
import { lock } from '../../src/crew/lock.js';
import { facts, report } from '../../src/crew/report.js';
import { order } from '../../src/crew/patrol.js';
import { environment } from '../../src/crew/process.js';
import { clock, item } from '../fixtures/crew.js';

const roots: string[] = [];
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'night-'));
  roots.push(root);
  return new Events(root, clock());
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true }); });

it('refuses upstream, path escapes and nonpositive caps', () => {
  const c = config();
  expect(() => validate({ ...c, fork: c.upstream.toUpperCase() })).toThrow('upstream');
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
it('renders historical truncated differences as prose without inferring a proof', () => {
  const log = setup();
  log.emit('verdict', { verdict: 'BROKEN' }, 'M:0:scan');
  log.emit('outcome', { status: 'exhausted', reason: '[{"changed":{"data":[{"name":"public.t","beforeCount":1,"afterCount":0,' }, 'M:3:outcome');
  expect(facts(log.rows, config()).items[0]).toMatchObject({ reason: '1 row of t stays lost', kind: 'none' });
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
it('compares source outside down exactly and rejects dishonest bodies', () => {
  const before = 'class A { up(){} down(){ old() } }';
  const diff = (after: string) => check('a.ts', { files: ['a.ts'], before, after });
  expect(diff(before.replace('old()', 'fix()'))).toBe('');
  for (const code of ['try {} catch {}', 'import("x")', 'require("x")', 'const n: any = 1', '// NOSONAR\nfix()']) {
    expect(diff(before.replace('old()', code))).not.toBe('');
  }
  expect(diff('import x from "x"; ' + before)).not.toBe('');
  expect(diff(before.replace('up()', 'up() '))).not.toBe('');
});
