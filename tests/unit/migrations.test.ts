import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { loadProfile } from '../../src/migrations/profile.js';
import { discover, manifest, sourceFile } from '../../src/migrations/discover.js';
import { bundleMigration } from '../../src/migrations/load.js';

const directory = 'tests/fixtures/migrations';
const insert = `${directory}/1700000000002-Insert.ts`;

it('sorts by numeric timestamp and returns absolute file paths', async () => {
  const migrations = await discover(directory);
  expect(migrations.map(m => m.timestamp)).toEqual([1700000000001, 1700000000002]);
  expect(migrations[1]?.file).toBe(await sourceFile(insert));
});

it('rejects missing and duplicate timestamps and symlinked sources', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'discovery-'));
  try {
    const invalid = join(dir, 'unknown.ts');
    await writeFile(invalid, '');
    await expect(discover(dir)).rejects.toThrow('Expected one migration timestamp');
    await rm(invalid);
    await symlink(await sourceFile(insert), join(dir, '1700000000002-linked.ts'));
    await expect(discover(dir)).rejects.toThrow('regular TypeScript file');
    await rm(join(dir, '1700000000002-linked.ts'));
    await writeFile(join(dir, '1700000000002-A.ts'), '');
    await writeFile(join(dir, 'B1700000000002.ts'), '');
    await expect(discover(dir)).rejects.toThrow(/Duplicate migration timestamp.*--manifest/);
  } finally {
    await rm(dir, { recursive: true });
  }
});

it.each(['ee', '.git', '.env.local', 'node_modules'])('refuses sources under %s', async name => {
  await expect(sourceFile(`${name}/hidden.ts`)).rejects.toThrow('Forbidden migration path');
});

it('validates manifest identities and confines migrations and source mappings to the canonical root', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'manifest-'));
  const path = join(dir, 'config.json');
  const root = join(dir, 'root');
  const entry = { name: 'M1', timestamp: 1, file: 'local.ts' };
  async function load(...migrations: unknown[]) {
    await writeFile(path, JSON.stringify({ root: 'root', migrations }));
    return manifest(path);
  }
  try {
    await mkdir(root);
    await writeFile(join(root, 'local.ts'), '');
    await writeFile(join(dir, 'outside.ts'), '');
    await symlink(dir, join(root, 'link'));
    const excluded = { name: 'Skip1', timestamp: 1, excluded: 'not licensed', file: 'ee/never.ts' };
    expect((await load(excluded, entry)).migrations.map(m => m.name)).toEqual(['Skip1', 'M1']);
    await expect(load(entry, entry)).rejects.toThrow('Duplicate migration name');
    for (const invalid of [null, {}, { ...entry, name: ' ' }, { ...entry, timestamp: 1.1 }, { ...excluded, excluded: ' ' }]) {
      await expect(load(invalid)).rejects.toThrow();
    }
    for (const file of ['../outside.ts', 'link/outside.ts', join(dir, 'outside.ts'), 'ee/a.ts', '.git/a.ts', 'node_modules/a.ts']) {
      await expect(load({ ...entry, file })).rejects.toThrow(/Forbidden|escapes root/);
      await writeFile(path, JSON.stringify({ sources: { x: file } }));
      await expect(loadProfile(path, [], await realpath(root))).rejects.toThrow(/Forbidden|escapes root/);
    }
    await writeFile(path, JSON.stringify({ root: 'missing', migrations: [entry] }));
    const history = await manifest(path, root);
    expect(history.migrations[0]?.file).toBe(await realpath(join(root, 'local.ts')));
    await writeFile(path, JSON.stringify({ skip: { 1: 'timestamp not a name' } }));
    await expect(loadProfile(path, history.migrations)).rejects.toThrow('Invalid skip');
  } finally {
    await rm(dir, { recursive: true });
  }
});

it('erases TypeORM types and bundles only approved local sources', async () => {
  await expect(bundleMigration(insert)).rejects.toThrow('Unsupported import: ../helper.js');
  const code = await bundleMigration(insert, ['tests/fixtures/helper.ts']);
  expect(code).not.toContain('typeorm');
  expect(code).toContain("parent's parameter");
});
