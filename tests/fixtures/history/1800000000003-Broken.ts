import type { QueryRunner } from 'typeorm';

export class Broken {
  async up(q: QueryRunner) { await q.query('DROP INDEX by_label'); }
  async down(q: QueryRunner) { await q.query('SELECT 1'); }
}
