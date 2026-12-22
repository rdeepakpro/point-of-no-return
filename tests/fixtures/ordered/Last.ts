import type { QueryRunner } from 'typeorm';

export class Last3 {
  async up(q: QueryRunner) {
    await q.query(`SELECT 1 / count(*) FROM migrations WHERE id=2 AND name='Check2' AND timestamp=2`);
    await q.query(`CREATE INDEX leftover ON logs(n)`);
  }
  async down(q: QueryRunner) { await q.query('SELECT 1'); }
}
