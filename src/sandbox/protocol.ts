import type { Readable } from 'node:stream';

export type Parameter = string | number | boolean | null;
export type Row = Record<string, unknown>;
export type Query = { sql: string; parameters: Parameter[] };
export type Request = Query | { done: true; transaction: boolean } | { error: string };
export type Reply = { rows: Row[] } | { error: string };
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
  if (typeof value.error === 'string') return { error: value.error };
  if (value.done === true && typeof value.transaction === 'boolean') {
    return { done: true, transaction: value.transaction };
  }
  return query(value.sql, value.parameters);
}

export function reply(value: unknown): Row[] {
  if (record(value)) {
    if (typeof value.error === 'string') throw new Error(value.error);
    if (Array.isArray(value.rows) && value.rows.every(record)) return value.rows;
  }
  throw new Error('Invalid database response');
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
