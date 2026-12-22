import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';
import { databaseQuery } from '../../src/database/pglite.js';
import { queryRunner } from '../../src/database/query-runner.js';

it('binds parameters and returns raw rows from the parent-owned database', async () => {
  const db = new PGlite();
  try {
    const runner = queryRunner(databaseQuery(db));
    await runner.query('CREATE TABLE items (label text, active boolean)');
    const label = "can't interpolate this";
    await runner.query('INSERT INTO items VALUES ($1, $2)', [label, false]);
    expect(await runner.query('SELECT * FROM items')).toEqual([{ label, active: false }]);
    await runner.query('DELETE FROM items WHERE label = $1', [label]);
    expect((await db.query('SELECT * FROM items')).rows).toEqual([]);
    expect(() => { Reflect.get(runner, 'hasTable'); }).toThrow('Unsupported QueryRunner.hasTable');
    expect(() => runner.query('SELECT 1', [], true)).toThrow('Unsupported QueryRunner.query options');
  } finally {
    await db.close();
  }
}, 30000);
