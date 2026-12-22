import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { cli } from '../../src/cli.js';
import { discover } from '../../src/migrations/discover.js';
import { bundleMigration } from '../../src/migrations/load.js';
import { loadProfile } from '../../src/migrations/profile.js';
import { declarations } from '../../src/migrations/provenance.js';
import { writeResults } from '../../src/output/jsonl.js';
import { aggregate, failure, verdict } from '../../src/rehearsal/verdict.js';
import { executeMigration } from '../../src/sandbox/execute.js';
import { reason, reply, request } from '../../src/sandbox/protocol.js';

const directory = 'tests/fixtures/migrations';

it('matches a shim only on its exact import specifier', async () => {
  const profile = await loadProfile('tests/fixtures/shim.json', await discover(directory));
  const file = `${directory}/1700000000002-Insert.ts`;
  expect(await bundleMigration(file, [], profile.imports)).toContain("parent's parameter");
  await expect(bundleMigration(file, [], new Map([['../helper', 'tests/fixtures/helper.ts']])))
    .rejects.toThrow('Unsupported import');
  expect(await loadProfile(undefined, [])).toEqual({ imports: new Map(), skip: new Map() });
});

it('validates profile keys, paths, migration ids and reasons', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'profiles-'));
  const path = join(dir, 'config.json');
  try {
    const migrations = await discover(directory);
    for (const invalid of [null, { skips: {} }, { imports: [] }, { skip: false },
      { skip: { 1700000000001: ' ' } }, { skip: { 2: 'unknown' } },
      { imports: { x: 1 } }, { imports: { x: 'ee/module.ts' } }]) {
      await writeFile(path, JSON.stringify(invalid));
      await expect(loadProfile(path, migrations)).rejects.toThrow();
    }
  } finally {
    await rm(dir, { recursive: true });
  }
});

it('rejects invalid ranges, missing options and existing output without starting a worker', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const base = ['--migrations', directory, '--out', 'package.json'];
    const manifest = ['--manifest', 'tests/fixtures/ordered/manifest.json', '--out', 'package.json'];
    for (const args of [[], ['--bogus'], base, [...base, '--to', '1'], [...base, '--root', '.'],
      [...manifest, '--migrations', directory], [...manifest, '--from', '2'],
      [...manifest, '--from', 'Check2', '--to', 'Start2'],
      [...base, '--from', '1700000000002', '--to', '1700000000001']]) {
      expect(await cli(args)).toBe(2);
    }
  } finally {
    log.mockRestore();
  }
});

it('reports absent or declared fields without executing blocked sources', async () => {
  expect(await declarations('tests/fixtures/history/1800000000002-Safe.ts'))
    .toEqual({ breaking: false, release: 'fixture' });
  expect(await declarations('tests/fixtures/helper.ts')).toBeNull();
  expect(await declarations('ee/hidden.ts')).toBeNull();
});

it('distinguishes unsupported, genuine down SQLSTATEs and inconclusive observations', () => {
  const base = { method: 'copy' as const, unseeded: [] };
  expect(verdict(base)).toBe('UNTESTED');
  for (const sqlstate of ['0A000', '57014', '25001']) {
    expect(verdict({ ...base, failure: { phase: 'down', sqlstate, message: 'unsupported' } })).toBe('UNTESTED');
  }
  expect(verdict({ ...base, failure: { phase: 'down', message: 'timeout' } })).toBe('UNTESTED');
  expect(verdict({ ...base, failure: { phase: 'down', sqlstate: '42P01', message: 'absent' } })).toBe('BROKEN');
  const crash = { ...base, recovery: { kind: 'none' as const, lost: [] }, verdict: 'BROKEN' as const, durationMs: 1, failure: failure('down', new Error('crash')) };
  expect(aggregate('UNTESTED', crash)).toBe('BROKEN');
  expect(aggregate(crash, 'UNTESTED')).toBe('BROKEN');
  expect(aggregate('BROKEN', 'UNTESTED')).toBe('UNTESTED');
  expect(aggregate('DRIFT', 'SAFE')).toBe('DRIFT');
  expect(aggregate('DRIFT', 'LOSSY')).toBe('LOSSY');
  expect(aggregate('SAFE', 'LOSSY')).toBe('LOSSY');
  expect(aggregate('SAFE', 'UNTESTED')).toBe('UNTESTED');
});

it('separates explicit migration exceptions from unsupported APIs and records static metadata', async () => {
  class Fails {
    static readonly breaking = true;
    static readonly release = 3;
    up() { throw new Error('Unsupported QueryRunner.method'); }
    down() { throw new Error('refuse rollback'); }
  }
  const start = vi.fn();
  const up = executeMigration({ Fails }, 'up', () => Promise.resolve([]), start);
  await expect(up).rejects.toThrow('Unsupported QueryRunner');
  expect(start).toHaveBeenCalledWith({ transaction: true, breaking: true, release: 3 });
  const down = executeMigration({ Fails }, 'down', () => Promise.resolve([]), start);
  const error = await down.catch((cause: unknown) => failure('down', cause));
  if (typeof error === 'boolean') throw new Error('Expected rollback failure');
  expect(verdict({ method: 'transaction', unseeded: [], failure: error })).toBe('BROKEN');
});

it('validates worker metadata and TypeORM result variants', async () => {
  const start = { transaction: false, breaking: false, release: 'v1' };
  expect(request({ start: { ...start, extra: 'ignore' } })).toEqual({ start });
  expect(request({ error: 'failed' })).toEqual({ error: 'failed' });
  expect(reply({ rows: [[{ id: 1 }], 1] })).toEqual([[{ id: 1 }], 1]);
  expect(reply({ rows: [{ id: 1 }] })).toEqual([{ id: 1 }]);
  expect(reply({ batch: true })).toBeUndefined();
  expect(reason(Object.assign(new Error('denied'), { permission: 'Read' }))).toBe('Read: denied');
  expect(reason('message')).toBe('message');
  for (const exports of [null, { value: 1 }, { value: () => undefined }]) {
    await expect(executeMigration(exports, 'up', () => Promise.resolve([]), () => undefined)).rejects.toThrow('exactly one');
  }
});

it('writes each result before asking the producer for the next one', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'empty-'));
  try {
    const path = join(dir, 'output');
    const mode = { recovery: { kind: 'full' as const, lost: [] }, verdict: 'SAFE' as const, method: 'transaction' as const, durationMs: 1, unseeded: [] };
    const row = { version: 1 as const, file: 'test', timestamp: 1, network: 'blocked' as const, metadata: null,
      assumptions: [], seeded: mode, empty: mode, verdict: mode.verdict, durationMs: 2 };
    async function* results() {
      yield row;
      expect(await readFile(path, 'utf8')).toBe(`${JSON.stringify(row)}\n`);
      yield { ...row, timestamp: 2 };
    }
    expect(await writeResults(path, results())).toBe(0);
    expect((await readFile(path, 'utf8')).trim().split('\n')).toHaveLength(2);
  } finally {
    await rm(dir, { recursive: true });
  }
});
