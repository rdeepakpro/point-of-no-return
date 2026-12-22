import { expect, it } from 'vitest';
import coverage from 'istanbul-lib-coverage';
import instrument from 'istanbul-lib-instrument';
import { measured, meter } from '../../src/migrations/coverage.js';
import { bundleMigration } from '../../src/migrations/load.js';

it('refuses forged files, maps, counter shapes and invalid hits', () => {
  const tool = instrument.createInstrumenter();
  const path = '/migration.ts';
  tool.instrumentSync('function down(x) { if (x) return 1; else return 0; }', path);
  const template = tool.lastFileCoverage();
  const valid = { [path]: template };
  expect(measured(template, valid)).toEqual(template);
  const invalid = [null, {}, { other: template }, { ...valid, other: template },
    ...[{ path: 'other' }, { statementMap: {} }, { fnMap: {} }, { branchMap: {} }, { s: {} },
      { f: { ...template.f, extra: 1 } }, { b: { 0: 1 } }, { b: { 0: [0] } }, { b: { 0: [1, 1, 1] } },
      { b: { 0: [0, -1] } }, { f: { 0: 0.5 } }, { s: { ...template.s, 0: '1' } }, { s: { ...template.s, 0: 2 ** 53 } },
    ].map(change => ({ [path]: { ...template, ...change } }))];
  for (const value of invalid) expect(() => measured(template, value)).toThrow(/coverage/);
});

it('instruments only the entry and leaves the default bundle untouched', async () => {
  const entry = 'tests/fixtures/migrations/1700000000002-Insert.ts';
  const deps = ['tests/fixtures/helper.ts'];
  const plain = await bundleMigration(entry, deps);
  const tool = meter(coverage.createCoverageMap({}));
  const code = await bundleMigration(entry, deps, new Map(), tool.transform);
  expect(code.match(/__rehearsal__/g)).toHaveLength(1);
  expect(code).toContain('statementMap');
  expect(plain).not.toContain('__rehearsal__');
  expect(await bundleMigration(entry, deps, new Map(), undefined)).toBe(plain);
});
