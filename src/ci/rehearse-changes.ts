import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { cli } from '../cli.js';

const target = resolve(import.meta.dirname, '../../targets/activepieces');
const folders = ['postgres', 'common'].map(name => `packages/server/api/src/app/database/migration/${name}/`);
const revision = /^[a-f\d]{40}$/i;

async function changes(root: string, base: string, head: string) {
  const { stdout } = await promisify(execFile)('git', ['diff', '--name-only', '--no-renames', '-z', `${base}...${head}`, '--', ...folders], { cwd: root });
  return stdout.split('\0').filter(file => file.endsWith('.ts'));
}

async function selection(manifest: string, files: string[]) {
  const { migrations } = JSON.parse(await readFile(manifest, 'utf8')) as { migrations: { file?: string; name: string }[] };
  const names = new Set<string>();
  let last = '';
  for (const migration of migrations) {
    if (migration.file && files.includes(migration.file)) {
      names.add(migration.name);
      last = migration.name;
    }
  }
  for (const file of files) {
    if (!migrations.some(m => m.file === file)) console.log(`${JSON.stringify(file)} UNTESTED: missing from manifest`);
  }
  return { names, last, missing: names.size !== files.length };
}

export async function rehearseChanges(args: string[], rehearse = cli, diff = changes) {
  const { values: { root, base = '', head, out } } = parseArgs({ args, options: {
    root: { type: 'string' }, base: { type: 'string' }, head: { type: 'string' }, out: { type: 'string' },
  } });
  if (!root || !out || !head || !revision.test(head) || (base && !revision.test(base))) {
    throw new Error('Expected --root, --out, --head <40 hex> and optional --base <40 hex or empty>');
  }
  // The arguments may come from an automated caller, so never write outside the folder it runs in.
  const folder = resolve(process.cwd(), out);
  if (!folder.startsWith(process.cwd() + sep)) throw new Error('--out must be inside the current folder');
  const manifest = join(target, 'manifest.json');
  const selected = base ? await selection(manifest, await diff(root, base, head)) : undefined;
  await mkdir(folder, { recursive: true });
  const results = join(folder, 'results.jsonl'), coverage = join(folder, 'lcov.info');
  if (selected && !selected.names.size) {
    for (const file of [results, coverage]) await writeFile(file, '', { flag: 'wx' });
    return Number(selected.missing);
  }
  const bounds = selected ? ['--to', selected.last] : [];
  const status = await rehearse(['--root', root, '--manifest', manifest, '--profile', join(target, 'profile.json'),
    '--coverage', coverage, '--out', results, ...bounds], undefined, selected?.names);
  if (status === 2) return status;
  let failed = selected?.missing ?? false;
  for (const line of (await readFile(results, 'utf8')).split('\n').filter(Boolean)) {
    const { name, verdict } = JSON.parse(line) as { name: string; verdict: string };
    console.log(`${name} ${verdict}`);
    if (base && (verdict === 'BROKEN' || verdict === 'UNTESTED')) failed = true;
  }
  return Number(failed);
}

if (import.meta.main) process.exitCode = await rehearseChanges(process.argv.slice(2));
