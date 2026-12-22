import { lstat, readdir, realpath } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';

export interface Migration {
  file: string;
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
    if (migrations.has(timestamp)) throw new Error(`Duplicate migration timestamp: ${timestamp}`);
    migrations.set(timestamp, { timestamp, file: await sourceFile(join(root, name)) });
  }
  return [...migrations.values()].sort((a, b) => a.timestamp - b.timestamp);
}
