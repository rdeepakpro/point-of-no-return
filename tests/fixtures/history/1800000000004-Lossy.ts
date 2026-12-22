import type { QueryRunner } from 'typeorm';

export class Lossy {
  async up(q: QueryRunner) { await q.query('ALTER TABLE ledger ADD COLUMN extra text'); }
  async down(q: QueryRunner) {
    await q.query("ALTER TABLE ledger DROP COLUMN extra; UPDATE ledger SET label='invented'");
  }
}
