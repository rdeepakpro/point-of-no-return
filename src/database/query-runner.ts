import { parametersForWire } from './parameters.js';
import type { QueryRunner } from 'typeorm';
import { query, type Query, type Raw } from '../sandbox/protocol.js';

export type Execute = (request: Query) => Promise<Raw>;

export function queryRunner(execute: Execute) {
  async function exists(table: string, column: string | null) {
    const parts = table.split('.');
    const name = parts.pop();
    const rows = await execute(query(`SELECT 1 FROM information_schema.tables t
      WHERE table_schema = coalesce($1, current_schema()) AND table_name = $2
      AND ($3::text IS NULL OR EXISTS (SELECT FROM information_schema.columns c
        WHERE c.table_schema=t.table_schema AND c.table_name=t.table_name AND c.column_name=$3))`,
    [parts.join('.') || null, name, column]));
    return rows?.length === 1;
  }
  const adapter = {
    hasTable: (table: string) => exists(table, null),
    hasColumn: (table: string, column: string) => exists(table, column),
    query: (sql: Parameters<QueryRunner['query']>[0], parameters: unknown = [], ...extra: unknown[]) => {
      if (extra.length) throw new Error('Unsupported QueryRunner.query options');
      return execute(query(sql, parametersForWire(parameters)));
    },
  };
  return new Proxy(adapter, {
    get(target, key) {
      if (key === 'query' || key === 'hasTable' || key === 'hasColumn') return target[key];
      throw new Error(`Unsupported QueryRunner.${String(key)}`);
    },
  });
}
