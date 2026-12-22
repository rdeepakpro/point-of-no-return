import type { QueryRunner } from 'typeorm';

export class Copy {
  transaction = false;
  async up(q: QueryRunner) { await q.query('CREATE INDEX CONCURRENTLY fast ON ledger(id)'); }
  async down(q: QueryRunner) { await q.query('DROP INDEX CONCURRENTLY fast'); }
}
