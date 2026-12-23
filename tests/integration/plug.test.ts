import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { type Entry, verify } from '../../src/crew/events.js';
import { lines } from '../../src/crew/storage.js';
import { calls } from '../fixtures/crew.js';

const bundle = await build({ entryPoints: ['tests/fixtures/plug.ts'], bundle: true, write: false, platform: 'node', format: 'esm', packages: 'external' });
function child(root: string, crash: string) {
  return new Promise<string | null>((resolve, reject) => {
    const p = spawn(process.execPath, ['--input-type=module', '-', root, crash], { env: { PATH: process.env.PATH }, timeout: 120000 });
    let errors = '';
    p.stderr.setEncoding('utf8').on('data', (chunk: string) => { errors += chunk; });
    p.once('error', reject);
    p.once('close', (code, signal) => {
      if (code) reject(new Error(errors));
      else resolve(signal);
    });
    p.stdin.end(bundle.outputFiles[0]?.text);
  });
}
const steps = ['rehearse_before', 'diagnose', 'mend', 'check_diff', 'rehearse_after', 'inspect', 'publish'];
const effects = ['scan', 'mend', 'preview', 'preview_result', 'candidate', 'rehearse_after', 'commit', 'push', 'open', 'sonar', 'merge', 'rehearse_merged'];
const cuts = [...steps, 'finished:inspect', 'finished:publish', ...effects.map(name => 'effect:' + name)];
async function unplug(cut: string) {
  const root = mkdtempSync(join(tmpdir(), 'plug-'));
  try {
    expect(await child(root, cut), cut).toBe('SIGKILL');
    const finished = lines<Entry>(root + '/events.jsonl').filter(r => r.type === 'finished');
    expect(await child(root, ''), cut).toBeNull();
    const rows = lines<Entry>(root + '/events.jsonl');
    verify(rows);
    expect(rows.some(r => r.type === 'resume'), cut).toBe(true);
    expect(rows.some(r => r.data.status === 'merged'), cut).toBe(true);
    for (const row of finished) expect(rows.filter(r => r.type === 'step' && r.key === row.key), cut).toHaveLength(1);
    const history = calls(root);
    for (const name of [...effects, 'inspect', 'diagnose']) {
      const inFlight = cut === 'effect:' + name && ['scan', 'mend', 'preview', 'preview_result', 'candidate', 'rehearse_after', 'sonar', 'rehearse_merged'].includes(name);
      expect(history.filter(v => v === name), `${cut}: ${name}`).toHaveLength(inFlight ? 2 : 1);
    }
  } finally { rmSync(root, { recursive: true }); }
}
it('pulls the plug across every Omega step and at unacknowledged external effects', async () => {
  const pending = [...cuts];
  async function worker() {
    for (let cut = pending.shift(); cut; cut = pending.shift()) await unplug(cut);
  }
  await Promise.all(Array.from({ length: 4 }, worker));
}, 600000);
