import { PGlite } from '@electric-sql/pglite';
import { databaseQuery, sqlstate } from '../database/pglite.js';
import type { Execute } from '../database/query-runner.js';
import { recordUp, type Bookkeeping } from '../database/history.js';
import { seed } from '../database/seed.js';
import { catalog, snapshot, type Table } from '../database/snapshot.js';
import type { Migration } from '../migrations/discover.js';
import type { Direction } from '../sandbox/execute.js';
import type { Metadata } from '../sandbox/protocol.js';
import { prove } from './recovery.js';
import { compare } from './compare.js';
import { erased, failure, verdict, type Evidence, type Outcome, type Phase } from './verdict.js';

export type Executor = (migration: Migration, direction: Direction, execute: Execute,
  start: (metadata: Metadata) => void) => Promise<void>;
export interface Step {
  migration: Migration;
  execute: Executor;
  metadata?: Metadata;
  copy: boolean;
  book?: Bookkeeping;
}
class NeedsCopy extends Error {}

function requiresCopy(sql: string) {
  // Conservative even with comments and batches: never let a commit escape a trial.
  return /\b(begin|commit|end|rollback|abort|savepoint|release|concurrently|vacuum|checkpoint)\b|\b(start|prepare)\s+transaction\b/i.test(sql);
}

function mentions(sql: string, table: Table) {
  const escaped = table.relation.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const prefix = String.raw`\b(?:from|join|update|into|table|truncate|references|on|copy|lock)\s+(?:table\s+|only\s+|if\s+(?:not\s+)?exists\s+)*`;
  const qualified = String.raw`(?:(?:"[^"]+"|[\w$]+)\s*\.\s*)?`;
  return new RegExp(`${prefix}${qualified}"?${escaped}"?(?![\\w$])`, 'i').test(sql);
}

function observe(step: Step, evidence: Evidence, db: PGlite, missing: Map<string, Table>) {
  const query = databaseQuery(db);
  const touched = new Set<string>();
  let truncate = false;
  const execute: Execute = async request => {
    if (evidence.method === 'transaction' && requiresCopy(request.sql)) throw new NeedsCopy();
    for (const [name, table] of missing) {
      if (mentions(request.sql, table) || (request.sql.includes('information_schema.tables') &&
          request.parameters.includes(table.relation))) touched.add(name);
    }
    const result = await query(request);
    if (/^\s*truncate\s/i.test(request.sql)) truncate = true;
    return result;
  };
  const run = async (direction: Direction) => {
    await step.execute(step.migration, direction, execute, meta => {
      step.metadata = meta;
      if (!meta.transaction && evidence.method === 'transaction') throw new NeedsCopy();
    });
    if (step.copy && db.isInTransaction()) throw new Error('Migration left a transaction open');
  };
  return { run, touched, truncated: () => truncate };
}

function constant(expression: string | null) {
  if (!expression) return false;
  return /^'(?:[^']|'')*'(?:::[\w ."]+)?$/.test(expression) || /^(?:-?\d+(?:\.\d+)?|true|false)(?:::[\w ."]+)?$/.test(expression);
}

function droppedColumns(evidence: Evidence, name: string) {
  const change = evidence.up?.schema.find(item => item.name === name);
  if (!change?.before || !change.after) return [];
  const old = (JSON.parse(change.before) as Table).columns;
  const up = (JSON.parse(change.after) as Table).columns;
  const down = evidence.down?.schema.find(item => item.name === name);
  const restored = down?.after ? (JSON.parse(down.after) as Table).columns : old;
  if (restored.length !== old.length || restored.some((c, i) => c.name !== old[i]?.name)) return [];
  return [...restored.entries()].filter(([, column]) => !up.some(c => c.name === column.name) && constant(column.expression));
}

// A single row has no matching ambiguity. Require a dropped and re-added column,
// a literal default, and PostgreSQL's own fast-default value matching the new cell.
async function restoredDefaults(db: PGlite, evidence: Evidence) {
  for (const diff of evidence.down?.data ?? []) {
    if (diff.beforeCount !== 1 || diff.afterCount !== 1) continue;
    for (const [i, column] of droppedColumns(evidence, diff.name)) {
      const result = await db.query<{ value: string }>(`SELECT ($2::text[])[${i + 1}] AS value
        FROM pg_attribute WHERE attrelid=$3::regclass AND attname=$4 AND atthasmissing
        AND ($1::text[])[${i + 1}] IS DISTINCT FROM ($2::text[])[${i + 1}]
        AND (attmissingval::text::text[])[1] = ($2::text[])[${i + 1}]`,
      [diff.before, diff.after, diff.name, column.name]);
      const [match] = result.rows;
      if (!match) continue;
      evidence.restoredDefaults ??= [];
      evidence.restoredDefaults.push({ table: diff.name, column: column.name, value: match.value });
    }
  }
}

async function populate(db: PGlite, tables: Table[], step: Step, evidence: Evidence, missing: Map<string, Table>) {
  if (step.copy) await db.exec('BEGIN');
  evidence.unseeded = await seed(db, tables);
  if (step.copy) await db.exec('COMMIT');
  for (const table of tables) {
    if (evidence.unseeded.some(item => item.table === table.name)) missing.set(table.name, table);
  }
}

async function trial(db: PGlite, step: Step, seeded: boolean, evidence: Evidence) {
  let phase: Phase = 'snapshot';
  const missing = new Map<string, Table>();
  const observer = observe(step, evidence, db, missing);
  try {
    const tables = await catalog(db, step.book?.oid);
    if (seeded) {
      phase = 'seed';
      await populate(db, tables, step, evidence, missing);
    }
    phase = 'snapshot';
    const before = await snapshot(db, tables);
    phase = 'up';
    await observer.run('up');
    if (step.book) await recordUp(db, step.migration.timestamp, step.book);
    phase = 'snapshot';
    const up = await snapshot(db, await catalog(db, step.book?.oid));
    evidence.up = compare(before, up);
    if (erased(before, up, observer.truncated())) evidence.irreversible = 'TRUNCATE left no user rows';
    phase = 'down';
    await observer.run('down');
    phase = 'snapshot';
    const down = await snapshot(db, await catalog(db, step.book?.oid));
    evidence.down = compare(before, down);
    await restoredDefaults(db, evidence);
    evidence.recovery = await prove(db, before, up, down, evidence.down).catch(() =>
      ({ kind: 'none' as const, lost: [], reason: 'Could not verify restored rows' }));
  } catch (error) {
    if (!step.copy && (error instanceof NeedsCopy || sqlstate(error) === '25001')) throw new NeedsCopy();
    evidence.failure = failure(phase, error);
  }
  checkUnseeded(evidence, missing, observer.touched);
}

function checkUnseeded(evidence: Evidence, missing: Map<string, Table>, touched: Set<string>) {
  for (const diff of [evidence.up, evidence.down]) {
    if (!diff) continue;
    for (const { name } of [...diff.schema, ...diff.data]) if (missing.has(name)) touched.add(name);
  }
  if (touched.size) {
    evidence.touchedUnseeded = [...touched];
    evidence.failure ??= { phase: 'seed', message: `Touched unseeded: ${evidence.touchedUnseeded.join(', ')}` };
  }
}

// nextval/setval are not transactional. Preserve the pre-trial sequence positions.
async function sequences(db: PGlite) {
  const names = await db.query<{ name: string }>(`SELECT format('%I.%I',schemaname,sequencename) AS name
    FROM pg_sequences WHERE schemaname !~ '^pg_'`);
  if (!names.rows.length) return [];
  const sql = names.rows.map(({ name }) => `SELECT last_value::text, is_called FROM ${name}`);
  const states = await db.exec(sql.join(';'));
  return names.rows.map(({ name }, i) => ({ name, state: states[i]?.rows[0] }));
}

async function wrapped(db: PGlite, step: Step, seeded: boolean, evidence: Evidence) {
  const saved = await sequences(db);
  await db.exec('BEGIN');
  try {
    await trial(db, step, seeded, evidence);
  } finally {
    await db.exec('ROLLBACK');
    if (saved.length) {
      // One parameterized restore for all sequences, including the history serial.
      await db.query(`SELECT setval(name::regclass, last_value, is_called)
        FROM jsonb_to_recordset($1::jsonb) AS s(name text, last_value bigint, is_called boolean)`,
      [JSON.stringify(saved.map(({ name, state }) => ({ name, ...state })))]);
    }
  }
}

async function disposable(db: PGlite, step: Step, seeded: boolean, evidence: Evidence) {
  const copy = await PGlite.create({ loadDataDir: await db.dumpDataDir('none') });
  try {
    await trial(copy, step, seeded, evidence);
  } finally {
    await copy.close();
  }
}

export async function rehearse(db: PGlite, step: Step, seeded: boolean): Promise<Outcome> {
  const start = performance.now();
  const evidence: Evidence = { method: step.copy ? 'copy' : 'transaction', unseeded: [] };
  try {
    if (step.copy) await disposable(db, step, seeded, evidence);
    else await wrapped(db, step, seeded, evidence);
  } catch (error) {
    if (error instanceof NeedsCopy) {
      step.copy = true;
      const retried = await rehearse(db, step, seeded);
      return { ...retried, durationMs: performance.now() - start };
    }
    evidence.failure = failure('isolation', error);
  }
  const result = verdict(evidence);
  const recovery = evidence.recovery && ['SAFE', 'LOSSY', 'DRIFT'].includes(result)
    ? evidence.recovery : { kind: 'none' as const, lost: [] };
  return { ...evidence, recovery, verdict: result, durationMs: performance.now() - start };
}
