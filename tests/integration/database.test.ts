import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { seed } from '../../src/database/seed.js';
import { catalog, snapshot } from '../../src/database/snapshot.js';
import { discover } from '../../src/migrations/discover.js';
import { bundleMigration } from '../../src/migrations/load.js';
import { loadProfile } from '../../src/migrations/profile.js';
import { executeMigration } from '../../src/sandbox/execute.js';
import { migrationSource } from '../fixtures/activepieces.js';
import { compare } from '../../src/rehearsal/compare.js';
import { rehearse, type Step } from '../../src/rehearsal/trial.js';

const db = new PGlite();
beforeAll(async () => { await db.waitReady; }, 30000);
afterAll(async () => { await db.close(); });

it('bundles and rehearses our Activepieces profile fixture without a worker', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'profile-'));
  try {
    await writeFile(join(directory, '1900000000001-ProfileProbe.ts'), migrationSource);
    const migrations = await discover(directory);
    const [migration] = migrations;
    if (!migration) throw new Error('Missing profile fixture');
    const background = join(directory, 'packages/server/api/src/app/database/migration/postgres/background');
    await mkdir(background, { recursive: true });
    await writeFile(join(background, '1871000000000-ReshapeFlowRunListIndexesForBarrierChildren.ts'),
      `export { BACKGROUND_MIGRATIONS_TABLE as table } from '../../background-migration-runner'`);
    await writeFile(join(background, '1874000000000-BackfillPieceTranslation.ts'), 'export const fixture = true');
    const profile = await loadProfile('targets/activepieces/profile.json', migrations, await realpath(directory));
    expect(profile.setup).toContain('CREATE TABLE background_migrations (name varchar(255) PRIMARY KEY');
    expect(profile.skip.size).toBe(0);
    const invalid = join(directory, 'wrong-module.ts');
    await writeFile(invalid, `import { DateOrString } from '@activepieces/pieces-framework';
      import { sqliteConnection } from '../../sqlite-connection';
      import { AddTriggerSqlite } from '../sqlite/1754477404726-AddTriggerSqlite';
      export const invalid = [DateOrString, sqliteConnection, AddTriggerSqlite];`);
    const rejected = bundleMigration(invalid, [], profile.imports);
    for (const name of ['DateOrString', 'sqliteConnection', 'AddTriggerSqlite']) {
      await expect(rejected).rejects.toThrow(`for import "${name}"`);
    }
    const code = await bundleMigration(migration.file, [], profile.imports);
    // Only our own fixed fixture and shims are trusted for in-process execution.
    const url = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
    const probe = await import(url) as { refused: (() => unknown)[] };
    for (const call of probe.refused) expect(call).toThrow(/Unsupported: .*not provided by the rehearsal profile/);
    for (const seeded of [true, false]) {
      const step: Step = { migration, copy: false, execute: async (_, direction, query, start) => {
        const fixture: unknown = await import(`${url}#${seeded}-${direction}`);
        await executeMigration(fixture, direction, query, start);
      } };
      expect(await rehearse(db, step, seeded)).toMatchObject({ verdict: 'SAFE', method: 'transaction',
        up: { data: [{ name: 'public.probe', afterCount: 2, after: '{ce,000000000000000000001}' }] },
        down: { data: [], schema: [] } });
    }
  } finally {
    await rm(directory, { recursive: true });
  }
});

it('retries downstream tables after breaking a nullable cycle and seeds bytea keys', async () => {
  await db.exec(`BEGIN;
    CREATE TABLE zflow (id bytea PRIMARY KEY, version int DEFAULT 999);
    CREATE TABLE version (id int PRIMARY KEY, flow bytea NOT NULL REFERENCES zflow);
    ALTER TABLE zflow ADD FOREIGN KEY(version) REFERENCES version;
    CREATE TABLE downstream (id int NOT NULL REFERENCES version)`);
  try {
    expect(await seed(db, await catalog(db))).toEqual([]);
    expect((await db.query(`SELECT z.version, encode(v.flow,'hex') AS bytes FROM zflow z
      JOIN version v ON z.id=v.flow JOIN downstream d ON d.id=v.id`)).rows)
      .toEqual([{ version: null, bytes: Buffer.from('seed_1').toString('hex') }]);
  } finally {
    await db.exec('ROLLBACK');
  }
});

it('seeds composite references, generated columns, defaults, enums and typed values reproducibly', async () => {
  await db.exec(`CREATE TYPE mood AS ENUM ('happy', 'calm');
    CREATE TABLE zparent (n int, tag text DEFAULT 'parent', PRIMARY KEY(n, tag));
    CREATE TABLE child (id bigint GENERATED ALWAYS AS IDENTITY, pn int NOT NULL, pt text NOT NULL,
      FOREIGN KEY (pn,pt) REFERENCES zparent(n,tag), doubled int GENERATED ALWAYS AS (pn*2) STORED,
      state mood NOT NULL, tags text[] NOT NULL, b boolean NOT NULL, details jsonb NOT NULL,
      token uuid DEFAULT gen_random_uuid(), since timestamp DEFAULT now(), ip inet, elapsed interval,
      day date, price numeric(2), short varchar(2), t time, UNIQUE(token));
    CREATE TABLE populated(s text); INSERT INTO populated VALUES ('unchanged');
    CREATE TABLE impossible (n int NOT NULL CHECK (n<0 AND n>0));
    CREATE TABLE cyclic (n int PRIMARY KEY REFERENCES cyclic);
    CREATE TABLE optional (x int CHECK (x IS NULL));`);
  const tables = await catalog(db);
  await db.exec('BEGIN');
  const failures = await seed(db, tables);
  expect(failures.map(f => f.table).sort()).toEqual(['public.cyclic', 'public.impossible']);
  expect((await db.query('SELECT pn, pt, doubled, state, short FROM child')).rows)
    .toEqual([{ pn: 101, pt: 'parent', doubled: 202, state: 'happy', short: 'se' }]);
  expect((await db.query('SELECT * FROM populated')).rows).toEqual([{ s: 'unchanged' }]);
  expect((await db.query('SELECT * FROM optional')).rows).toEqual([{ x: null }]);
  await db.exec('ROLLBACK');
  const step: Step = { migration: { file: 'test', timestamp: 1 }, copy: false,
    execute: async (_, direction, query) => {
      await query({ sql: direction === 'up' ? 'CREATE INDEX ok ON child(pn)' : 'DROP INDEX ok', parameters: [] });
    } };
  const first = await rehearse(db, step, true);
  expect(first).toMatchObject({ verdict: 'SAFE', unseeded: failures });
  expect((await db.query('SELECT last_value::text FROM child_id_seq')).rows).toEqual([{ last_value: '1' }]);
  const observed = await rehearse(db, { ...step, execute: async (_, direction, query) => {
    if (direction === 'up') await query({ sql: 'SELECT * FROM impossible', parameters: [] });
  } }, true);
  expect(observed).toMatchObject({ verdict: 'UNTESTED', failure: { phase: 'seed' } });
  await db.exec('DROP TABLE child, zparent, populated, impossible, cyclic, optional; DROP TYPE mood');
});

it('distinguishes structural changes, drift and data loss with a restored default', async () => {
  await db.exec(`CREATE TYPE phase AS ENUM ('a','b'); CREATE TABLE example(label text NOT NULL);
    INSERT INTO example VALUES ('original')`);
  const check = (up: string, down = 'SELECT 1') => rehearse(db, {
    migration: { file: 'example', timestamp: 1 }, copy: false,
    execute: async (_, direction, query) => { await query({ sql: direction === 'up' ? up : down, parameters: [] }); },
  }, false);
  try {
    for (const change of ['DROP TABLE example', 'ALTER TABLE example ADD COLUMN extra int',
      'ALTER TABLE example DROP COLUMN label', 'ALTER TABLE example ALTER COLUMN label TYPE varchar',
      "ALTER TYPE phase ADD VALUE 'c'", 'DROP TYPE phase']) {
      expect(await check(change)).toMatchObject({ verdict: 'BROKEN' });
    }
    for (const change of ['ALTER TABLE example ALTER COLUMN label DROP NOT NULL',
      "ALTER TABLE example ALTER COLUMN label SET DEFAULT 'unknown'", 'ALTER TABLE example ADD UNIQUE(label)']) {
      expect(await check(change)).toMatchObject({ verdict: 'DRIFT' });
    }
    expect(await check('ALTER TABLE example DROP COLUMN label',
      "ALTER TABLE example ADD COLUMN label text NOT NULL DEFAULT 'invented'"))
      .toMatchObject({ verdict: 'LOSSY', down: { schema: [{ structural: false }], data: [{ after: '{invented}' }] },
        restoredDefaults: [{ table: 'public.example', column: 'label', value: 'invented' }] });
  } finally {
    await db.exec('DROP TABLE example; DROP TYPE phase');
  }
});

it('compares unordered multisets without rounding, collapsing nulls or losing schema definitions', async () => {
  await db.exec(`CREATE TYPE level AS ENUM ('a','b'); CREATE TABLE facts (v numeric, note text, j json);
    INSERT INTO facts VALUES (9007199254740993, NULL, '{"k":1,"k":2}'), (2, '', NULL), (2, '', NULL)`);
  const before = await snapshot(db);
  await db.exec(`DELETE FROM facts WHERE v>2;
    INSERT INTO facts VALUES (9007199254740993, NULL, '{"k":1,"k":2}')`);
  expect(compare(before, await snapshot(db))).toEqual({ schema: [], data: [] });
  for (const change of ["UPDATE facts SET note='' WHERE note IS NULL", 'UPDATE facts SET v=v+1 WHERE v>2',
    'DELETE FROM facts WHERE ctid=(SELECT ctid FROM facts WHERE v=2 LIMIT 1)',
    `UPDATE facts SET j='{"k":2}' WHERE j IS NOT NULL`]) {
    await db.exec(`BEGIN; ${change}`);
    expect(compare(before, await snapshot(db)).data).toHaveLength(1);
    await db.exec('ROLLBACK');
  }
  await db.exec(`ALTER TYPE level ADD VALUE 'c'; ALTER TABLE facts ADD CHECK (v>0)`);
  expect(compare(before, await snapshot(db)).schema.map(diff => diff.name)).toEqual(['enum public.level', 'public.facts']);
});

it('distinguishes reordered enum labels from changed Unicode spellings', () => {
  const labels = (...values: string[]) => ({ schema: new Map([['enum public.kind', JSON.stringify(values)]]),
    data: new Map<string, string[]>() });
  const before = labels('é', 'e\u0301', 'Z');
  expect(compare(before, labels('Z', 'e\u0301', 'é')).schema).toMatchObject([{ structural: false }]);
  expect(compare(before, labels('Z', 'e\u0301')).schema).toMatchObject([{ structural: true }]);
});

it('orders distinct Unicode spellings exactly, regardless of insertion order', async () => {
  await db.exec(`CREATE TABLE spellings (v text);
    INSERT INTO spellings VALUES ('é'), ('e\u0301'), ('Z'), ('a'), ('é')`);
  try {
    const expected = ['{Z}', '{a}', '{e\u0301}', '{é}', '{é}'];
    expect((await snapshot(db)).data.get('public.spellings')).toEqual(expected);
    await db.exec(`DELETE FROM spellings WHERE v='é'; INSERT INTO spellings VALUES ('é'), ('é')`);
    expect((await snapshot(db)).data.get('public.spellings')).toEqual(expected);
  } finally {
    await db.exec('DROP TABLE spellings');
  }
});

it('detects self-managed transaction batches before they can commit to the history', async () => {
  const before = await snapshot(db);
  const result = await rehearse(db, { migration: { file: 'test', timestamp: 1 }, copy: false,
    execute: async (_, direction, query) => {
      const sql = direction === 'up' ? 'BEGIN; CREATE TABLE transient(a int); COMMIT' : 'DROP TABLE transient';
      await query({ sql, parameters: [] });
    } }, false);
  expect(result).toMatchObject({ method: 'copy', verdict: 'SAFE' });
  expect(compare(before, await snapshot(db))).toEqual({ schema: [], data: [] });
}, 30000);
