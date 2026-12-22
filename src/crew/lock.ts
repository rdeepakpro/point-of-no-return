import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { atomic, read } from './storage.js';

export interface Owner { pid: number; start: string }
export function started(pid: number) {
  if (!Number.isSafeInteger(pid) || pid < 2) throw new Error('Invalid owner');
  const result = spawnSync('ps', ['-p', String(pid), '-o', 'lstart='], { encoding: 'utf8', env: { LC_ALL: 'C', PATH: '/bin:/usr/bin' } });
  if (result.status === 1 && !result.stderr) return '';
  if (result.status !== 0 || !result.stdout.trim()) throw new Error('Cannot check process lifetime');
  return result.stdout.trim();
}
export function matches(owner: Owner, identity = started) { return Boolean(owner.start) && identity(owner.pid) === owner.start; }
export function lock(root: string, identity = started) {
  const dir = root + '/private';
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // Publish before inspecting contenders. Never unlink a path a new owner could have reused.
  const mine = `lock-${randomUUID()}.json`;
  const release = () => rmSync(dir + '/' + mine, { force: true });
  atomic(dir + '/' + mine, { pid: process.pid, start: identity(process.pid) });
  try {
    for (const name of readdirSync(dir)) {
      if (name === mine || !/^lock-.*\.json$/.test(name)) continue;
      const path = dir + '/' + name;
      const previous = read<Owner | null>(path, null);
      if (previous && identity(previous.pid) === previous.start) throw new Error('Run locked');
      rmSync(path, { force: true });
    }
    return release;
  } catch (error) { release(); throw error; }
}
