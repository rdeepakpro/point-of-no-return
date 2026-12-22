import type { MigrationInterface, QueryRunner } from 'typeorm';
import { label } from '../helper.js';

export class Insert1700000000002 implements MigrationInterface {
  transaction = false;

  async up(runner: QueryRunner) {
    await runner.query('INSERT INTO items VALUES ($1, $2)', [7, label]);
    const rows: unknown = await runner.query('SELECT label FROM items WHERE id = $1', [7]);
    if (JSON.stringify(rows) !== JSON.stringify([{ label }])) throw new Error('Unexpected rows');
  }

  async down(runner: QueryRunner) {
    await runner.query('DELETE FROM items WHERE id = $1 AND label = $2', [7, label]);
  }
}
