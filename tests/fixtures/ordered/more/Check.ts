import type { QueryRunner } from 'typeorm';

export class Check2 {
  async up(q: QueryRunner) {
    await q.query(`INSERT INTO logs(n,note,details,bytes,tags,created) VALUES ($1,$2,$3,$4,$5,$6)`,
      [7, undefined, { name: 'check' }, Buffer.from([255]), ['a,b', null], new Date(0)]);
  }
  async down(q: QueryRunner) {
    await q.query(`DELETE FROM logs WHERE note IS NULL AND details->>'name'='check' AND tags[1]='a,b'
      AND encode(bytes,'hex')='ff' AND created='1970-01-01' AND
      (SELECT array_agg(name ORDER BY id) FROM migrations) = ARRAY['Start2','Check2']::varchar[]`);
  }
}
