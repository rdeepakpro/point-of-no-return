import type { PGlite } from '@electric-sql/pglite';

export interface Bookkeeping { oid: number; name: string | undefined }

export async function initialize(db: PGlite, setup?: string) {
  if (setup) await db.exec(setup);
  if (db.isInTransaction()) throw new Error('Setup left a transaction open');
  const existing = await db.query('SELECT FROM pg_class WHERE oid=to_regclass(\'public.migrations\')');
  if (existing.rows.length) return undefined;
  await db.exec(`CREATE TABLE public.migrations (
    id serial PRIMARY KEY, timestamp bigint NOT NULL, name varchar NOT NULL)`);
  const [table] = (await db.query<{ oid: number }>("SELECT 'public.migrations'::regclass::oid AS oid")).rows;
  if (!table) throw new Error('Missing migrations table');
  return table.oid;
}

export async function recordUp(db: PGlite, timestamp: number, book: Bookkeeping) {
  if (!book.name) throw new Error('Cannot determine migration class name; use --manifest');
  await db.query('INSERT INTO public.migrations(timestamp,name) VALUES ($1,$2)', [timestamp, book.name]);
}
