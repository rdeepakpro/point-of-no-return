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
    expect(await runner.hasTable('items')).toBe(true);
    expect(await runner.hasColumn('public.items', 'active')).toBe(true);
    expect(await runner.hasColumn('items', 'missing')).toBe(false);
    expect(await runner.query('SELECT 1; SELECT 2')).toBeUndefined();
    const nested = [['NULL', null, 'a,b'], ['"', '\\', '']];
    const date = new Date('2020-01-02T03:04:05Z');
    expect(await runner.query(`SELECT $1::text AS missing, $2::text AS iso, $3::text[][] AS nested,
      encode($4::bytea,'hex') AS bytes, $5::jsonb AS obj`,
    [undefined, date, nested, Buffer.from([0, 255]), { text: 'ok', dates: [date] }])).toEqual([
      { missing: null, iso: date.toISOString(), nested, bytes: '00ff', obj: { text: 'ok', dates: [date.toISOString()] } },
    ]);
    const cycle: unknown[] = [];
    cycle.push(cycle);
    for (const value of [Infinity, NaN, () => 0, Symbol(), cycle, { nested: [Infinity] }, new Date(NaN)]) {
      expect(() => runner.query('SELECT $1', [value])).toThrow('unsupported parameters');
    }
    expect(await runner.query('UPDATE items SET active=true')).toEqual([[], 0]);
    expect(() => { Reflect.get(runner, 'getTable'); }).toThrow('Unsupported QueryRunner.getTable');
    expect(() => runner.query('SELECT 1', [], true)).toThrow('Unsupported QueryRunner.query options');
  } finally {
    await db.close();
  }
}, 30000);
