import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cli } from '../../src/cli.js';
import { runMigration } from '../../src/sandbox/runner.js';

it('runs a real CLI rehearsal using a profile shim and the declared copy method', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'worker-cli-'));
  try {
    const out = join(dir, 'out.jsonl');
    const status = await cli(['--migrations', 'tests/fixtures/migrations', '--profile', 'tests/fixtures/shim.json',
      '--from', '1700000000002', '--out', out]);
    const result: unknown = JSON.parse(await readFile(out, 'utf8'));
    expect(result).toMatchObject({ verdict: 'SAFE', seeded: { method: 'copy' }, empty: { method: 'copy' } });
    expect(status).toBe(0);
  } finally {
    await rm(dir, { recursive: true });
  }
}, 60000);

it('flushes real worker counters on both success and a midway down crash', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'worker-coverage-'));
  try {
    const out = join(dir, 'out'), coverage = join(dir, 'lcov.info');
    await writeFile(join(dir, '1800000000001-Crash.ts'), `export class Crash {
      async up(q: QueryRunner) { await q.query('SELECT 1'); }
      async down(q: QueryRunner) {
        await q.query('SELECT 2');
        throw new Error('failed');
        await q.query('SELECT 3');
      }
    }`);
    expect(await cli(['--migrations', dir, '--out', out, '--coverage', coverage])).toBe(1);
    expect(JSON.parse(await readFile(out, 'utf8')) as unknown).toMatchObject({ verdict: 'BROKEN' });
    expect(await readFile(coverage, 'utf8')).toContain('DA:2,2\nDA:4,2\nDA:5,2\nDA:6,0\n');
  } finally { await rm(dir, { recursive: true }); }
}, 60000);

it('carries worker provenance and trusted database evidence through the real CLI', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'worker-history-'));
  try {
    const out = join(dir, 'out.jsonl');
    const status = await cli(['--migrations', 'tests/fixtures/history', '--out', out]);
    const results = (await readFile(out, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as unknown);
    expect(status).toBe(1);
    expect(results).toMatchObject([
      { verdict: 'SAFE' },
      { verdict: 'SAFE', metadata: { breaking: false, release: 'fixture' } },
      { verdict: 'DRIFT' },
      { verdict: 'LOSSY' },
      { verdict: 'POINT_OF_NO_RETURN' },
      { seeded: { verdict: 'BROKEN', failure: { phase: 'down', sqlstate: '23502' } }, empty: { verdict: 'SAFE' } },
      { verdict: 'SAFE', seeded: { method: 'copy' } },
      { verdict: 'UNTESTED' },
    ]);
  } finally {
    await rm(dir, { recursive: true });
  }
}, 90000);

it('replays a named shard through the worker with rich bindings and bookkeeping', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'worker-manifest-'));
  try {
    const out = join(dir, 'out.jsonl');
    const status = await cli(['--manifest', 'tests/fixtures/ordered/manifest.json', '--profile',
      'tests/fixtures/ordered/profile.json', '--from', 'Check2', '--out', out]);
    expect(status).toBe(1);
    expect((await readFile(out, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as unknown)).toMatchObject([
      { name: 'Check2', verdict: 'SAFE', assumptions: [{ name: 'Excluded1' }, { name: 'Skip2' }] },
      { name: 'Last3', verdict: 'DRIFT' },
    ]);
  } finally {
    await rm(dir, { recursive: true });
  }
}, 60000);

const db = new PGlite();
beforeAll(async () => { await db.waitReady; }, 30000);
afterAll(async () => { await db.close(); });

it.each([
  ['access', 'up', /FileSystemRead|Access to this API has been restricted.*read/i],
  ['access', 'down', /FileSystemWrite|Access to this API has been restricted.*write/i],
  ['process', 'up', /ChildProcess|child[- ]process/i],
  ['network', 'up', process.platform === 'linux' ? /ENETUNREACH/ : /EPERM|EACCES/],
  ['invalid-parameters', 'up', /unsupported parameters/],
  ['invalid-parameters', 'down', /unsupported parameters/],
  ['unsupported', 'up', /Unsupported QueryRunner.getTable/],
  ['unsupported', 'down', /nonexistent_fixture_extension/],
] as const)('reports %s.%s denial', async (file, direction, expected) => {
  const result = await runMigration(db, `tests/fixtures/${file}.ts`, direction);
  expect(result.status, JSON.stringify(result)).toBe('UNTESTED');
  if (result.status === 'UNTESTED') expect(result.reason).toMatch(expected);
});

it('reports an unapproved import before launch', async () => {
  const result = await runMigration(db, 'tests/fixtures/migrations/1700000000002-Insert.ts', 'up');
  expect(result.status).toBe('UNTESTED');
  if (result.status === 'UNTESTED') expect(result.reason).toContain('Unsupported import: ../helper.js');
});

it('does not inherit the parent environment', async () => {
  vi.stubEnv('MIGRATION_PARENT_SECRET', 'not-for-the-worker');
  try {
    expect(await runMigration(db, 'tests/fixtures/process.ts', 'down')).toEqual({
      status: 'completed', transaction: true, network: 'blocked',
    });
  } finally {
    vi.unstubAllEnvs();
  }
});

it('kills a busy loop and waits for worker exit', async () => {
  const result = await runMigration(db, 'tests/fixtures/network.ts', 'down', { deadlineMs: 1000 });
  expect(result).toMatchObject({ status: 'UNTESTED', reason: 'Migration deadline exceeded (1000 ms)' });
});

it('restores a required column only when the table is empty', async () => {
  const file = 'tests/fixtures/required-column.ts';
  const completed = { status: 'completed', transaction: true, network: 'blocked' };
  await db.query('CREATE TABLE accounts (id integer, label text NOT NULL)');
  expect(await runMigration(db, file, 'up')).toEqual(completed);
  expect(await runMigration(db, file, 'down')).toEqual(completed);
  await db.query('INSERT INTO accounts VALUES ($1, $2)', [1, 'existing']);
  expect(await runMigration(db, file, 'up')).toEqual(completed);
  const result = await runMigration(db, file, 'down');
  expect(result).toMatchObject({ status: 'database-error', phase: 'down', sqlstate: '23502' });
  if (result.status === 'database-error') expect(result.reason).toMatch(/label.*contains null values/i);
}, 15000);

it('runs parameterized up and down in separate workers against one parent database', async () => {
  const create = 'tests/fixtures/migrations/1700000000001-Create.ts';
  const insert = 'tests/fixtures/migrations/1700000000002-Insert.ts';
  const options = { dependencies: ['tests/fixtures/helper.ts'] };
  const completed = { status: 'completed', transaction: true, network: 'blocked' };
  expect(await runMigration(db, create, 'up')).toEqual(completed);
  expect(await runMigration(db, insert, 'up', options)).toEqual({ ...completed, transaction: false });
  expect((await db.query('SELECT * FROM items')).rows).toEqual([{ id: 7, label: "parent's parameter" }]);
  expect(await runMigration(db, insert, 'down', options)).toEqual({ ...completed, transaction: false });
  expect((await db.query('SELECT * FROM items')).rows).toEqual([]);
  expect(await runMigration(db, create, 'down')).toEqual(completed);
}, 15000);
