import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, expect, it, vi } from 'vitest';
import { rehearseChanges } from '../../src/ci/rehearse-changes.js';
import type { cli } from '../../src/cli.js';

const base = 'a'.repeat(40), head = 'b'.repeat(40);
const folder = 'packages/server/api/src/app/database/migration/postgres/';
const files = ['1674788714498-FlowAndFileProjectId.ts', '1676505294811-encrypt-credentials.ts'].map(name => folder + name);
const names = ['FlowAndFileProjectId1674788714498', 'encryptCredentials1676505294811'];
const dirs: string[] = [];
async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'changes-'));
  dirs.push(dir);
  vi.spyOn(process, 'cwd').mockReturnValue(tmpdir());
  const args = ['--root', 'fork', '--out', dir, '--head', head, '--base', base];
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  return { args, dir, log };
}
afterEach(async () => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true });
});

it.each(['LOSSY', 'BROKEN', 'UNTESTED'])('selects two changed migrations in one replay and checks %s', async verdict => {
  const { args, dir, log } = await setup();
  const run: typeof cli = async (options, _, selected) => {
    expect(selected).toEqual(new Set(names));
    expect(options).toEqual(['--root', 'fork', '--manifest', expect.stringMatching(/activepieces\/manifest.json$/),
      '--profile', expect.stringMatching(/activepieces\/profile.json$/), '--coverage', join(dir, 'lcov.info'),
      '--out', join(dir, 'results.jsonl'), '--to', names[1]]);
    await writeFile(join(dir, 'results.jsonl'), names.map((name, i) => JSON.stringify({ name, verdict: i ? verdict : 'SAFE' })).join('\n'));
    return 1;
  };
  const diff = vi.fn(() => Promise.resolve(files));
  expect(await rehearseChanges(args, run, diff)).toBe(verdict === 'LOSSY' ? 0 : 1);
  expect(diff).toHaveBeenCalledWith('fork', base, head);
  expect(log.mock.calls).toEqual([[`${names[0]} SAFE`], [`${names[1]} ${verdict}`]]);
});

it('does not fail historical verdicts or diff without a base', async () => {
  const { args, dir } = await setup();
  args[args.length - 1] = '';
  const run: typeof cli = async (options, _, selected) => {
    expect(selected).toBeUndefined();
    expect(options).not.toContain('--to');
    await writeFile(join(dir, 'results.jsonl'), '{"name":"old","verdict":"BROKEN"}\n');
    return 1;
  };
  expect(await rehearseChanges(args, run)).toBe(0);
  expect(await rehearseChanges(args, () => Promise.resolve(2))).toBe(2);
});

it.each([false, true])('writes empty artifacts without launching a worker, missing=%s', async missing => {
  const { args, dir, log } = await setup();
  const run = vi.fn<typeof cli>();
  expect(await rehearseChanges(args, run, () => Promise.resolve(missing ? [folder + 'unknown.ts'] : []))).toBe(Number(missing));
  expect(run).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalledTimes(Number(missing));
  for (const file of ['results.jsonl', 'lcov.info']) expect(await readFile(join(dir, file), 'utf8')).toBe('');
});

it.each(['.', '..', '../elsewhere', '/elsewhere'])('refuses to write outside the current folder: %s', async out => {
  const run = vi.fn<typeof cli>();
  await expect(rehearseChanges(['--root', 'fork', '--out', out, '--head', head], run)).rejects.toThrow('inside the current folder');
  expect(run).not.toHaveBeenCalled();
});
