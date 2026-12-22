import type { PGlite } from '@electric-sql/pglite';

export interface Column {
  name: string;
  type: string;
  nullable: boolean;
  expression: string | null;
  generated: string;
  identity: string;
  label: string | null;
}
interface ForeignKey { parent: string; local: string[]; remote: string[] }
export interface Table {
  name: string;
  relation: string;
  columns: Column[];
  primaryKey: string[];
  notNull: Record<string, string>;
  references: ForeignKey[];
  constraints: string[];
  indexes: string[];
}
export function quote(name: string) {
  return `"${name.replaceAll('"', '""')}"`;
}

const userSchema = `n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'`;
const tables = `SELECT format('%I.%I',n.nspname,c.relname) AS name, c.relname AS relation, c.oid,
  ARRAY(SELECT a.attname FROM pg_constraint k CROSS JOIN LATERAL unnest(k.conkey) WITH ORDINALITY u(i,pos)
    JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=i
    WHERE k.conrelid=c.oid AND k.contype='p' ORDER BY pos) AS "primaryKey",
  COALESCE((SELECT jsonb_object_agg(a.attname,format('%I %s',k.conname,pg_get_constraintdef(k.oid)))
    FROM pg_constraint k JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=k.conkey[1]
    WHERE k.conrelid=c.oid AND k.contype='n'), '{}') AS "notNull",
  ARRAY(SELECT json_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
    'nullable',NOT a.attnotnull,'expression',pg_get_expr(d.adbin,d.adrelid),
    'generated',a.attgenerated,'identity',a.attidentity,
    'collation',a.attcollation::regcollation::text,
    'label',(SELECT enumlabel FROM pg_enum WHERE enumtypid=a.atttypid ORDER BY enumsortorder LIMIT 1))
    FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
    WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attname) AS columns,
  ARRAY(SELECT json_build_object('parent',format('%I.%I',pn.nspname,p.relname),
    'local',ARRAY(SELECT attname FROM unnest(k.conkey) WITH ORDINALITY u(i,pos)
      JOIN pg_attribute ON attrelid=c.oid AND attnum=i ORDER BY pos),
    'remote',ARRAY(SELECT attname FROM unnest(k.confkey) WITH ORDINALITY u(i,pos)
      JOIN pg_attribute ON attrelid=p.oid AND attnum=i ORDER BY pos))
    FROM pg_constraint k JOIN pg_class p ON p.oid=k.confrelid JOIN pg_namespace pn ON pn.oid=p.relnamespace
    WHERE k.conrelid=c.oid AND k.contype='f' ORDER BY k.conname) AS "references",
  ARRAY(SELECT format('%I %s',conname,pg_get_constraintdef(oid)) FROM pg_constraint
    WHERE conrelid=c.oid ORDER BY conname) AS constraints,
  ARRAY(SELECT pg_get_indexdef(indexrelid) FROM pg_index WHERE indrelid=c.oid ORDER BY 1) AS indexes
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE c.relkind IN ('r','p') AND ${userSchema} AND c.oid <> $1::oid ORDER BY 1`;

type Relation = Table & { oid: number };
export async function catalog(db: PGlite, excludedOid = 0) {
  return (await db.query<Relation>(tables, [excludedOid])).rows;
}

export interface Snapshot {
  oids: Map<string, number>;
  schema: Map<string, string>;
  data: Map<string, string[]>;
}

// Use PostgreSQL text output per cell, never JS numeric/date or object conversion.
// A text array preserves SQL NULL, quoting, and even duplicate JSON object keys.
function rowQuery(table: Table, index: number) {
  const cells = table.columns.map(column => `${quote(column.name)}::text`);
  return `SELECT ${index} AS i, ARRAY[${cells.join(',')}]::text[]::text AS value FROM ONLY ${table.name}`;
}

// Locale collation can tie distinct rows or enum labels.
export function compareCodeUnits(left: string, right: string) {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export async function snapshot(db: PGlite, relations?: Relation[]): Promise<Snapshot> {
  const list = relations ?? await catalog(db);
  const schema = new Map<string, string>();
  const data = new Map<string, string[]>();
  const enums = await db.query<{ name: string; labels: string[] }>(`SELECT
    format('%I.%I',n.nspname,t.typname) AS name, array_agg(e.enumlabel ORDER BY e.enumsortorder) AS labels
    FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace LEFT JOIN pg_enum e ON t.oid=e.enumtypid
    WHERE t.typtype='e' AND ${userSchema} GROUP BY 1 ORDER BY 1`);
  for (const item of enums.rows) schema.set(`enum ${item.name}`, JSON.stringify(item.labels));
  const oids = new Map<string, number>();
  for (const { oid, ...table } of list) {
    oids.set(table.name, oid);
    schema.set(table.name, JSON.stringify(table));
    data.set(table.name, []);
  }
  let bytes = 0;
  for (let i = 0; i < list.length; i += 32) {
    const batch = list.slice(i, i + 32);
    const sql = batch.map(rowQuery).join(' UNION ALL ');
    const result = await db.query<{ i: number; value: string }>(`${sql} LIMIT 100001`);
    if (result.rows.length > 100000) throw new Error('Snapshot row limit exceeded');
    for (const row of result.rows) {
      bytes += Buffer.byteLength(row.value);
      if (bytes > 32 * 1024 * 1024) throw new Error('Snapshot size limit exceeded');
      const table = batch[row.i];
      if (table) data.get(table.name)?.push(row.value);
    }
  }
  for (const rows of data.values()) rows.sort(compareCodeUnits);
  return { schema, data, oids };
}
