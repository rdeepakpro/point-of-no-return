import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { cli } from '../../src/cli.js';
import { discover } from '../../src/migrations/discover.js';
import { run, type Result } from '../../src/rehearsal/engine.js';
import type { Executor } from '../../src/rehearsal/trial.js';
import { executeMigration } from '../../src/sandbox/execute.js';
import { Setup } from '../fixtures/history/1800000000001-Setup.js';
import { Safe } from '../fixtures/history/1800000000002-Safe.js';
import { Broken } from '../fixtures/history/1800000000003-Broken.js';
import { Lossy } from '../fixtures/history/1800000000004-Lossy.js';
import { Truncate } from '../fixtures/history/1800000000005-Truncate.js';
import { Required } from '../fixtures/history/1800000000006-Required.js';
import { Copy } from '../fixtures/history/1800000000007-Copy.js';
import { Unsupported } from '../fixtures/history/1800000000008-Unsupported.js';

import { Start2 } from '../fixtures/ordered/1700000000009-Start.js';
import { Check2 } from '../fixtures/ordered/more/Check.js';
import { Last3 } from '../fixtures/ordered/Last.js';

const directory = 'tests/fixtures/history';
const fixtures = [Setup, Safe, Broken, Lossy, Truncate, Required, Copy, Unsupported];
const first = 1800000000001;
const execute: Executor = async ({ timestamp }, direction, query, start) => {
  await executeMigration({ fixture: fixtures[timestamp - first] }, direction, query, start);
};

it('replays prerequisites, isolates all six verdicts in each mode and uses disposable copies', async () => {
  const results: Result[] = [];
  for await (const result of run({ migrations: await discover(directory), from: first + 1, to: first + 7,
    skip: new Map(), network: 'blocked', execute })) results.push(result);
  const [safe, broken, lossy, truncate, required, copy, unsupported] = results;
  for (const mode of ['seeded', 'empty'] as const) {
    expect(safe?.[mode]).toMatchObject({ verdict: 'SAFE', method: 'transaction' });
    expect(broken?.[mode]).toMatchObject({ verdict: 'DRIFT', down: { schema: [{ name: 'public.ledger' }] } });
    expect(lossy?.[mode]).toMatchObject({ verdict: 'LOSSY' });
    expect(truncate?.[mode]).toMatchObject({ verdict: 'POINT_OF_NO_RETURN' });
    expect(copy?.[mode]).toMatchObject({ verdict: 'SAFE', method: 'copy' });
    expect(unsupported?.[mode]).toMatchObject({ verdict: 'UNTESTED', failure: { phase: 'up' } });
  }
  expect(safe?.metadata).toEqual({ transaction: true, breaking: false, release: 'fixture' });
  expect(required?.seeded).toMatchObject({ verdict: 'BROKEN', failure: { phase: 'down', sqlstate: '23502' } });
  expect(required?.empty.verdict).toBe('SAFE');
  expect(required?.verdict).toBe('BROKEN');
}, 60000);

it('omits a skipped prerequisite from both histories without blocking later work', async () => {
  const options = { migrations: await discover(directory), from: first + 2, to: first + 2,
    skip: new Map([[first + 1, 'unavailable module']]), network: 'blocked' as const, execute };
  const results = [];
  for await (const result of run(options)) results.push(result);
  expect(results).toMatchObject([{ timestamp: first + 2, verdict: 'DRIFT',
    assumptions: [{ timestamp: first + 1, reason: 'unavailable module' }] }]);
  expect(results[0]?.empty.down?.schema[0]?.before).not.toContain('reversible');
}, 30000);

it('records directory class names and prioritizes a down crash over an unsupported mode', async () => {
  const rows = [];
  for await (const result of run({ migrations: await discover(directory), from: first + 1, to: first + 1,
    setup: 'CREATE TABLE probe(n int NOT NULL)', network: 'blocked', skip: new Map(),
    execute: async (migration, direction, query, start) => {
      if (migration.timestamp === first) return execute(migration, direction, query, start);
      if (direction === 'down') {
        await query({ sql: `SELECT 1 / (count(*) = 2)::int FROM migrations WHERE name IN ('Setup','Safe')`, parameters: [] });
        const seeded = await query({ sql: 'SELECT n FROM probe', parameters: [] });
        if (!seeded?.length) throw new Error('Unsupported: empty branch');
        await query({ sql: 'DROP TABLE absent', parameters: [] });
      }
    } })) rows.push(result);
  expect(rows).toMatchObject([{ verdict: 'BROKEN', seeded: { failure: { phase: 'down', sqlstate: '42P01' } },
    empty: { verdict: 'UNTESTED', failure: { message: 'Unsupported: empty branch' } } }]);
}, 30000);

it('keeps an application-owned migrations table in seeds and comparisons', async () => {
  const rows = [];
  for await (const result of run({ migrations: await discover(directory), from: first, to: first,
    setup: 'CREATE TABLE migrations(label text NOT NULL)', network: 'blocked', skip: new Map(),
    execute: async (_, direction, query) => {
      if (direction === 'up') await query({ sql: 'DELETE FROM migrations', parameters: [] });
    } })) rows.push(result);
  expect(rows).toMatchObject([{ verdict: 'LOSSY', seeded: { down: { data: [{ name: 'public.migrations' }] } },
    empty: { verdict: 'SAFE' } }]);
}, 30000);

it('produces identical evidence across named shards split inside a timestamp tie', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ordered-'));
  const root = 'tests/fixtures/ordered';
  const classes = new Map<string, unknown>([['Start2', Start2], ['Check2', Check2], ['Last3', Last3]]);
  async function shard(file: string, ...bounds: string[]) {
    const out = join(dir, file);
    const status = await cli(['--manifest', `${root}/manifest.json`, '--root', root,
      '--profile', `${root}/profile.json`, '--out', out, ...bounds], async (migration, direction, query, start) => {
      await executeMigration({ fixture: classes.get(migration.name ?? '') }, direction, query, start);
    });
    expect(status).toBe(1);
    return (await readFile(out, 'utf8')).trim().split('\n').map(line =>
      JSON.parse(line, (key, value: unknown) => key === 'durationMs' ? undefined : value) as unknown);
  }
  try {
    const all = await shard('all');
    expect(all).toMatchObject([
      { name: 'Excluded1', verdict: 'UNTESTED', metadata: null, seeded: { recovery: { kind: 'none' } } },
      { name: 'Start2', timestamp: 2, verdict: 'SAFE', seeded: { recovery: { kind: 'full' } }, empty: { recovery: { kind: 'full' } } },
      { name: 'Skip2', verdict: 'UNTESTED' },
      { name: 'Check2', verdict: 'SAFE', assumptions: [{ name: 'Excluded1' }, { name: 'Skip2' }] },
      { name: 'Last3', verdict: 'DRIFT' },
    ]);
    expect([...await shard('left', '--to', 'Start2'), ...await shard('right', '--from', 'Skip2')]).toEqual(all);
  } finally {
    await rm(dir, { recursive: true });
  }
}, 60000);

it('reports a prerequisite bundle failure once on stderr while retaining every blocked result', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'blocked-'));
  const out = join(dir, 'log.jsonl');
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const message = 'Build failed:\nUnsupported import: missing';
    const status = await cli(['--manifest', 'tests/fixtures/ordered/manifest.json', '--from', 'Check2', '--out', out],
      () => Promise.reject(new Error(message)));
    expect(status).toBe(1);
    expect(log.mock.calls).toEqual([['Baseline blocked at Start2: Build failed: Unsupported import: missing']]);
    const rows = (await readFile(out, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as unknown);
    const mode = { failure: { phase: 'baseline', message: `Start2: ${message}` } };
    expect(rows).toMatchObject(['Check2', 'Last3'].map(name => ({ name, seeded: mode, empty: mode })));
  } finally {
    log.mockRestore();
    await rm(dir, { recursive: true });
  }
}, 30000);

it('writes inclusive results with skips and propagates failed baseline SQLSTATEs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rehearsals-'));
  const out = join(dir, 'log.jsonl');
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const code = await cli(['--migrations', directory, '--from', String(first + 2), '--to', String(first + 5),
      '--out', out, '--profile', 'tests/fixtures/profile.json', '--allow-unsandboxed-network'],
    async (m, direction, query, start) => {
      if (m.timestamp === first + 3) await query({ sql: 'SELECT * FROM missing', parameters: [] });
      else await execute(m, direction, query, start);
    });
    expect(code).toBe(1);
    expect(log).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(`Baseline blocked at ${first + 3}:`));
    const lines = (await readFile(out, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as unknown);
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatchObject({ version: 1, network: 'unsandboxed', verdict: 'UNTESTED',
      assumptions: [], empty: { failure: { phase: 'skip' } } });
    expect(lines[1]).toMatchObject({ seeded: { failure: { phase: 'up', sqlstate: '42P01' } } });
    for (const result of lines.slice(2)) expect(result).toMatchObject({ verdict: 'UNTESTED',
      assumptions: [{ timestamp: first + 2, reason: 'Fixture omits index removal' }],
      empty: { failure: { phase: 'baseline', sqlstate: '42P01' } } });
  } finally {
    log.mockRestore();
    await rm(dir, { recursive: true });
  }
}, 30000);
