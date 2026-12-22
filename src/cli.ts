#!/usr/bin/env node
import type { CoverageMap } from 'istanbul-lib-coverage';
import { meter, withCoverage } from './migrations/coverage.js';
import { parseArgs } from 'node:util';
import { discover, identity, manifest, type Migration } from './migrations/discover.js';
import { loadProfile, type Profile } from './migrations/profile.js';
import { bundleMigration } from './migrations/load.js';
import { writeResults } from './output/jsonl.js';
import { run } from './rehearsal/engine.js';
import type { Executor } from './rehearsal/trial.js';
import type { Network } from './sandbox/launch.js';
import { reason } from './sandbox/protocol.js';
import { runBundle } from './sandbox/runner.js';

function worker(profile: Profile, network: Network, map?: CoverageMap): Executor {
  const measurement = map && meter(map);
  let current: { file: string; bundle: Promise<string> } | undefined;
  return async ({ file }, direction, execute, start) => {
    if (current?.file !== file) current = { file, bundle: bundleMigration(file, [], profile.imports, measurement?.transform) };
    await runBundle(await current.bundle, direction, network, 30000, { execute, start, collect: measurement?.collect });
  };
}

function endpoint(migrations: Migration[], id: string | undefined, index: number) {
  const match = id === undefined ? migrations.at(index) : migrations.find(m => String(identity(m)) === id);
  if (!match) throw new Error(`Unknown migration: ${id ?? 'empty directory'}`);
  return match;
}

export async function cli(args: string[], execute?: Executor, selected?: ReadonlySet<string>) {
  try {
    const { values } = parseArgs({ args, options: {
      coverage: { type: 'string' }, manifest: { type: 'string' }, root: { type: 'string' },
      migrations: { type: 'string' }, out: { type: 'string' }, profile: { type: 'string' },
      from: { type: 'string' }, to: { type: 'string' }, 'allow-unsandboxed-network': { type: 'boolean' },
    } });
    if (!values.out || Boolean(values.migrations) === Boolean(values.manifest) || (values.root !== undefined && !values.manifest)) {
      throw new Error('Required: (--migrations <dir> | --manifest <json> [--root <dir>]) --out <new file>');
    }
    const history = values.manifest ? await manifest(values.manifest, values.root) : undefined;
    const migrations = history?.migrations ?? await discover(values.migrations ?? '');
    const from = endpoint(migrations, values.from, 0);
    const to = endpoint(migrations, values.to, -1);
    if (migrations.indexOf(from) > migrations.indexOf(to)) throw new Error('--from must not exceed --to');
    const profile = await loadProfile(values.profile, migrations, history?.root);
    const network = values['allow-unsandboxed-network'] ? 'unsandboxed' : 'blocked';
    const baseline = execute ?? worker(profile, network);
    const out = values.out;
    const rehearse = (map?: CoverageMap) => writeResults(out, run({ migrations, selected, from: identity(from), to: identity(to), network, ...profile,
      onBaselineBlocked: ({ message }) => console.error(`Baseline blocked at ${message.replace(/[\r\n]+/g, ' ')}`),
      baseline, execute: map ? worker(profile, network, map) : baseline }));
    if (values.coverage !== undefined) return await withCoverage(values.coverage, history?.root ?? process.cwd(), rehearse);
    return await rehearse();
  } catch (error) {
    console.error(reason(error));
    return 2;
  }
}

if (import.meta.main) process.exitCode = await cli(process.argv.slice(2));
