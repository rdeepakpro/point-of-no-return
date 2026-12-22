import type { QueryRunner } from 'typeorm';

export default class Create1700000000001 {
  async up(runner: QueryRunner) {
    await runner.query('CREATE TABLE items (id integer PRIMARY KEY, label text)');
  }

  async down(runner: QueryRunner) {
    await runner.query('DROP TABLE items');
  }
}
