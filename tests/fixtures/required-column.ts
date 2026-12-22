import type { QueryRunner } from 'typeorm';

export class DropRequiredColumn {
  async up(runner: QueryRunner) {
    await runner.query('ALTER TABLE accounts DROP COLUMN label');
  }

  async down(runner: QueryRunner) {
    await runner.query('ALTER TABLE accounts ADD COLUMN label text NOT NULL');
  }
}
