import type { QueryRunner } from 'typeorm';

export class Unsupported {
  async up(q: QueryRunner) { await q.getTable('ledger'); }
  async down(q: QueryRunner) { await q.query('SELECT 1'); }
}
