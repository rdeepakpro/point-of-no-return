import type { PGlite } from '@electric-sql/pglite';
import type { Execute } from './query-runner.js';
import type { Row } from '../sandbox/protocol.js';

export function databaseQuery(db: PGlite): Execute {
  return async ({ sql, parameters }) => (await db.query<Row>(sql, parameters)).rows;
}
