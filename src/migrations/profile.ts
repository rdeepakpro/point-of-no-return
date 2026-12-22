import { readFile, realpath } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { checkPath, containedFile, identity, sourceFile, type Migration } from './discover.js';
import { record } from '../sandbox/protocol.js';

export interface Profile {
  imports: Map<string, string>;
  skip: Map<string | number, string>;
  setup?: string;
}

export async function loadProfile(path: string | undefined, migrations: Migration[], root?: string): Promise<Profile> {
  const profile: Profile = { imports: new Map(), skip: new Map() };
  if (path === undefined) return profile;
  checkPath(path);
  checkPath(await realpath(path));
  const config: unknown = JSON.parse(await readFile(path, 'utf8'));
  if (!record(config) || Object.keys(config).some(key => !['imports', 'skip', 'setup', 'sources'].includes(key))) {
    throw new Error('Invalid profile options');
  }
  const { imports = {}, skip = {}, sources = {}, setup } = config;
  if (!record(imports) || !record(skip) || !record(sources)) throw new Error('Expected profile maps');
  if (setup !== undefined) {
    if (typeof setup !== 'string') throw new Error('Expected setup SQL path');
    profile.setup = await readFile(await containedFile(await realpath(dirname(path)), setup, true), 'utf8');
  }
  for (const [name, file] of Object.entries(sources)) {
    if (!root || !name.trim() || typeof file !== 'string' || Object.hasOwn(imports, name)) {
      throw new Error(`Invalid source or missing manifest root: ${name}`);
    }
    profile.imports.set(name, await containedFile(root, file));
  }
  for (const [name, file] of Object.entries(imports)) {
    if (!name.trim() || typeof file !== 'string') throw new Error(`Invalid shim: ${name}`);
    profile.imports.set(name, await sourceFile(resolve(dirname(path), file)));
  }
  for (const [id, message] of Object.entries(skip)) {
    const match = migrations.find(m => String(identity(m)) === id);
    if (!match || typeof message !== 'string' || !message.trim()) {
      throw new Error(`Invalid skip or missing reason: ${id}`);
    }
    profile.skip.set(identity(match), message);
  }
  return profile;
}
