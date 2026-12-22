import type { QueryRunner } from 'typeorm';

export class Required {
  async up(q: QueryRunner) { await q.query('ALTER TABLE ledger DROP COLUMN label'); }
  async down(q: QueryRunner) { await q.query('ALTER TABLE ledger ADD COLUMN label text NOT NULL'); }
}
