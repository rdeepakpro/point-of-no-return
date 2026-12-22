import { readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { className } from '../migrations/provenance.js';
import type { Result } from '../rehearsal/engine.js';
import { identifier, type Config } from './config.js';
import { database, type Git } from './git.js';
import { type Evidence, type Item, type Rehearsal } from './ports.js';
import { type Execute } from './process.js';
import { atomic, lines } from './storage.js';

interface Registration { name: string; file?: string; timestamp: number; excluded?: string }
export function evidence(r: Result): Evidence {
  const detail = JSON.stringify([r.seeded, r.empty].map(mode => ({ verdict: mode.verdict, failure: mode.failure,
    irreversible: mode.irreversible, changed: mode.down, restoredDefaults: mode.restoredDefaults, unseeded: mode.touchedUnseeded }))).slice(0, 10000);
  return { verdict: r.verdict, detail, released: Boolean(r.metadata?.release) };
}
export class Engine implements Rehearsal {
  private readonly target: string;
  constructor(private readonly git: Git, private readonly exec: Execute, private readonly config: Config) {
    this.target = resolve('targets', config.target);
  }
  private manifest(base: string) { return join(this.git.dir, base + '.json'); }
  private async run(base: string, ref: string, from: string, to: string) {
    const root = await this.git.checkout(ref);
    const out = join(this.git.dir, randomUUID() + '.jsonl');
    const args = ['dist/cli.js', '--manifest', this.manifest(base), '--root', root, '--profile', join(this.target, 'profile.json'),
      '--from', from, '--to', to, '--out', out];
    const result = await this.exec({ command: process.execPath, args, timeoutMs: from === to ? this.config.timeouts.command : this.config.timeouts.scan });
    if (result.timedOut || result.cancelled || ![0, 1].includes(result.exitCode)) throw new Error('Rehearsal unavailable');
    const rows = lines<Result>(out);
    rmSync(out);
    if (rows[0]?.name !== from || rows.at(-1)?.name !== to) throw new Error('Incomplete history');
    return rows;
  }
  async one(item: Item, ref: string) {
    const name = item.name.replace(/_rev_[0-9a-f]{12}$/, '');
    const [row] = await this.run(item.base, ref, name, name);
    if (!row || row.network !== 'blocked') throw new Error('No isolated evidence');
    return evidence(row);
  }
  private async history(base: string) {
    const root = await this.git.checkout(base);
    const { migrations } = JSON.parse(readFileSync(join(this.target, 'manifest.json'), 'utf8')) as { migrations: Registration[] };
    const known = new Set(migrations.map(m => m.file));
    const paths = await this.git.git('ls-tree', '-r', '--name-only', base, '--', database + '/migration');
    for (const file of paths.split('\n')) {
      if (known.has(file) || !/\/migration\/(postgres|common)\/[^/]+\.ts$/.test(file)) continue;
      const name = await className(join(root, file));
      if (name && /\d{13}$/.test(name)) migrations.push({ file, name: identifier(name), timestamp: Number(name.slice(-13)) });
    }
    migrations.sort((a, b) => a.timestamp - b.timestamp);
    atomic(this.manifest(base), { root: '.', migrations });
    return migrations;
  }
  async scan(base: string, previous: string) {
    if (base === previous) return [];
    const history = await this.history(base);
    const changed = new Set((previous ? await this.git.git('diff', '--name-only', previous, base, '--', database + '/migration') : '').split('\n'));
    const selected = history.filter(m => !previous || changed.has(m.file ?? 'excluded'));
    const from = selected.at(0), to = selected.at(-1);
    if (!from || !to) return [];
    const results = new Map((await this.run(base, base, from.name, to.name)).map(r => [r.name, r]));
    return selected.map(m => {
      const r = results.get(m.name);
      if (!r || r.network !== 'blocked') throw new Error('Missing rehearsal');
      const name = identifier(previous ? m.name + '_rev_' + base.slice(0, 12) : m.name);
      return { name, file: m.file ?? '', timestamp: m.timestamp, base, before: evidence(r) };
    });
  }
}
