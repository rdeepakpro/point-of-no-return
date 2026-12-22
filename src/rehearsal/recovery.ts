import type { PGlite } from '@electric-sql/pglite';
import { compareCodeUnits, type Column, type Snapshot, type Table } from '../database/snapshot.js';
import type { Differences } from './compare.js';
import type { Loss, Recovery } from './verdict.js';

type Row = (string | null)[];

// Parse PostgreSQL's own array syntax, including quoted NULL, escapes and embedded commas.
async function cells(db: PGlite, rows: string[]) {
  const result = await db.query<{ cells: Row }>(`SELECT to_json(value::text[]) AS cells
    FROM json_array_elements_text($1::json)`, [JSON.stringify(rows)]);
  return result.rows.map(row => row.cells);
}

// Never execute a default expression supplied by a migration. Only accept canonical literals.
function literal(column: Column) {
  const expression = column.expression;
  if (!expression || column.generated || column.identity) return;
  if (expression === 'true' || expression === 'false') return expression;
  if (/^-?\d+(?:\.\d+)?$/.test(expression)) return expression;
  return /^'((?:[^']|'')*)'(?:::[\w ."]+)?$/.exec(expression)?.[1]?.replaceAll("''", "'");
}

function compatible(original: Table, restored: Table, removed: Set<string>) {
  const relaxed = new Set<string>();
  for (const [i, column] of original.columns.entries()) {
    if (column.nullable || !removed.has(column.name) || !restored.columns[i]?.nullable) continue;
    column.nullable = true;
    const constraint = original.notNull[column.name];
    if (constraint) relaxed.add(constraint);
    delete original.notNull[column.name];
  }
  original.constraints = original.constraints.filter(c => !relaxed.has(c));
  return JSON.stringify(original) === JSON.stringify(restored);
}

function project(table: Table, removed: Set<string>) {
  const indices = table.columns.flatMap((c, i) => removed.has(c.name) ? [] : [i]);
  const keys = table.primaryKey.map(name => table.columns.findIndex(c => c.name === name));
  if (keys.some(i => !indices.includes(i))) return;
  return (rows: Row[]) => rows.map(row => ({
    key: JSON.stringify(keys.map(i => row[i])), values: JSON.stringify(indices.map(i => row[i])),
  })).sort((a, b) => compareCodeUnits(a.key, b.key) || compareCodeUnits(a.values, b.values));
}

async function checkRows(db: PGlite, table: Table, removed: Set<string>, left: string[], right: string[]) {
  const projection = project(table, removed);
  if (!projection || left.length !== right.length) return false;
  const before = projection(await cells(db, left));
  const restored = await cells(db, right);
  const after = projection(restored);
  if (before.some((row, i) => row.values !== after[i]?.values)) return false;
  return table.columns.every((column, i) => {
    if (!removed.has(column.name)) return true;
    const value = literal(column);
    return restored.every(row => row[i] === null || (value !== undefined && row[i] === value));
  });
}

// Count missing original occurrences, not unchanged null/default cells or duplicate matches.
function missingRows(left: string[], right: string[]) {
  const available = new Map<string, number>();
  for (const row of right) available.set(row, (available.get(row) ?? 0) + 1);
  let missing = 0;
  for (const row of left) {
    const count = available.get(row) ?? 0;
    if (count) available.set(row, count - 1);
    else missing++;
  }
  return missing;
}

async function proveTable(db: PGlite, name: string, before: Snapshot, up: Snapshot, down: Snapshot): Promise<Loss | undefined> {
  const left = before.data.get(name), right = down.data.get(name);
  const start = before.schema.get(name), end = down.schema.get(name);
  if (!left || !right || !start || !end) return;
  const middle = up.schema.get(name);
  if (!middle || before.oids.get(name) !== up.oids.get(name)) {
    return start === end && !right.length ? { table: name, rows: left.length } : undefined;
  }
  const original = JSON.parse(start) as Table;
  const surviving = new Set((JSON.parse(middle) as Table).columns.map(c => c.name));
  const removed = new Set(original.columns.map(c => c.name).filter(n => !surviving.has(n)));
  if (!removed.size || !compatible(original, JSON.parse(end) as Table, removed)) return;
  if (!await checkRows(db, original, removed, left, right)) return;
  return { table: name, columns: [...removed], rows: missingRows(left, right) };
}

export async function prove(db: PGlite, before: Snapshot, up: Snapshot, down: Snapshot, diff: Differences): Promise<Recovery> {
  const names = new Set([...diff.schema, ...diff.data].map(change => change.name));
  // Replacement rows can even coincide with the fixture: equality alone is not proof.
  for (const [name, oid] of before.oids) {
    if (up.oids.has(name) && up.oids.get(name) !== oid && down.data.get(name)?.length) names.add(name);
  }
  const lost: Loss[] = [];
  for (const name of names) {
    const loss = await proveTable(db, name, before, up, down);
    if (!loss) return { kind: 'none', lost: [], reason: `down did not faithfully restore ${name}` };
    if (loss.rows) lost.push(loss);
  }
  return { kind: names.size ? 'partial' : 'full', lost };
}
