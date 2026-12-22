import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, truncateSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';

export const digest = (text: string) => createHash('sha256').update(text).digest('hex');
export function read<T>(path: string, fallback: T): T {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as T : fallback;
}
function sync(path: string, mode: string, text?: string) {
  const fd = openSync(path, mode, 0o600);
  try {
    if (text !== undefined) writeFileSync(fd, text);
    fsyncSync(fd);
  } finally { closeSync(fd); }
}
export function atomic(path: string, value: unknown) {
  sync(path + '.tmp', 'w', JSON.stringify(value));
  renameSync(path + '.tmp', path);
  sync(dirname(path), 'r');
}
export function append(path: string, value: string) { sync(path, 'a', value + '\n'); }
export function lines<T>(path: string, recover?: (tail: string) => void): T[] {
  if (!existsSync(path)) return [];
  const bytes = readFileSync(path);
  const end = bytes.lastIndexOf(10) + 1;
  if (end < bytes.length) {
    if (!recover) throw new Error('Torn last line');
    recover(bytes.subarray(end).toString('base64'));
    truncateSync(path, end);
    sync(path, 'a');
  }
  return bytes.subarray(0, end).toString().split('\n').slice(0, -1).map(line => JSON.parse(line) as T);
}
