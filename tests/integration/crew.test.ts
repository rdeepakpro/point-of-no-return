import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { agent } from '../../src/crew/agents.js';
import { Events } from '../../src/crew/events.js';
import { description } from '../../src/crew/landing.js';
import { evidence } from '../../src/crew/rehearsal.js';
import { facts, report } from '../../src/crew/report.js';
import { sonar } from '../../src/crew/sonar.js';
import type { Outcome } from '../../src/rehearsal/verdict.js';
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
const full: Outcome = { verdict: 'SAFE', method: 'transaction', durationMs: 1, unseeded: [], recovery: { kind: 'full', lost: [] } };
const lossy: Outcome = { ...full, verdict: 'LOSSY', recovery: { kind: 'partial', lost: [{ table: 'public.chat_rollout_user', rows: 1 }] } };
function observed(seeded: Outcome, empty = full) {
  return evidence({ ...item, version: 1, network: 'blocked', metadata: null, assumptions: [], durationMs: 2,
    seeded, empty, verdict: seeded.verdict });
}
const partial = observed(lossy);
it('labels a proven partial commit and PR, sends structured evidence to review and counts the merge separately', async () => {
  const c = setup();
  const messages: string[] = [], prompts: string[] = [];
  const { exec } = c, candidate = c.git.candidate.bind(c.git), open = c.github.open.bind(c.github);
  c.exec = cmd => { prompts.push(cmd.stdin ?? ''); return exec(cmd); };
  c.git.candidate = job => {
    if (job.after) messages.push(description(job));
    return candidate(job);
  };
  c.github.open = (branch, body) => { messages.push(body); return open(branch, body); };
  c.engine.one = () => Promise.resolve(partial);
  expect(await status(c)).toBe('merged');
  expect(messages).toHaveLength(2);
  for (const text of messages) {
    expect(text).toMatch(/^Partially repair rollback of Example1\n/);
    expect(text).toContain('1 row of chat_rollout_user stays lost');
    expect(text).toContain('BROKEN → LOSSY');
  }
  expect(prompts[1]).toContain('NOT NULL');
  expect(prompts[1]).toContain('queryRunner: QueryRunner');
  expect(prompts[1]).toContain('Never use arguments');
  expect(prompts[2]).toContain('chat_rollout_user');
  expect(prompts[2]).toContain('partial');
  expect(facts(c.log.rows, c.config)).toMatchObject({ full: 0, partial: 1, safe: 0,
    items: [{ kind: 'partial', loss: '1 row of chat_rollout_user stays lost' }] });
});
it('retains the diagnosis of already partial LOSSY evidence without mending', async () => {
  const c = setup();
  c.engine.scan = () => Promise.resolve([{ ...item, before: partial }]);
  expect(await status(c)).toBe('not_repairable');
  expect(calls(c.log.root)).toEqual(['diagnose']);
  expect(facts(c.log.rows, c.config).items[0]).toMatchObject({ diagnosis: 'missing default', reason: partial.detail });
});
it.each(['LOSSY', 'DRIFT'] as const)('requires SAFE after %s both before and after merging', async verdict => {
  for (const merged of [false, true]) {
    const c = setup();
    c.engine.scan = () => Promise.resolve([{ ...item, before: { ...item.before, verdict } }]);
    c.engine.one = (_, ref) => Promise.resolve(!merged || ref === 'landed' ? partial : observed(full));
    expect(await status(c)).toBe(merged ? 'merged_failed' : 'exhausted');
    expect(calls(c.log.root).includes('inspect')).toBe(merged);
  }
});
it('rejects an unproved empty mode and reports a plain down failure', async () => {
  const c = setup();
  const failure: Outcome = { ...full, verdict: 'BROKEN', recovery: { kind: 'none', lost: [] },
    failure: { phase: 'down', message: 'column "type" contains null values' } };
  expect(observed(failure).detail).toBe('down failed: column "type" contains null values');
  c.engine.one = () => Promise.resolve(observed(lossy, { ...failure, verdict: 'DRIFT' }));
  expect(await status(c)).toBe('exhausted');
  expect(calls(c.log.root)).not.toContain('inspect');
});
it('returns only new local findings before rehearsing or pushing', async () => {
  const c = setup();
  const changes = c.git.changes.bind(c.git);
  c.git.changes = async job => {
    const change = await changes(job);
    return { ...change, after: change.after.replace('restore()', 'restore(n - n)') };
  };
  expect(await status(c)).toBe('exhausted');
  expect(c.log.rows.filter(r => r.type === 'lint').map(r => r.data.count)).toEqual([1, 1, 1]);
  expect(c.log.rows.find(r => r.type === 'return')?.data.reason).toContain('sonarjs/no-identical-expressions');
  expect(calls(c.log.root)).toEqual(['scan', 'diagnose', 'mend', 'mend', 'mend']);
});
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
it('refuses a matching fixture with a failed recovery proof', async () => {
  const c = setup();
  c.engine.one = () => Promise.resolve(observed({ ...full, recovery: { kind: 'none', lost: [] } }));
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
  expect(calls(c.log.root).filter(x => x === 'update')).toHaveLength(1);
});
it('stops on coverage alone and gives the human the actual gate threshold', async () => {
  const c = setup();
  c.sonar = sonar(c.config, c.signal, url => {
    if (typeof url === 'string' && url.includes('issues/search')) return Promise.resolve(Response.json({ issues: [] }));
    if (typeof url === 'string' && url.includes('project_status')) return Promise.resolve(Response.json({ projectStatus: { conditions: [
      { status: 'ERROR', metricKey: 'new_coverage', comparator: 'LT', actualValue: '0.0', errorThreshold: '80' },
    ] } }));
    return Promise.resolve(Response.json({ pullRequests: [{ key: '42', status: { qualityGateStatus: 'ERROR' }, commit: { sha: 'head1' } }] }));
  });
  expect(await status(c)).toBe('gate_failed');
  const reason = 'coverage on new code is 0.0%, needs at least 80%';
  expect(c.log.rows.find(r => r.type === 'sonar')?.data.reason).toBe(reason);
  expect(c.log.rows.some(r => r.type === 'return')).toBe(false);
  expect(calls(c.log.root).filter(call => call === 'mend')).toHaveLength(1);
  report(c.log.root, facts(c.log.rows, c.config));
  const text = readFileSync(join(c.log.root, 'report.md'), 'utf8');
  expect(text.split('## Needs a human')[1]?.split('##')[0]).toContain(reason);
});

it.each([true, false])('retries a stale updated head without repeating work or quarantining: catches up %s', async catches => {
  const c = setup();
  const { sonar: check, github } = c;
  const find = github.find.bind(github);
  c.sonar = () => {
    c.sonar = check;
    return Promise.resolve({ status: 'ERROR', sha: 'head1', issues: 'fix', conditions: 'coverage low', coverageOnly: true });
  };
  let polls = 0;
  github.find = async branch => {
    const pull = await find(branch);
    if (pull?.head === 'head2' && (++polls <= 2 || !catches)) return { ...pull, head: 'head1' };
    return pull;
  };
  const start = c.log.clock.now();
  await queue(c, { ...options, until: start + 180100 });
  expect(c.log.clock.now() - start).toBe(catches ? 6000 : 180100);
  expect(c.log.rows.filter(r => r.type === 'landing_error')).toHaveLength(catches ? 0 : 2);
  expect(c.log.rows.some(r => r.type === 'crash')).toBe(false);
  expect(c.log.rows.find(r => r.type === 'return')?.data.reason).toBe('SonarQube ERROR: coverage low: fix');
  expect(calls(c.log.root).filter(x => x === 'push')).toHaveLength(2);
  expect(calls(c.log.root).includes('merge')).toBe(catches);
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
it.each([false, true])('waits through the provider reset without charging caps (build=%s)', async build => {
  const c = setup(), exec = c.exec;
  c.config.caps.models = 2;
  c.config.caps.mends = 1;
  c.config.patrolMs = 20000;
  const reset = c.log.clock.now() + 60000;
  const error = `provider request failed: [non-retryable] 429 Too Many Requests: {"error":{"type":"usage_limit_reached","message":"The usage limit has been reached","resets_at":${reset / 1000},"resets_in_seconds":2607}}`;
  c.exec = cmd => {
    if (cmd.args?.includes('build') !== build) return exec(cmd);
    c.exec = exec;
    return Promise.resolve({ exitCode: build ? 0 : 1, timedOut: false, stderr: build ? '' : error,
      stdout: build ? JSON.stringify({ exit_classification: 'failure', error }) : '' });
  };
  expect(await status(c)).toBe('merged');
  expect(c.log.clock.now()).toBe(reset + 30000);
  expect(c.log.rows.filter(r => r.type === 'patrol')).toHaveLength(4);
  expect(facts(c.log.rows, c.config).limitWaitMs).toBe(90000);
});
it('lands a pending pull during a limit and keeps the Clerk idle across resume', async () => {
  const c = setup(), sonar = c.sonar;
  c.sonar = () => Promise.resolve({ status: 'OK', sha: 'old', issues: '' });
  await queue(c, { ...options, until: c.log.clock.now() + 50 });
  const retry = c.log.clock.now() + 60000;
  c.log.emit('usage_limit', { retry }, 'Example2:1:diagnose', 'Surveyor');
  c.sonar = sonar;
  await queue(c, options);
  expect(calls(c.log.root)).toContain('merge');
  expect(c.log.clock.now()).toBeLessThan(retry);
  await expect(agent(c, 'Clerk', 'report:0:summary', {})).rejects.toThrow('usage_limit');
  expect(calls(c.log.root)).not.toContain('clerk');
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
for (const [member, marker] of [['Surveyor', 'Diagnose'], ['Inspector', 'Review']] as const) {
  it.each(['usage_limit', 'permission_fail', 'connection_lost'])('propagates %s through the real ' + member + ' agent', async kind => {
    const c = setup();
    const exec = c.exec;
    c.config.timeouts.backoff = 100;
    c.exec = cmd => {
      if (!cmd.stdin?.includes(marker)) return exec(cmd);
      c.exec = exec;
      return Promise.resolve({ exitCode: kind === 'connection_lost' ? 75 : 1, timedOut: false,
        stdout: '', stderr: kind.replace('_', ' ') });
    };
    expect(await status(c)).toBe(kind === 'permission_fail' ? kind : 'merged');
    expect(c.log.rows.some(r => r.member === member && r.type === kind)).toBe(true);
    expect(c.log.rows.filter(r => r.type === 'crash' || r.data.status === 'quarantined')).toEqual([]);
    if (kind === 'connection_lost') expect(c.log.rows.filter(r => r.type === 'reconnect')).toHaveLength(1);
    if (kind === 'usage_limit') expect(c.log.clock.now()).toBeGreaterThanOrEqual(clock().now() + 100);
  });
}
it('quarantines only a repeated unexpected failure', async () => {
  const c = setup();
  c.git.source = () => Promise.reject(new Error('broken adapter'));
  expect(await status(c)).toBe('quarantined');
  expect(c.log.rows.filter(r => r.type === 'crash')).toHaveLength(2);
});
it('rejects LOSSY without engine proof', async () => {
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
  expect(facts(c.log.rows, c.config)).toMatchObject({ full: 1, partial: 0 });
  expect(c.log.rows.filter(r => r.type === 'outcome').map(r => r.data.status)).toEqual(['open', 'merged']);
  expect(calls(c.log.root)).toEqual(['scan', 'diagnose', 'mend', 'preview', 'preview_result', 'candidate', 'rehearse_after', 'inspect', 'commit', 'push', 'open', 'sonar', 'merge', 'rehearse_merged']);
});
