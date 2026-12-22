#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { discover, type Migration } from './migrations/discover.js';
import { loadProfile, type Profile } from './migrations/profile.js';
import { bundleMigration } from './migrations/load.js';
import { writeResults } from './output/jsonl.js';
import { run } from './rehearsal/engine.js';
import type { Executor } from './rehearsal/trial.js';
import type { Network } from './sandbox/launch.js';
import { reason } from './sandbox/protocol.js';
import { runBundle } from './sandbox/runner.js';

function worker(profile: Profile, network: Network): Executor {
  let current: { file: string; bundle: Promise<string> } | undefined;
  return async ({ file }, direction, execute, start) => {
    if (current?.file !== file) current = { file, bundle: bundleMigration(file, [], profile.imports) };
    await runBundle(await current.bundle, direction, network, 30000, { execute, start });
  };
}

function endpoint(migrations: Migration[], id: string | undefined, index: number) {
  const match = id === undefined ? migrations.at(index) : migrations.find(m => String(m.timestamp) === id);
  if (!match) throw new Error(`Unknown migration: ${id ?? 'empty directory'}`);
  return match.timestamp;
}

export async function cli(args: string[], execute?: Executor) {
  try {
    const { values } = parseArgs({ args, options: {
      migrations: { type: 'string' }, out: { type: 'string' }, profile: { type: 'string' },
      from: { type: 'string' }, to: { type: 'string' }, 'allow-unsandboxed-network': { type: 'boolean' },
    } });
    if (!values.migrations || !values.out) throw new Error('Required: --migrations <dir> --out <new file>');
    const migrations = await discover(values.migrations);
    const from = endpoint(migrations, values.from, 0);
    const to = endpoint(migrations, values.to, -1);
    if (from > to) throw new Error('--from must not exceed --to');
    const profile = await loadProfile(values.profile, migrations);
    const network = values['allow-unsandboxed-network'] ? 'unsandboxed' : 'blocked';
    return await writeResults(values.out, run({ migrations, from, to, network, skip: profile.skip,
      execute: execute ?? worker(profile, network) }));
  } catch (error) {
    console.error(reason(error));
    return 2;
  }
}

if (import.meta.main) process.exitCode = await cli(process.argv.slice(2));
