import { readFile, realpath } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { checkPath, sourceFile, type Migration } from './discover.js';
import { record } from '../sandbox/protocol.js';

export interface Profile {
  imports: Map<string, string>;
  skip: Map<number, string>;
}

export async function loadProfile(path: string | undefined, migrations: Migration[]): Promise<Profile> {
  const profile: Profile = { imports: new Map(), skip: new Map() };
  if (path === undefined) return profile;
  checkPath(path);
  checkPath(await realpath(path));
  const config: unknown = JSON.parse(await readFile(path, 'utf8'));
  if (!record(config) || Object.keys(config).some(key => !['imports', 'skip'].includes(key))) {
    throw new Error('Expected profile with imports and/or skip');
  }
  const { imports = {}, skip = {} } = config;
  if (!record(imports) || !record(skip)) throw new Error('Expected profile maps');
  for (const [name, file] of Object.entries(imports)) {
    if (!name.trim() || typeof file !== 'string') throw new Error(`Invalid shim: ${name}`);
    profile.imports.set(name, await sourceFile(resolve(dirname(path), file)));
  }
  for (const [id, message] of Object.entries(skip)) {
    if (!migrations.some(m => String(m.timestamp) === id) || typeof message !== 'string' || !message.trim()) {
      throw new Error(`Invalid skip or missing reason: ${id}`);
    }
    profile.skip.set(Number(id), message);
  }
  return profile;
}
