import { queryRunner, type Execute } from '../database/query-runner.js';
import { MigrationError, record, type Metadata } from './protocol.js';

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

export async function executeMigration(exports: unknown, direction: Direction, execute: Execute, start: (meta: Metadata) => void) {
  const candidates = record(exports) ? Object.values(exports).filter(isMigration) : [];
  const [Migration] = candidates;
  if (!Migration || candidates.length !== 1) throw new Error('Expected exactly one exported migration class');
  const migration = new Migration();
  const meta: Metadata = { transaction: migration.transaction !== false };
  if ('breaking' in migration) meta.breaking = migration.breaking ?? null;
  else if ('breaking' in Migration) meta.breaking = Migration.breaking ?? null;
  if ('release' in migration) meta.release = migration.release ?? null;
  else if ('release' in Migration) meta.release = Migration.release ?? null;
  start(meta);
  try {
    await migration[direction](queryRunner(execute));
  } catch (error) {
    // Preserve driver, permission, transport and unsupported API failures as such.
    if (error instanceof Error && error.constructor === Error && !('code' in error) &&
        !/unsupported|invalid (query|database)|message exceeds|permission/i.test(error.message)) {
      throw new MigrationError(error.message);
    }
    throw error;
  }
  return migration.transaction !== false;
}
