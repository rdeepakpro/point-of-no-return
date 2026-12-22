import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { cli } from '../../src/cli.js';
import { executeMigration } from '../../src/sandbox/execute.js';
import { counters } from '../../src/sandbox/protocol.js';
import type { runBundle } from '../../src/sandbox/runner.js';

// Only these fixed test sources run in-process. No worker or OS sandbox is launched.
vi.mock('../../src/sandbox/runner.js', () => {
  let serial = 0;
  const run: typeof runBundle = async (bundle, direction, network, _, session) => {
    expect(network).toBe('blocked');
    vi.stubGlobal('__rehearsal__', {});
    try {
      const url = `data:text/javascript;base64,${Buffer.from(bundle).toString('base64')}#${serial++}`;
      const fixture: unknown = await import(url);
      return await executeMigration(fixture, direction, session.execute, session.start);
    } finally {
      session.collect?.(JSON.parse(JSON.stringify(counters())) as unknown);
      vi.unstubAllGlobals();
    }
  };
  return { runBundle: run };
});

it('counts only selected trials, including lines before a throw, on original TypeScript lines', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'measured-'));
  const out = join(dir, 'results.jsonl'), coverage = join(dir, 'lcov.info');
  try {
    const migrations = ['Base', 'Crash', 'Between', 'Last'].map((name, timestamp) => ({ name, timestamp, file: `${name}.ts` }));
    const manifest = join(dir, 'manifest.json');
    await writeFile(manifest, JSON.stringify({ root: '.', migrations }));
    for (const { name, file } of migrations) {
      await writeFile(join(dir, file), `import type { QueryRunner } from 'typeorm';
export class ${name} {
  async up(q: QueryRunner) {
    await q.query('SELECT 1');
  }
  async down(q: QueryRunner) {
    await q.query('SELECT 2');
    if (${name === 'Crash'}) throw new Error('halfway');
    await q.query('SELECT 3');
  }
}`);
    }
    const args = ['--manifest', manifest, '--root', dir, '--from', 'Crash', '--to', 'Last', '--coverage', coverage, '--out', out];
    const status = await cli(args, undefined, new Set(['Crash', 'Last']));
    const results = (await readFile(out, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as unknown);
    expect(results).toMatchObject([{ name: 'Crash', verdict: 'BROKEN', empty: { failure: { message: 'halfway' } } },
      { name: 'Last', verdict: 'SAFE' }]);
    expect(status).toBe(1);
    const text = await readFile(coverage, 'utf8');
    expect(text.match(/^SF:.*$/gm)).toEqual(['SF:Crash.ts', 'SF:Last.ts']);
    const [crash, last] = text.split('end_of_record');
    expect(crash).toContain('DA:4,2\n');
    expect(crash).toContain('DA:7,2\nDA:8,2\nDA:9,0\n');
    expect(last).toContain('DA:9,2\n');
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect(await cli([...args.slice(0, -1), join(dir, 'other')])).toBe(2);
      expect(log).toHaveBeenCalledWith(expect.stringContaining('EEXIST'));
      expect(await readFile(coverage, 'utf8')).toBe(text);
    } finally { log.mockRestore(); }
  } finally { await rm(dir, { recursive: true }); }
}, 30000);
