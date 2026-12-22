import type { QueryRunner } from 'typeorm';

export class Truncate {
  async up(q: QueryRunner) { await q.query('TRUNCATE ledger'); }
  async down(q: QueryRunner) { await q.query('SELECT 1'); }
}
