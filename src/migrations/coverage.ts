import { mkdtemp, open, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import coverage, { type CoverageMap, type FileCoverageData } from 'istanbul-lib-coverage';
import instrument from 'istanbul-lib-instrument';
import report from 'istanbul-lib-report';
import reports from 'istanbul-reports';
import { record } from '../sandbox/protocol.js';

function hit(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('Invalid coverage count');
  return value;
}

// Reconstruct from trusted maps and counter dimensions, then compare the entire wire object.
export function measured(expected: FileCoverageData, value: unknown) {
  const data = record(value) && value[expected.path];
  if (!record(data) || !record(data.s) || !record(data.f) || !record(data.b)) throw new Error('Invalid coverage file');
  const result = structuredClone(expected);
  for (const id of Object.keys(result.s)) result.s[id] = hit(data.s[id]);
  for (const id of Object.keys(result.f)) result.f[id] = hit(data.f[id]);
  for (const [id, arms] of Object.entries(result.b)) {
    const counts = data.b[id];
    if (!Array.isArray(counts)) throw new Error('Invalid coverage branch');
    result.b[id] = arms.map((_, index) => hit(counts[index]));
  }
  if (!isDeepStrictEqual(value, { [expected.path]: result })) throw new Error('Unexpected coverage maps or counters');
  return result;
}

export function meter(map: CoverageMap) {
  const tool = instrument.createInstrumenter({ esModules: true, coverageVariable: '__rehearsal__', coverageGlobalScope: 'globalThis',
    coverageGlobalScopeFunc: false, parserPlugins: ['typescript', 'decorators-legacy', 'classProperties'] });
  let expected: FileCoverageData;
  return {
    transform(this: void, source: string, path: string) {
      const code = tool.instrumentSync(source, path);
      // Undefined locations (e.g. an implicit else) are omitted on the JSON wire.
      expected = JSON.parse(JSON.stringify(tool.lastFileCoverage())) as FileCoverageData;
      return code;
    },
    collect(this: void, value: unknown) { map.addFileCoverage(measured(expected, value)); },
  };
}

export async function withCoverage(path: string, projectRoot: string, run: (map: CoverageMap) => Promise<number>) {
  const map = coverage.createCoverageMap({});
  const dir = await mkdtemp(join(tmpdir(), 'lcov-'));
  try {
    const file = await open(path, 'wx');
    try {
      const status = await run(map);
      reports.create('lcovonly', { projectRoot }).execute(report.createContext({ dir, coverageMap: map }));
      const text = await readFile(join(dir, 'lcov.info'), 'utf8');
      await file.writeFile(text.replace(/^SF:.*$/gm, line => line.replaceAll('\\', '/')));
      return status;
    } finally {
      await file.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
