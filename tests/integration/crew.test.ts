import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { agent } from '../../src/crew/agents.js';
import { Events } from '../../src/crew/events.js';
import { queue } from '../../src/crew/queue.js';
import { calls, clock, fake, options, item } from '../fixtures/crew.js';

const roots: string[] = [];
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'crew-'));
  roots.push(root);
  return fake(new Events(root, clock()));
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true }); });

function answers(c: ReturnType<typeof setup>, transform: (answer: string) => string) {
  const exec = c.exec;
  c.exec = async cmd => {
    const result = await exec(cmd);
    return { ...result, stdout: transform(result.stdout) };
  };
}
async function status(c: ReturnType<typeof setup>) {
  await queue(c, options);
  return c.log.rows.findLast(r => r.type === 'outcome')?.data.status;
}
it('records unrepairable loss without mending', async () => {
  const c = setup();
  answers(c, text => text.replace('repairable', 'not'));
  expect(await status(c)).toBe('not_repairable');
  expect(calls(c.log.root)).toEqual(['scan', 'diagnose']);
});
it.each([1, 3])('handles %i Inspector returns', async count => {
  const c = setup();
  let left = count;
  answers(c, text => text.includes('approve') && left-- > 0 ? text.replace('true', 'false') : text);
  expect(await status(c)).toBe(count === 1 ? 'merged' : 'exhausted');
  expect(calls(c.log.root).filter(x => x === 'mend')).toHaveLength(Math.min(3, count + 1));
});
it('refuses changes to other files', async () => {
  const c = setup();
  c.git.changes = () => Promise.resolve({ files: ['other.ts'], before: '', after: '' });
  expect(await status(c)).toBe('exhausted');
  expect(calls(c.log.root)).not.toContain('push');
});
it('never publishes a dry run', async () => {
  const c = setup();
  c.dry = true;
  expect(await status(c)).toBe('dry_run');
  expect(calls(c.log.root)).not.toContain('push');
});
it('returns exact Sonar issues and updates the same PR', async () => {
  const c = setup();
  const sonar = c.sonar;
  c.sonar = pr => {
    c.sonar = sonar;
    return Promise.resolve({ status: 'ERROR', sha: 'head1', issues: 'missing check' + pr });
  };
  expect(await status(c)).toBe('merged');
  expect(calls(c.log.root).filter(x => x === 'open')).toHaveLength(1);
  expect(calls(c.log.root).filter(x => x === 'push')).toHaveLength(2);
});
it.each(['stale', 'missing'])('leaves %s analysis open', async mode => {
  const c = setup();
  c.sonar = () => mode === 'stale' ? Promise.resolve({ status: 'OK', sha: 'old', issues: '' }) : Promise.reject(new Error('offline'));
  expect(await status(c)).toBe('gate_timeout');
  expect(calls(c.log.root)).not.toContain('merge');
});
it('stops a refused Mender attempt', async () => {
  const c = setup();
  answers(c, text => text.replace('success', 'permission_fail'));
  expect(await status(c)).toBe('permission_fail');
});
it('backs off on usage limits and keeps rehearsing', async () => {
  const c = setup();
  const exec = c.exec;
  c.config.timeouts.backoff = 500;
  c.config.patrolMs = 200;
  c.exec = () => {
    c.exec = exec;
    return Promise.resolve({ exitCode: 1, timedOut: false, stdout: '', stderr: 'usage limit' });
  };
  expect(await status(c)).toBe('merged');
  expect(c.log.rows.map(r => r.type)).toContain('patrol');
  expect(c.log.rows.map(r => r.type)).toContain('usage_limit');
});
it('quarantines only a repeated unexpected failure', async () => {
  const c = setup();
  c.git.source = () => Promise.reject(new Error('broken adapter'));
  expect(await status(c)).toBe('quarantined');
  expect(c.log.rows.filter(r => r.type === 'crash')).toHaveLength(2);
});
it('only accepts SAFE after repair', async () => {
  const c = setup();
  c.engine.one = () => Promise.resolve({ ...item.before, verdict: 'LOSSY' });
  expect(await status(c)).toBe('exhausted');
  expect(calls(c.log.root)).not.toContain('inspect');
});
it('retries a malformed envelope and relays Omega tool results', async () => {
  const c = setup();
  const prompts: string[] = [];
  const replies = ['not json', JSON.stringify({ text: '', toolCalls: [{ id: 'e1', name: 'evidence', arguments: {} }] }),
    JSON.stringify({ text: 'Examined evidence', toolCalls: [] })];
  c.exec = cmd => {
    prompts.push(cmd.stdin ?? '');
    return Promise.resolve({ stdout: replies.shift() ?? '', stderr: '', exitCode: 0, timedOut: false });
  };
  expect(await agent(c, 'Clerk', 'test:1:clerk', { fact: 'example' })).toBe('Examined evidence');
  expect(prompts.at(-1)).toContain('"toolCallId":"e1"');
  expect(c.log.rows.filter(r => r.type === 'malformed')).toHaveLength(1);
});
it('reconciles a lost connection without rerunning the Surveyor', async () => {
  const c = setup();
  const exec = c.exec;
  c.config.timeouts.backoff = 25;
  c.exec = cmd => {
    if (!cmd.args?.includes('build')) return exec(cmd);
    c.exec = exec;
    return Promise.resolve({ stdout: '', stderr: '', exitCode: 75, timedOut: false });
  };
  expect(await status(c)).toBe('merged');
  expect(calls(c.log.root).filter(x => x === 'diagnose')).toHaveLength(1);
});
it('lands a rehearsed head and checks the merge', async () => {
  const c = setup();
  await queue(c, options);
  expect(c.log.rows.filter(r => r.type === 'outcome').map(r => r.data.status)).toEqual(['open', 'merged']);
  expect(calls(c.log.root)).toEqual(['scan', 'diagnose', 'mend', 'candidate', 'rehearse_after', 'inspect', 'commit', 'push', 'open', 'sonar', 'merge', 'rehearse_merged']);
});
