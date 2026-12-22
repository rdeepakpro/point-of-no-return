import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, expect, it, vi } from 'vitest';
import { config } from '../../src/crew/config.js';
import { database, Git } from '../../src/crew/git.js';
import { description } from '../../src/crew/landing.js';
import type { Job } from '../../src/crew/ports.js';
import { environment, type Execute } from '../../src/crew/process.js';
import { Engine } from '../../src/crew/rehearsal.js';
import { item } from '../fixtures/crew.js';

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true }); });
const file = `${database}/migration/postgres/1000000000000-M.ts`;
const pin = 'a'.repeat(40), head = 'b'.repeat(40);
const job: Job = { ...item, base: pin, file, reason: 'broken default', loss: 'none', feedback: '', attempt: 1, branch: 'night/test',
  change: { files: [file], before: 'original', after: 'repair' }, after: { ...item.before, verdict: 'SAFE' } };
it('overrides global and inherited identities and refuses a foreign ancestor locally', async () => {
  const root = mkdtempSync(join(tmpdir(), 'identity-'));
  roots.push(root);
  vi.stubEnv('HOME', root);
  try {
    const run = (args: string[], input = '') => execFileSync('git', args, { input, env: environment('git'), encoding: 'utf8' }).trimEnd();
    const git = new Git(config(), cmd => {
      const args = cmd.args ?? [];
      if (args.includes('fetch') || args.includes('push')) throw new Error('Network forbidden');
      return Promise.resolve({ stdout: run(args, cmd.stdin), exitCode: 0, timedOut: false, stderr: '' });
    }, root);
    writeFileSync(join(root, '.gitconfig'), '[user]\nname = Other\nemail = other@example.org\n');
    run(['init', '-q', git.repo]);
    const tree = await git.git('mktree');
    const base = await git.git('commit-tree', tree, '-m', 'base');
    const foreign = await git.git('commit-tree', tree, '-p', base, '-m', 'other');
    expect(await git.git('log', '-1', '--format=%ae', foreign)).toBe('other@example.org');
    for (const role of ['AUTHOR', 'COMMITTER']) {
      vi.stubEnv(`GIT_${role}_NAME`, 'Inherited');
      vi.stubEnv(`GIT_${role}_EMAIL`, 'inherited@example.org');
    }
    await git.git('update-ref', `refs/heads/${job.branch}`, foreign);
    const sha = await git.candidate({ ...job, base, pr: 7 });
    const { name, email } = config().identity;
    expect(await git.git('log', '-1', '--format=%an %ae %cn %ce', sha)).toBe(`${name} ${email} ${name} ${email}`);
    await expect(git.push(job.branch, sha, { ...job, base })).rejects.toThrow('Unexpected commit identity');
  } finally { vi.unstubAllEnvs(); }
});
function script(args: string[]) {
  if (args.includes('clone')) mkdirSync(join(args.at(-1) ?? '', '.git'), { recursive: true });
  if (args.includes('remote')) return `https://github.com/${config().fork}.git`;
  if (args.includes('rev-parse')) return pin;
  if (args.includes('commit-tree')) return head;
  if (args.includes('status')) return ` M ${file}\0`;
  if (args.includes('show')) return 'original';
  if (args.includes('diff') && !args.includes('--')) return file;
  if (args.includes('ls-remote')) return head + '\trefs/heads/night/test';
  if (args.includes('branch')) return head;
  if (args.includes('--format=%ae%n%ce')) return [config().identity.email, config().identity.email].join('\n');
  if (args.includes('log')) return description(job);
  return '';
}
function checkout() {
  const calls: string[][] = [];
  const root = mkdtempSync(join(tmpdir(), 'checkout-'));
  roots.push(root);
  const exec: Execute = cmd => {
    const args = cmd.args ?? [];
    calls.push([cmd.command, ...args, cmd.stdin ?? '']);
    if (args.includes('--out')) {
      const row = { name: item.name, network: 'blocked', verdict: 'SAFE', seeded: {}, empty: {}, metadata: { release: 'fixture' } };
      writeFileSync(args.at(-1) ?? '', JSON.stringify(row) + '\n');
    }
    return Promise.resolve({ stdout: script(args), exitCode: 0, timedOut: false, stderr: '' });
  };
  const git = new Git(config(), exec, root);
  return { calls, git, engine: new Engine(git, exec, config()) };
}
it('keeps checkout sparse, builds a private candidate and only publishes the rehearsed SHA', async () => {
  const { calls, git } = checkout();
  expect(await git.init()).toBe(pin);
  expect(calls[0]).toEqual(expect.arrayContaining(['clone', '--filter=blob:none', '--no-checkout']));
  const edit = await git.prepare(job);
  const sparse = calls.filter(args => args.includes('sparse-checkout'));
  expect(sparse).toHaveLength(2);
  for (const args of sparse) expect(args.at(-1)).toContain('!**/ee/');
  mkdirSync(dirname(join(edit, file)), { recursive: true });
  writeFileSync(join(edit, file), 'repair');
  expect(await git.changes(job)).toEqual(job.change);
  const sha = await git.candidate(job);
  expect(sha).toBe(head);
  const candidate = { ...job, sha };
  expect(await git.commit(candidate)).toBe(sha);
  expect(await git.committed(candidate, 'Example1:1:mend')).toBe(sha);
  expect(await git.remote(job.branch)).toBe(sha);
  expect(await git.push(job.branch, sha, candidate)).toBe(true);
  const push = calls.find(args => args.includes('push'));
  expect(push).toContain(`https://github.com/${config().fork}.git`);
  expect(push).not.toContain('--force');
  expect(description(job)).toMatch(/^Repair rollback of Example1\n/);
  expect(calls.find(args => args.includes('commit-tree'))).toContain(description(job));
  expect(description(job)).toMatch(/Night-Key: Example1:1:mend\n🤖 Repaired by Tirion, rehearsed and landed by the Point of No Return night crew on Omega$/);
});
it('uses a replay with both bounds at the same migration and no isolation bypass', async () => {
  const { engine, calls } = checkout();
  expect(await engine.one(job, head)).toMatchObject({ verdict: 'SAFE', released: true });
  const args = calls.find(a => a.includes('--manifest')) ?? [];
  expect(args.slice(args.indexOf('--from'), args.indexOf('--out'))).toEqual(['--from', item.name, '--to', item.name]);
  expect(args).toContain('--root');
  expect(args).toContain('--profile');
  expect(args).not.toContain('--allow-unsandboxed-network');
});
