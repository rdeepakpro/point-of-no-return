import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { snapshot } from '../../src/database/snapshot.js';
import { rehearse } from '../../src/rehearsal/trial.js';

const db = new PGlite();
const create = 'CREATE TABLE messages(id int PRIMARY KEY, body text NOT NULL, owner int REFERENCES users, CONSTRAINT positive CHECK(id>0))';
const index = 'CREATE INDEX by_body ON messages(body)';
const restore = `${create}; ${index}`;
const insert = "INSERT INTO messages VALUES (1,'one',1),(2,'two',1)";
beforeAll(async () => {
  await db.exec(`CREATE TABLE users(id int PRIMARY KEY); INSERT INTO users VALUES (1); ${restore}; ${insert};
    CREATE TABLE notes(label text, value text DEFAULT 'lost');
    INSERT INTO notes VALUES ('z','a'),('z','a'),('a','z'),('NULL','x'),(NULL,'y')`);
}, 30000);
afterAll(async () => { await db.close(); });
function trial(up: string, down: string) {
  return rehearse(db, { migration: { file: 'messages', timestamp: 1 }, copy: false,
    execute: async (_, direction, query) => { await query({ sql: direction === 'up' ? up : down, parameters: [] }); },
  }, false);
}
const drop = 'DROP TABLE messages';
const removeBody = 'ALTER TABLE messages DROP COLUMN body';
const nullable = `ALTER TABLE messages ADD COLUMN body text; ${index}`;
const removeValue = 'ALTER TABLE notes DROP COLUMN value';
const addValue = "ALTER TABLE notes ADD COLUMN value text DEFAULT 'lost'";
it('proves only the absent rows of a recreated table lost', async () => {
  expect(await trial(drop, restore)).toMatchObject({ verdict: 'LOSSY',
    recovery: { kind: 'partial', lost: [{ table: 'public.messages', rows: 2 }] } });
  expect(await trial(drop, `${restore}; ${insert}`)).toMatchObject({ verdict: 'SAFE', recovery: { kind: 'full', lost: [] } });
});
it('requires a same-name replacement to return empty with the original schema', async () => {
  const up = `${drop}; CREATE TABLE messages(id int); INSERT INTO messages VALUES (7)`;
  const down = `${drop}; ${restore}`;
  expect(await trial(up, down)).toMatchObject({ verdict: 'LOSSY', recovery: { kind: 'partial', lost: [{ table: 'public.messages', rows: 2 }] } });
  const keep = `ALTER TABLE messages RENAME TO newer; ${restore}; INSERT INTO messages SELECT id,'new',1 FROM newer; DROP TABLE newer`;
  expect(await trial(`${drop}; ${restore}; ${insert}`, 'SELECT 1')).toMatchObject({ recovery: { kind: 'none' } });
  expect(await trial(up, keep)).toMatchObject({ verdict: 'LOSSY', recovery: { kind: 'none' } });
  expect(await trial(up, `${drop}; ${create}`)).toMatchObject({ recovery: { kind: 'none' } });
});
it('keeps table identity across a rename without including oids in results', async () => {
  const original = (await snapshot(db)).oids.get('public.messages');
  expect(original).toBeDefined();
  await db.exec('ALTER TABLE messages RENAME TO newer');
  try { expect((await snapshot(db)).oids.get('public.newer')).toBe(original); }
  finally { await db.exec('ALTER TABLE newer RENAME TO messages'); }
  const result = await trial('ALTER TABLE messages RENAME TO newer', 'ALTER TABLE newer RENAME TO messages');
  expect(result).toMatchObject({ verdict: 'SAFE', recovery: { kind: 'full' } });
  expect(JSON.stringify(result)).not.toContain('oid');
});
it('permits only the removed NOT NULL column to become nullable', async () => {
  expect(await trial(removeBody, nullable)).toMatchObject({ verdict: 'LOSSY',
    recovery: { kind: 'partial', lost: [{ table: 'public.messages', columns: ['body'], rows: 2 }] } });
  expect(await trial('DELETE FROM messages; ' + removeBody, nullable)).toMatchObject({ recovery: { kind: 'none' } });
});
it('distinguishes an allowed empty-mode relaxation from other schema drift', async () => {
  await db.exec('CREATE TABLE blank(k int, v text NOT NULL)');
  try {
    expect(await trial('ALTER TABLE blank DROP COLUMN v', 'ALTER TABLE blank ADD COLUMN v text'))
      .toMatchObject({ verdict: 'DRIFT', recovery: { kind: 'partial', lost: [] } });
    expect(await trial('SELECT 1', 'ALTER TABLE blank ALTER COLUMN v DROP NOT NULL'))
      .toMatchObject({ verdict: 'DRIFT', recovery: { kind: 'none' } });
  } finally { await db.exec('DROP TABLE blank'); }
});
it('counts only missing occurrences and accepts a restored nullable column with no default', async () => {
  await db.exec(`CREATE TABLE extra(v text); INSERT INTO extra VALUES (NULL),(NULL),('original')`);
  try {
    expect(await trial('ALTER TABLE extra DROP COLUMN v', 'ALTER TABLE extra ADD COLUMN v text'))
      .toMatchObject({ verdict: 'LOSSY', recovery: { kind: 'partial', lost: [{ table: 'public.extra', columns: ['v'], rows: 1 }] } });
  } finally { await db.exec('DROP TABLE extra'); }
});
it.each(['', '; UPDATE notes SET value=NULL'])('allows original defaults or nulls without a primary key: %s', async suffix => {
  expect(await trial(removeValue, addValue + suffix)).toMatchObject({ verdict: 'LOSSY',
    recovery: { kind: 'partial', lost: [{ table: 'public.notes', columns: ['value'], rows: 5 }] } });
});
it.each([
  [drop, `${restore}; INSERT INTO messages VALUES (3,'fake',1)`],
  [drop, restore.replace('body text', 'body varchar')],
  [drop, create], [drop, restore.replace(', CONSTRAINT positive CHECK(id>0)', '')],
  [drop, restore.replace(' REFERENCES users', '')], [drop, restore.replace('positive', 'renamed')],
  [drop, `${restore}; INSERT INTO users VALUES (2)`],
  [removeBody, `${nullable}; UPDATE messages SET body='invented' WHERE id=2`],
  [removeBody, `${nullable}; UPDATE messages SET owner=NULL WHERE id=2`],
  [removeValue, `${addValue}; UPDATE notes SET label='a' WHERE label='z'`],
  [removeValue, addValue.replace('lost', 'invented')],
  ['DELETE FROM messages', 'SELECT 1'],
])('rejects unproved changes: %s / %s', async (up, down) => {
  const result = await trial(up, down);
  expect(result.failure).toBeUndefined();
  expect(result.recovery.kind).toBe('none');
});
