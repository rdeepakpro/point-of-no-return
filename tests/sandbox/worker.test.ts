import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { runMigration } from '../../src/sandbox/runner.js';

const db = new PGlite();
beforeAll(async () => { await db.waitReady; }, 30000);
afterAll(async () => { await db.close(); });

it.each([
  ['access', 'up', /FileSystemRead|Access to this API has been restricted.*read/i],
  ['access', 'down', /FileSystemWrite|Access to this API has been restricted.*write/i],
  ['process', 'up', /ChildProcess|child[- ]process/i],
  ['network', 'up', process.platform === 'linux' ? /ENETUNREACH/ : /EPERM|EACCES/],
  ['unsupported', 'up', /Unsupported QueryRunner.hasTable/],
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
  expect(result.status).toBe('UNTESTED');
  if (result.status === 'UNTESTED') expect(result.reason).toMatch(/label.*contains null values/i);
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
