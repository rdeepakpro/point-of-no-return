import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { discover, sourceFile } from '../../src/migrations/discover.js';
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
    await expect(discover(dir)).rejects.toThrow('Duplicate migration timestamp');
  } finally {
    await rm(dir, { recursive: true });
  }
});

it.each(['ee', '.git', '.env.local', 'node_modules'])('refuses sources under %s', async name => {
  await expect(sourceFile(`${name}/hidden.ts`)).rejects.toThrow('Forbidden migration path');
});

it('erases TypeORM types and bundles only approved local sources', async () => {
  await expect(bundleMigration(insert)).rejects.toThrow('Unsupported import: ../helper.js');
  const code = await bundleMigration(insert, ['tests/fixtures/helper.ts']);
  expect(code).not.toContain('typeorm');
  expect(code).toContain("parent's parameter");
});
