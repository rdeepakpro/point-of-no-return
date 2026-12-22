import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, expect, it, vi } from 'vitest';
import { config } from '../../src/crew/config.js';
import { github } from '../../src/crew/github.js';
import { matches } from '../../src/crew/lock.js';
import { recoverChild, supervise, type Execute } from '../../src/crew/process.js';
import { sonar } from '../../src/crew/sonar.js';
import { atomic } from '../../src/crew/storage.js';

const roots: string[] = [];
function path() {
  const dir = mkdtempSync(join(tmpdir(), 'process-'));
  roots.push(dir);
  return join(dir, 'child.json');
}
afterEach(() => { for (const dir of roots.splice(0)) rmSync(dir, { recursive: true }); });

it('kills only a matching recorded PID and start time', () => {
  const file = path();
  const stop = vi.fn();
  for (const start of ['old', 'current']) {
    atomic(file, { pid: 100, start });
    const recovered = recoverChild(file, owner => matches(owner, pid => pid === 100 ? 'current' : ''), stop);
    expect(recovered).toBe(start === 'current');
  }
  expect(stop.mock.calls).toEqual([[100]]);
});
it('supervises a script with stdin, output, exit code and a group timeout', async () => {
  const exec = supervise(path(), new AbortController().signal, () => 'fake');
  const result = await exec({ command: process.execPath, args: ['-e', 'process.stdin.pipe(process.stdout); process.exitCode=75'], stdin: 'hello' });
  expect(result).toMatchObject({ exitCode: 75, stdout: 'hello', timedOut: false });
  const script = `require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'inherit'});`;
  const timeout = await exec({ command: process.execPath, args: ['-e', script], timeoutMs: 500 });
  expect(timeout.timedOut).toBe(true);
});
it('targets only the fork and uses an exact-head merge', async () => {
  const args: string[][] = [];
  const exec: Execute = cmd => {
    const call = cmd.args ?? [];
    args.push(call);
    const row = { state: 'MERGED', number: 7, headRefOid: 'head', mergeCommit: { oid: 'merged' } };
    return Promise.resolve({ stdout: JSON.stringify(call.includes('list') ? [row] : row), stderr: '', exitCode: 0, timedOut: false });
  };
  const c = config(), gh = github(c, exec);
  expect(await gh.open('test', 'body')).toBe(7);
  expect(await gh.merge(7, 'head')).toBe('merged');
  await gh.update(7, 'Repair rollback of Example1\n\nVerified');
  expect(args.at(-1)).toEqual(['pr', 'edit', '7', '--title', 'Repair rollback of Example1', '--body',
    'Repair rollback of Example1\n\nVerified', '--repo', c.fork]);
  expect(args.every(a => a.at(-2) === '--repo' && a.at(-1) === c.fork)).toBe(true);
  expect(args[2]).toEqual(['pr', 'merge', '7', '--merge', '--match-head-commit', 'head', '--author-email', c.identity.email, '--repo', c.fork]);
});
it('reads Sonar status, exact SHA and unresolved findings', async () => {
  const query = sonar(config(), new AbortController().signal, url => {
    if (typeof url === 'string' && url.endsWith(`/api/qualitygates/project_status?projectKey=${config().sonar.project}&pullRequest=7`)) {
      return Promise.resolve(Response.json({ projectStatus: { conditions: [
        { status: 'OK', metricKey: 'new_coverage' },
        { status: 'ERROR', metricKey: 'new_duplicated_lines_density', comparator: 'GT', actualValue: '5', errorThreshold: '3' },
      ] } }));
    }
    if (typeof url === 'string' && url.includes('issues/search')) return Promise.resolve(Response.json({ issues: [{ line: 9, rule: 'lint', message: 'fix' }] }));
    return Promise.resolve(Response.json({ pullRequests: [{ key: '7', status: { qualityGateStatus: 'ERROR' }, commit: { sha: 'head' } }] }));
  });
  expect(await query(7)).toEqual({ sha: 'head', status: 'ERROR', issues: 'lint line 9: fix',
    conditions: 'duplicated lines density on new code is 5%, needs at most 3%', coverageOnly: false });
  expect(await query(8)).toMatchObject({ status: 'PENDING', sha: '' });
});
