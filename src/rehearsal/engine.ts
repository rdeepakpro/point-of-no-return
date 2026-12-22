import { PGlite } from '@electric-sql/pglite';
import { databaseQuery } from '../database/pglite.js';
import { initialize, recordUp } from '../database/history.js';
import { className, declarations } from '../migrations/provenance.js';
import { identity, type Migration } from '../migrations/discover.js';
import type { Network } from '../sandbox/launch.js';
import type { Metadata } from '../sandbox/protocol.js';
import { rehearse, type Executor, type Step } from './trial.js';
import { aggregate, failure, type Failure, type Outcome, type Verdict } from './verdict.js';

interface Assumption { name?: string; timestamp: number; reason: string }
export interface Result extends Migration {
  version: 1;
  network: Network;
  metadata: Partial<Metadata> | null;
  assumptions: Assumption[];
  seeded: Outcome;
  empty: Outcome;
  verdict: Verdict;
  durationMs: number;
}
export interface Options {
  migrations: Migration[];
  from: number | string;
  to: number | string;
  skip: ReadonlyMap<number | string, string>;
  setup?: string;
  network: Network;
  execute: Executor;
  baseline?: Executor;
  selected?: ReadonlySet<string> | undefined;
  onBaselineBlocked?: (failure: Failure) => void;
}
interface History { db: PGlite; seeded: boolean; oid: number | undefined; blocked?: Failure }

function untested(failure: Failure): Outcome {
  return { verdict: 'UNTESTED', recovery: { kind: 'none', lost: [] }, failure, method: 'none', durationMs: 0, unseeded: [] };
}

async function advance(history: History, step: Step, execute: Executor) {
  try {
    await execute(step.migration, 'up', databaseQuery(history.db), meta => { step.metadata = meta; });
    if (history.db.isInTransaction()) throw new Error('Baseline left a transaction open');
    if (step.book) await recordUp(history.db, step.migration.timestamp, step.book);
  } catch (error) {
    const problem = failure('baseline', error);
    problem.message = `${identity(step.migration)}: ${problem.message}`;
    history.blocked = problem;
  }
}

async function evaluate(history: History, step: Step, selected: boolean, baseline: Executor | undefined) {
  if (history.blocked) return untested(history.blocked);
  const outcome = selected ? await rehearse(history.db, step, history.seeded) : undefined;
  if (outcome?.method === 'transaction' && outcome.failure?.phase === 'isolation') {
    history.blocked = { phase: 'baseline', message: `${identity(step.migration)}: isolation failed` };
  } else if (baseline) {
    await advance(history, step, baseline);
    if (history.blocked && outcome) outcome.baselineFailure = history.blocked;
  }
  return outcome;
}

function prepareMode(history: History, step: Step, name: string | undefined, reason: string | undefined) {
  if (reason) return untested({ phase: 'skip', message: reason });
  if (history.oid !== undefined) step.book = { oid: history.oid, name };
  else delete step.book;
}

function bounds(options: Options) {
  const from = options.migrations.findIndex(m => identity(m) === options.from);
  const to = options.migrations.findIndex(m => identity(m) === options.to);
  if (from < 0 || to < from) throw new Error('Invalid migration range');
  return { from, to };
}

function executions(options: Options, migration: Migration, index: number, from: number) {
  const selected = index >= from && (!options.selected || options.selected.has(String(identity(migration))));
  const baseline = index + 1 < options.migrations.length ? options.baseline ?? options.execute : undefined;
  return { selected, baseline };
}

async function* replay(options: Options, populated: History, bare: History): AsyncGenerator<Result> {
  const assumptions: Assumption[] = [];
  let reportBlock = options.onBaselineBlocked;
  const { from, to } = bounds(options);
  for (const [index, migration] of options.migrations.slice(0, to + 1).entries()) {
    const start = performance.now();
    const reason = migration.excluded ?? options.skip.get(identity(migration));
    const step: Step = { migration, execute: options.execute, copy: false };
    const name = reason ? undefined : migration.name ?? await className(migration.file);
    const { selected, baseline } = executions(options, migration, index, from);
    const mode = (history: History) => {
      // Advance at shard boundaries too, so baseline failures appear on the same result.
      return prepareMode(history, step, name, reason) ?? evaluate(history, step, selected, baseline);
    };
    const seeded = await mode(populated);
    const empty = await mode(bare);
    const blocked = populated.blocked ?? bare.blocked;
    if (blocked && reportBlock) {
      reportBlock(blocked);
      reportBlock = undefined;
    }
    if (seeded && empty && selected) {
      const metadata = migration.excluded ? null : step.metadata ?? await declarations(migration.file);
      yield { version: 1, ...migration, network: options.network, metadata,
        assumptions: [...assumptions], seeded, empty, verdict: aggregate(seeded, empty),
        durationMs: performance.now() - start };
    }
    if (reason) assumptions.push({ ...(migration.name && { name: migration.name }), timestamp: migration.timestamp, reason });
  }
}

export async function* run(options: Options): AsyncGenerator<Result> {
  const seeded = await PGlite.create();
  try {
    const empty = await PGlite.create();
    try {
      yield* replay(options, { db: seeded, seeded: true, oid: await initialize(seeded, options.setup) },
        { db: empty, seeded: false, oid: await initialize(empty, options.setup) });
    } finally {
      await empty.close();
    }
  } finally {
    await seeded.close();
  }
}
