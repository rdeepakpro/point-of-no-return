import type { QueryRunner } from 'typeorm';

export class InvalidParameters {
  async up(q: QueryRunner) {
    const loop: unknown[] = [];
    loop.push(loop);
    await q.query('SELECT $1', [loop]);
  }
  async down(q: QueryRunner) {
    await q.query('SELECT $1', [{ invalid: [Infinity] }]);
  }
}
