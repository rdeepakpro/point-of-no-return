import type { QueryRunner } from 'typeorm';

export class Setup {
  async up(q: QueryRunner) {
    await q.query(`CREATE TABLE ledger (id integer PRIMARY KEY, label text NOT NULL);
      INSERT INTO ledger VALUES (1, 'original'); CREATE INDEX by_label ON ledger(label)`);
  }
  async down(q: QueryRunner) { await q.query('DROP TABLE ledger'); }
}
