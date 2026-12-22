import type { QueryRunner } from 'typeorm';

export class Start2 {
  async up(q: QueryRunner) {
    await q.query(`CREATE TABLE logs (id serial PRIMARY KEY, n int REFERENCES prerequisite,
      note text, details jsonb, bytes bytea, tags text[], created timestamp)`);
  }
  async down(q: QueryRunner) { await q.query('DROP TABLE logs'); }
}
