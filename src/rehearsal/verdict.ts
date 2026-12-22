import type { Unseeded } from '../database/seed.js';
import type { Snapshot } from '../database/snapshot.js';
import { sqlstate, unsupported } from '../database/pglite.js';
import { MigrationError, reason } from '../sandbox/protocol.js';
import type { Differences } from './compare.js';

const priority = ['UNTESTED', 'POINT_OF_NO_RETURN', 'BROKEN', 'LOSSY', 'DRIFT', 'SAFE'] as const;
export type Verdict = typeof priority[number];
export type Phase = 'baseline' | 'seed' | 'snapshot' | 'up' | 'down' | 'isolation' | 'skip';
export interface Failure { phase: Phase; message: string; sqlstate?: string; migration?: boolean }
export interface Evidence {
  recovery?: Recovery;
  method: 'transaction' | 'copy' | 'none';
  unseeded: Unseeded[];
  touchedUnseeded?: string[];
  failure?: Failure;
  baselineFailure?: Failure;
  up?: Differences;
  down?: Differences;
  irreversible?: string;
  restoredDefaults?: { table: string; column: string; value: string }[];
}
export interface Loss { table: string; columns?: string[]; rows: number }
export interface Recovery { kind: 'full' | 'partial' | 'none'; lost: Loss[]; reason?: string }
export interface Outcome extends Evidence { verdict: Verdict; durationMs: number; recovery: Recovery }

export function failure(phase: Phase, error: unknown): Failure {
  const code = sqlstate(error);
  const message = reason(error);
  if (error instanceof MigrationError) return { phase, message, migration: true };
  return code ? { phase, message, sqlstate: code } : { phase, message };
}

export function verdict(evidence: Evidence): Verdict {
  const { failure, down } = evidence;
  if (failure) {
    return failure.phase === 'down' && (failure.migration || (failure.sqlstate && !unsupported(failure.sqlstate)))
      ? 'BROKEN' : 'UNTESTED';
  }
  if (!down || evidence.touchedUnseeded?.length) return 'UNTESTED';
  if (!down.schema.length && !down.data.length) return 'SAFE';
  if (evidence.irreversible) return 'POINT_OF_NO_RETURN';
  if (down.schema.some(change => change.structural)) return 'BROKEN';
  return down.data.length ? 'LOSSY' : 'DRIFT';
}

export function aggregate(left: Verdict | Outcome, right: Verdict | Outcome) {
  const a = typeof left === 'string' ? left : left.verdict;
  const b = typeof right === 'string' ? right : right.verdict;
  const crashed = (mode: Verdict | Outcome) => typeof mode !== 'string' &&
    mode.verdict === 'BROKEN' && mode.failure?.phase === 'down';
  if ((a === 'UNTESTED' && crashed(right)) || (b === 'UNTESTED' && crashed(left))) return 'BROKEN';
  return priority.indexOf(a) <= priority.indexOf(b) ? a : b;
}

// Deliberately narrow: an explicit truncate, original rows, and no surviving user rows.
export function erased(before: Snapshot, up: Snapshot, truncate: boolean) {
  return truncate && [...before.data.values()].some(rows => rows.length) &&
    [...up.data.values()].every(rows => !rows.length);
}
