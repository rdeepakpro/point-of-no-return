import { queryRunner, type Execute } from '../database/query-runner.js';
import { record } from './protocol.js';

export type Direction = 'up' | 'down';
interface MigrationInstance {
  transaction?: boolean;
  up(runner: ReturnType<typeof queryRunner>): Promise<void>;
  down(runner: ReturnType<typeof queryRunner>): Promise<void>;
}

function isMigration(value: unknown): value is new () => MigrationInstance {
  if (typeof value !== 'function') return false;
  const prototype: unknown = value.prototype;
  return record(prototype) && typeof prototype.up === 'function' && typeof prototype.down === 'function';
}

export async function executeMigration(exports: unknown, direction: Direction, execute: Execute) {
  const candidates = record(exports) ? Object.values(exports).filter(isMigration) : [];
  const [Migration] = candidates;
  if (!Migration || candidates.length !== 1) throw new Error('Expected exactly one exported migration class');
  const migration = new Migration();
  await migration[direction](queryRunner(execute));
  return migration.transaction !== false;
}
