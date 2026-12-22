import { PGlite } from '@electric-sql/pglite';
import { databaseQuery } from '../database/pglite.js';
import { declarations } from '../migrations/provenance.js';
import type { Migration } from '../migrations/discover.js';
import type { Network } from '../sandbox/launch.js';
import type { Metadata } from '../sandbox/protocol.js';
import { rehearse, type Executor, type Step } from './trial.js';
import { aggregate, failure, type Failure, type Outcome, type Verdict } from './verdict.js';

interface Assumption { timestamp: number; reason: string }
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
  from: number;
  to: number;
  skip: ReadonlyMap<number, string>;
  network: Network;
  execute: Executor;
}
interface History { db: PGlite; seeded: boolean; blocked?: Failure }

function untested(failure: Failure): Outcome {
  return { verdict: 'UNTESTED', failure, method: 'none', durationMs: 0, unseeded: [] };
}

async function advance(history: History, step: Step) {
  try {
    await step.execute(step.migration, 'up', databaseQuery(history.db), meta => { step.metadata = meta; });
    if (history.db.isInTransaction()) throw new Error('Baseline left a transaction open');
  } catch (error) {
    const problem = failure('baseline', error);
    problem.message = `${step.migration.timestamp}: ${problem.message}`;
    history.blocked = problem;
  }
}

async function evaluate(history: History, step: Step, options: Options) {
  const { timestamp } = step.migration;
  const skip = options.skip.get(timestamp);
  if (skip) return untested({ phase: 'skip', message: skip });
  if (history.blocked) return untested(history.blocked);
  const outcome = timestamp >= options.from ? await rehearse(history.db, step, history.seeded) : undefined;
  if (outcome?.method === 'transaction' && outcome.failure?.phase === 'isolation') {
    history.blocked = { phase: 'baseline', message: `${timestamp}: isolation failed` };
  } else if (timestamp < options.to) {
    await advance(history, step);
    if (history.blocked && outcome) outcome.baselineFailure = history.blocked;
  }
  return outcome;
}

async function* replay(options: Options, populated: History, bare: History): AsyncGenerator<Result> {
  const assumptions: Assumption[] = [];
  for (const migration of options.migrations) {
    if (migration.timestamp > options.to) break;
    const start = performance.now();
    const step: Step = { migration, execute: options.execute, copy: false };
    const seeded = await evaluate(populated, step, options);
    const empty = await evaluate(bare, step, options);
    if (seeded && empty && migration.timestamp >= options.from) {
      yield { version: 1, ...migration, network: options.network, metadata: step.metadata ?? await declarations(migration.file),
        assumptions: [...assumptions], seeded, empty, verdict: aggregate(seeded.verdict, empty.verdict),
        durationMs: performance.now() - start };
    }
    const reason = options.skip.get(migration.timestamp);
    if (reason) assumptions.push({ timestamp: migration.timestamp, reason });
  }
}

export async function* run(options: Options): AsyncGenerator<Result> {
  const seeded = await PGlite.create();
  try {
    const empty = await PGlite.create();
    try {
      yield* replay(options, { db: seeded, seeded: true }, { db: empty, seeded: false });
    } finally {
      await empty.close();
    }
  } finally {
    await seeded.close();
  }
}
