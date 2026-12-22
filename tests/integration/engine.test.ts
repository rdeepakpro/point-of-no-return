import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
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

const directory = 'tests/fixtures/history';
const fixtures = [Setup, Safe, Broken, Lossy, Truncate, Required, Copy, Unsupported];
const first = 1800000000001;
const execute: Executor = async ({ timestamp }, direction, query, start) => {
  await executeMigration({ fixture: fixtures[timestamp - first] }, direction, query, start);
};

it('replays prerequisites, isolates all five verdicts in each mode and uses disposable copies', async () => {
  const results: Result[] = [];
  for await (const result of run({ migrations: await discover(directory), from: first + 1, to: first + 7,
    skip: new Map(), network: 'blocked', execute })) results.push(result);
  const [safe, broken, lossy, truncate, required, copy, unsupported] = results;
  for (const mode of ['seeded', 'empty'] as const) {
    expect(safe?.[mode]).toMatchObject({ verdict: 'SAFE', method: 'transaction' });
    expect(broken?.[mode]).toMatchObject({ verdict: 'BROKEN', down: { schema: [{ name: 'public.ledger' }] } });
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
  expect(results).toMatchObject([{ timestamp: first + 2, verdict: 'BROKEN',
    assumptions: [{ timestamp: first + 1, reason: 'unavailable module' }] }]);
  expect(results[0]?.empty.down?.schema[0]?.before).not.toContain('reversible');
}, 30000);

it('writes inclusive results with skips and propagates failed baseline SQLSTATEs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rehearsals-'));
  const out = join(dir, 'log.jsonl');
  try {
    const code = await cli(['--migrations', directory, '--from', String(first + 2), '--to', String(first + 5),
      '--out', out, '--profile', 'tests/fixtures/profile.json', '--allow-unsandboxed-network'],
    async (m, direction, query, start) => {
      if (m.timestamp === first + 3) await query({ sql: 'SELECT * FROM missing', parameters: [] });
      else await execute(m, direction, query, start);
    });
    expect(code).toBe(1);
    const lines = (await readFile(out, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as unknown);
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatchObject({ version: 1, network: 'unsandboxed', verdict: 'UNTESTED',
      assumptions: [], empty: { failure: { phase: 'skip' } } });
    expect(lines[1]).toMatchObject({ seeded: { failure: { phase: 'up', sqlstate: '42P01' } } });
    for (const result of lines.slice(2)) expect(result).toMatchObject({ verdict: 'UNTESTED',
      assumptions: [{ timestamp: first + 2, reason: 'Fixture omits index removal' }],
      empty: { failure: { phase: 'baseline', sqlstate: '42P01' } } });
  } finally {
    await rm(dir, { recursive: true });
  }
}, 30000);
