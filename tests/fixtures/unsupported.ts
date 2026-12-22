import type { QueryRunner } from 'typeorm';

export class Unsupported {
  async up(runner: QueryRunner) {
    await runner.hasTable('items');
  }

  async down(runner: QueryRunner) {
    await runner.query('CREATE EXTENSION nonexistent_fixture_extension');
  }
}
