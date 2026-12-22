import type { QueryRunner } from 'typeorm';
import { query, type Query, type Row } from '../sandbox/protocol.js';

export type Execute = (request: Query) => Promise<Row[]>;

export function queryRunner(execute: Execute) {
  const adapter = {
    query: (sql: Parameters<QueryRunner['query']>[0], parameters: unknown = [], ...extra: unknown[]) => {
      if (extra.length) throw new Error('Unsupported QueryRunner.query options');
      return execute(query(sql, parameters));
    },
  };
  return new Proxy(adapter, {
    get(target, key) {
      if (key === 'query') return target.query;
      throw new Error(`Unsupported QueryRunner.${String(key)}`);
    },
  });
}
