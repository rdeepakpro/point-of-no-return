import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { record } from '../sandbox/protocol.js';

export interface Migration {
  file: string;
  name?: string;
  excluded?: string;
  timestamp: number;
}

export function checkPath(path: string): void {
  const forbidden = resolve(path).split(sep).some(part =>
    /^(ee|node_modules|\.git|\.env(?:\..*)?)$/i.test(part));
  if (forbidden) throw new Error(`Forbidden migration path: ${path}`);
}

export async function sourceFile(path: string): Promise<string> {
  checkPath(path);
  const canonical = await realpath(path);
  checkPath(canonical);
  if (!path.endsWith('.ts') || path.endsWith('.d.ts') || !(await lstat(path)).isFile()) {
    throw new Error(`Expected a regular TypeScript file: ${path}`);
  }
  return canonical;
}

export function identity(migration: Migration) {
  return migration.name ?? migration.timestamp;
}

export async function containedFile(root: string, file: string, sql = false) {
  if (isAbsolute(file) || file.split(/[\\/]/).includes('..')) throw new Error(`Path escapes root: ${file}`);
  const path = resolve(root, file);
  checkPath(path);
  const canonical = await realpath(path);
  checkPath(canonical);
  const local = relative(root, canonical);
  if (local === '..' || local.startsWith(`..${sep}`) || isAbsolute(local)) throw new Error(`Path escapes root: ${file}`);
  if (!sql) return sourceFile(path);
  if (!file.endsWith('.sql') || !(await lstat(path)).isFile()) throw new Error(`Expected SQL file: ${file}`);
  return canonical;
}

export async function manifest(path: string, override?: string) {
  checkPath(path);
  checkPath(await realpath(path));
  const config: unknown = JSON.parse(await readFile(path, 'utf8'));
  if (!record(config) || typeof config.root !== 'string' || !config.root.trim() || !Array.isArray(config.migrations)) {
    throw new Error('Expected manifest with root and migrations');
  }
  if (override !== undefined && !override.trim()) throw new Error('Expected a nonempty --root');
  const base = override ?? resolve(dirname(path), config.root);
  checkPath(base);
  const root = await realpath(base);
  checkPath(root);
  const migrations: Migration[] = [];
  const names = new Set<string>();
  for (const item of config.migrations as unknown[]) {
    if (!record(item)) throw new Error('Invalid manifest entry');
    const { name, timestamp, file, excluded } = item;
    if (typeof name !== 'string' || !name.trim() || typeof timestamp !== 'number' || !Number.isSafeInteger(timestamp) || timestamp < 0) {
      throw new Error('Invalid migration name or timestamp');
    }
    if (names.has(name)) throw new Error(`Duplicate migration name: ${name}`);
    names.add(name);
    if (typeof excluded === 'string' && excluded.trim()) {
      migrations.push({ name, timestamp, excluded, file: '' });
    } else if (excluded === undefined && typeof file === 'string') {
      migrations.push({ name, timestamp, file: await containedFile(root, file) });
    } else throw new Error(`Expected file or exclusion reason: ${name}`);
  }
  return { root, migrations: migrations.sort((a, b) => a.timestamp - b.timestamp) };
}

function timestampOf(name: string): number {
  const matches = name.match(/(?<!\d)\d{13}(?!\d)/g);
  if (matches?.length !== 1) throw new Error(`Expected one migration timestamp: ${name}`);
  return Number(matches[0]);
}

export async function discover(directory: string): Promise<Migration[]> {
  checkPath(directory);
  const root = await realpath(directory);
  checkPath(root);
  const migrations = new Map<number, Migration>();
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const name = entry.name;
    if (entry.isDirectory() || !name.endsWith('.ts') || name.endsWith('.d.ts')) continue;
    const timestamp = timestampOf(name);
    if (migrations.has(timestamp)) throw new Error(`Duplicate migration timestamp: ${timestamp}; use --manifest`);
    migrations.set(timestamp, { timestamp, file: await sourceFile(join(root, name)) });
  }
  return [...migrations.values()].sort((a, b) => a.timestamp - b.timestamp);
}
