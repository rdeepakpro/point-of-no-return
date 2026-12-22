import type { Readable } from 'node:stream';

export type Parameter = string | number | boolean | null;
export type Row = Record<string, unknown>;
export type Query = { sql: string; parameters: Parameter[] };
export type Raw = Row[] | [Row[], number] | undefined;
export type Metadata = { transaction: boolean; breaking?: unknown; release?: unknown };
export class MigrationError extends Error {}
export type Request = Query | { coverage: unknown } | { start: Metadata } | { done: true; transaction: boolean } |
  { error: string; migration?: boolean };
export type Reply = { rows: Raw } | { batch: true } | { error: string };
const limit = 1024 * 1024;

export function record(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function scalar(value: unknown): value is Parameter {
  return value === null || typeof value === 'string' || typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value));
}

export function query(sql: unknown, parameters: unknown): Query {
  if (typeof sql !== 'string' || !sql.trim() || sql.includes('\0') ||
      !Array.isArray(parameters) || parameters.length > 65535 || !parameters.every(scalar)) {
    throw new Error('Invalid query or unsupported parameters');
  }
  return { sql, parameters };
}

export function request(value: unknown): Request {
  if (!record(value)) throw new Error('Invalid worker message');
  if ('coverage' in value) {
    if (Object.keys(value).length !== 1) throw new Error('Invalid coverage message');
    return { coverage: value.coverage };
  }
  if (typeof value.error === 'string') return value.migration === true
    ? { error: value.error, migration: true } : { error: value.error };
  if (value.done === true && typeof value.transaction === 'boolean') {
    return { done: true, transaction: value.transaction };
  }
  if (record(value.start) && typeof value.start.transaction === 'boolean') {
    const start: Metadata = { transaction: value.start.transaction };
    if ('breaking' in value.start) start.breaking = value.start.breaking;
    if ('release' in value.start) start.release = value.start.release;
    return { start };
  }
  return query(value.sql, value.parameters);
}

export function reply(value: unknown): Raw {
  if (record(value)) {
    if (value.batch === true) return undefined;
    const pair = value.rows;
    if (Array.isArray(pair) && pair.length === 2 && Array.isArray(pair[0]) && pair[0].every(record)
        && typeof pair[1] === 'number') return [pair[0], pair[1]];
    if (typeof value.error === 'string') throw new Error(value.error);
    if (Array.isArray(value.rows) && value.rows.every(record)) return value.rows;
  }
  throw new Error('Invalid database response');
}

export function counters() {
  const files = (globalThis as { __rehearsal__?: Record<string, Record<string, unknown>> }).__rehearsal__ ?? {};
  for (const file of Object.values(files)) {
    delete file.hash;
    delete file._coverageSchema;
  }
  return files;
}

export function encode(message: Request | Reply): string {
  const text = JSON.stringify(message);
  if (Buffer.byteLength(text) > limit) throw new Error('Message exceeds 1 MiB');
  return `${text}\n`;
}

export async function* messages(stream: Readable): AsyncGenerator<unknown> {
  let pending = '';
  stream.setEncoding('utf8');
  for await (const chunk of stream) {
    if (typeof chunk !== 'string') throw new Error('Invalid stream');
    const lines = (pending + chunk).split('\n');
    pending = lines.pop() ?? '';
    if (Buffer.byteLength(pending) > limit) throw new Error('Message exceeds 1 MiB');
    for (const line of lines) {
      if (Buffer.byteLength(line) > limit) throw new Error('Message exceeds 1 MiB');
      yield JSON.parse(line) as unknown;
    }
  }
  if (pending) throw new Error('Truncated message');
}

export function reason(error: unknown): string {
  if (error instanceof Error && 'permission' in error && typeof error.permission === 'string') {
    return `${error.permission}: ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
}
