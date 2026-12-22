import { mkdirSync } from 'node:fs';
import { append, digest, lines } from './storage.js';

export interface Clock { now(): number; sleep(ms: number): Promise<void> }
type Data = Record<string, string | number | boolean>;
export interface Entry {
  seq: number; at: string; pid: number; type: string; member: string; migration: string;
  key: string; data: Data; prev: string; hash: string;
}
function hash(row: Omit<Entry, 'hash'>) { return digest(row.prev + JSON.stringify(row)); }
const gap = 180000;
export function verify(rows: Entry[]) {
  let prev = '', last = 0, start = 0, longestMs = 0, gaps = 0;
  for (const [index, { hash: saved, ...row }] of rows.entries()) {
    if (row.seq !== index + 1 || row.prev !== prev || saved !== hash(row)) throw new Error(`Broken chain at ${index + 1}`);
    const time = Date.parse(row.at);
    const interrupted = index > 0 && time - last > gap;
    if (interrupted) gaps++;
    if (!index || interrupted || row.type === 'resume') start = time;
    longestMs = Math.max(longestMs, time - start);
    last = time;
    prev = saved;
  }
  return { events: rows.length, gaps, longestMs, head: prev };
}
export function publicText(value: string) {
  return value.slice(0, 1000).split(/\s+/).map(word => {
    if (word.includes('@') || word.includes('=') || word.includes('://')) return '[redacted]';
    if (/(?:\/Users\/|\/home\/|[A-Z]:\\Users\\|~\/|gh[pousr]_|github_pat_|sk-|squ_|sqp_)/i.test(word)) return '[redacted]';
    return word;
  }).join(' ').slice(0, 400);
}
export class Events {
  readonly rows: Entry[];
  readonly dir: string;
  constructor(readonly root: string, readonly clock: Clock) {
    this.dir = root + '/private';
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    let torn = false;
    this.rows = lines(root + '/events.jsonl', tail => {
      append(root + '/torn.log', tail);
      torn = true;
    });
    verify(this.rows);
    if (torn) this.emit('torn');
  }
  emit(type: string, data: Data = {}, key = '', member = 'Crew') {
    const now = this.clock.now(), last = this.rows.at(-1);
    const elapsed = last ? now - Date.parse(last.at) : 0;
    if (elapsed > gap && type !== 'gap') this.emit('gap', { elapsed });
    const row = { seq: this.rows.length + 1, at: new Date(now).toISOString(), pid: process.pid,
      type, member, migration: key.split(':')[0] ?? '', key, data, prev: this.rows.at(-1)?.hash ?? '' };
    const entry = { ...row, hash: hash(row) };
    append(this.root + '/events.jsonl', JSON.stringify(entry));
    this.rows.push(entry);
    append(this.root + '/night-shift.log', `${row.at} [${row.pid}] ${member} ${type} ${key} ${JSON.stringify(data)}`);
  }
  once(type: string, data: Data, key: string, member?: string) {
    if (!this.rows.some(r => r.key === key && r.type === type)) this.emit(type, data, key, member);
  }
}
