import type { PGlite } from '@electric-sql/pglite';
import type { Execute } from './query-runner.js';
import { record, type Row } from '../sandbox/protocol.js';

export function sqlstate(error: unknown) {
  return record(error) && typeof error.code === 'string' && /^(?=.*\d)[0-9A-Z]{5}$/.test(error.code)
    ? error.code : undefined;
}

export function unsupported(code: string) {
  return /^(0A|58|53|57|XX|25|3B|2D)/.test(code);
}

export function databaseQuery(db: PGlite): Execute {
  return async ({ sql, parameters }) => {
    const results = parameters.length ? [await db.query<Row>(sql, parameters, {
      // The worker already encoded bytea as PostgreSQL hex input (OID 17).
      serializers: { 17: String },
    })] : await db.exec(sql);
    // pg returns an array of Results for a batch: TypeORM reads its (absent) .rows.
    const [result] = results;
    if (!result || results.length !== 1) return undefined;
    if (result.command === 'UPDATE' || result.command === 'DELETE') {
      return [result.rows, result.rowCount ?? 0];
    }
    return result.rows;
  };
}
