import type { PGlite } from '@electric-sql/pglite';
import { reason } from '../sandbox/protocol.js';
import { quote, type Column, type Table } from './snapshot.js';

export interface Unseeded { table: string; reason: string }

function value(column: Column, ordinal: number) {
  const { type, label } = column;
  if (label !== null) return label;
  if (type.endsWith('[]')) return '{}';
  if (type === 'bytea') return `\\x${Buffer.from(`seed_${ordinal}`).toString('hex')}`;
  if (type === 'boolean') return 'true';
  if (type === 'uuid') return `01234567-89ab-4def-8123-${String(ordinal).padStart(12, '0')}`;
  if (/^(smallint|integer|bigint|real|double precision|money)/.test(type)) return String(100 + ordinal);
  if (/^(numeric|decimal)/.test(type)) return '7';
  if (/^timestamp|^date/.test(type)) return '2001-02-03 04:05:06+00';
  if (/^time/.test(type)) return '04:05:06';
  if (/^interval/.test(type)) return '7 days';
  if (/^json/.test(type)) return JSON.stringify({ rehearsal: ordinal });
  if (/^(inet|cidr)$/.test(type)) return '192.0.2.1';
  const size = /\((\d+)\)/.exec(type)?.[1];
  return `seed_${String(ordinal)}_${column.name}`.slice(0, size ? Number(size) : undefined);
}

async function foreignValues(db: PGlite, table: Table) {
  const result = new Map<string, string | null>();
  for (const fk of table.references) {
    const names = fk.remote.map(quote);
    const cells = names.map(name => `${name}::text`);
    const sql = `SELECT ARRAY[${cells.join(',')}] AS vals FROM ${fk.parent}
      WHERE ${names.map(name => `${name} IS NOT NULL`).join(' AND ')} ORDER BY 1 LIMIT 1`;
    const [row] = (await db.query<{ vals: string[] }>(sql)).rows;
    if (!row) {
      // MATCH SIMPLE only needs one null component. PostgreSQL checks stricter constraints.
      const nullable = table.columns.filter(c => c.nullable && fk.local.includes(c.name));
      if (!nullable.length) throw new Error(`Missing referenced row: ${fk.parent}`);
      for (const column of nullable) result.set(column.name, null);
      continue;
    }
    fk.local.forEach((name, i) => {
      const cell = row.vals[i];
      if (cell !== undefined) result.set(name, cell);
    });
  }
  return result;
}

async function insert(db: PGlite, table: Table, minimal: boolean) {
  const keys = await foreignValues(db, table);
  const columns = table.columns.filter(c => !c.generated && !c.identity &&
    (keys.has(c.name) || (/\b(now|current_timestamp|current_date|clock_timestamp|gen_random_uuid|uuid_generate_v4|random)\b/i.test(c.expression ?? '')) ||
      (c.expression === null && (!minimal || !c.nullable))));
  const params = columns.map((c, i) => keys.has(c.name) ? keys.get(c.name) : value(c, i + 1));
  const names = columns.map(c => quote(c.name));
  const args = params.map((_, i) => `$${String(i + 1)}`);
  const values = names.length ? `(${names.join(',')}) VALUES (${args.join(',')})` : 'DEFAULT VALUES';
  const result = await db.query(`INSERT INTO ${table.name} ${values} RETURNING 1`, params, { serializers: { 17: String } });
  if (!result.rows.length) throw new Error('Insert produced no row');
  await db.exec('SET CONSTRAINTS ALL IMMEDIATE');
}

async function attempt(db: PGlite, table: Table) {
  let failure = '';
  for (const minimal of [false, true]) {
    await db.exec('SAVEPOINT seed_row');
    try {
      await insert(db, table, minimal);
      await db.exec('RELEASE seed_row');
      return;
    } catch (error) {
      failure = reason(error);
      await db.exec('ROLLBACK TO seed_row; RELEASE seed_row');
    }
  }
  return { table: table.name, reason: failure };
}

async function emptyTables(db: PGlite, tables: Table[]) {
  const pending = new Map<string, Table>();
  for (let i = 0; i < tables.length; i += 64) {
    const batch = tables.slice(i, i + 64);
    const sql = batch.map((t, j) => `SELECT ${j} AS i WHERE NOT EXISTS (SELECT FROM ${t.name})`);
    for (const row of (await db.query<{ i: number }>(sql.join(' UNION ALL '))).rows) {
      const table = batch[row.i];
      if (table) pending.set(table.name, table);
    }
  }
  return pending;
}

// Called inside a transaction, including a short preparation transaction on copies.
export async function seed(db: PGlite, tables: Table[]) {
  const pending = await emptyTables(db, tables);
  while (pending.size) {
    const failures: Unseeded[] = [];
    const count = pending.size;
    // Exhaust dependency order before breaking a cycle with nullable references.
    const remaining = new Map(pending);
    while (remaining.size) {
      const ready = [...remaining.values()].filter(t => !t.references.some(f => remaining.has(f.parent)));
      for (const table of ready.length ? ready : [...remaining.values()]) {
        remaining.delete(table.name);
        const failure = await attempt(db, table);
        if (failure) failures.push(failure);
        else pending.delete(table.name);
      }
    }
    if (pending.size === count) return failures;
  }
  return [];
}
