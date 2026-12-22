import type { QueryRunner } from 'typeorm';

export class Safe {
  breaking = false;
  release = 'fixture';
  async up(q: QueryRunner) {
    if (await q.hasTable('ledger') && await q.hasColumn('ledger', 'label')) {
      await q.query('CREATE INDEX reversible ON ledger(id)');
    }
  }
  async down(q: QueryRunner) { await q.query('DROP INDEX reversible'); }
}
