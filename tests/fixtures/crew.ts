import { readFileSync, existsSync } from 'node:fs';
import { config } from '../../src/crew/config.js';
import { Effects } from '../../src/crew/effects.js';
import { type Clock, type Events } from '../../src/crew/events.js';
import type { Crew, Evidence, Job, Pull } from '../../src/crew/ports.js';
import { append } from '../../src/crew/storage.js';

const epoch = Date.UTC(2026, 11, 22);
export function clock(): Clock {
  let now = epoch;
  return { now: () => now, sleep(ms) { now += ms; return Promise.resolve(); } };
}
const before = 'class M { up(){} down(){ throw Error() } }';
const after = 'class M { up(){} down(){ restore() } }';
export const item = { name: 'Example1', file: 'migration.ts', timestamp: 1, base: 'pin',
  before: { verdict: 'BROKEN', detail: 'down failed', released: true } as Evidence };
export const options = { run: 'fake', pinned: 'pin', limit: 1, until: epoch + 600000 };
export function calls(root: string) {
  const path = root + '/calls';
  return existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n') : [];
}
export function fake(log: Events, crash = ''): Crew {
  const history = () => calls(log.root);
  function effect(name: string) {
    append(log.root + '/calls', name);
    if (name === crash) process.kill(process.pid, 'SIGKILL');
  }
  const sha = () => 'head' + history().filter(n => n === 'commit').length;
  function find(): Pull | undefined {
    if (!history().includes('open')) return;
    if (history().includes('merge')) return { number: 42, head: sha(), state: 'MERGED', merged: 'landed' };
    return { number: 42, head: sha(), state: 'OPEN' };
  }
  const safe: Evidence = { verdict: 'SAFE', released: true, detail: 'restored' };
  const c = config();
  c.pollMs = 100;
  c.timeouts.sonar = 300;
  return { log, effects: new Effects(log), config: c, signal: new AbortController().signal, dry: false,
    engine: {
      scan() { effect('scan'); return Promise.resolve([item]); },
      one(_, ref) { effect(({ landed: 'rehearse_merged', preview: 'preview_result' } as Record<string, string>)[ref] ?? 'rehearse_after'); return Promise.resolve(safe); } },
    git: {
      source: () => Promise.resolve(before), prepare: () => Promise.resolve(log.dir),
      changes: () => Promise.resolve({ files: [item.file], before, after }),
      candidate(job: Job) {
        if (!job.after) { effect('preview'); return Promise.resolve('preview'); }
        effect('candidate'); return Promise.resolve('head' + (job.pr ? 2 : 1)); },
      committed: job => Promise.resolve(history().includes('commit') && job.sha === sha() ? sha() : undefined),
      commit() { effect('commit'); return Promise.resolve(sha()); },
      remote: () => Promise.resolve(history().includes('push') ? 'head' + history().filter(v => v === 'push').length : ''),
      push() { effect('push'); return Promise.resolve(true); }, upstream: () => Promise.resolve('pin') },
    github: { update() { effect('update'); return Promise.resolve(); }, find: () => Promise.resolve(find()), open() { effect('open'); return Promise.resolve(42); },
      merge() { effect('merge'); return Promise.resolve('landed'); } },
    sonar() { effect('sonar'); return Promise.resolve({ status: 'OK', sha: sha(), issues: '' }); },
    exec(cmd) {
      const text = cmd.stdin ?? '';
      let stdout: string;
      if (cmd.args?.includes('build')) {
        effect('mend');
        stdout = JSON.stringify({ exit_classification: 'success' });
      } else {
        const result = response(text);
        effect(result.role);
        stdout = JSON.stringify({ text: result.answer, toolCalls: [] });
      }
      return Promise.resolve({ exitCode: 0, stdout, stderr: 'tirion: completed in 1s input=100 output=22', timedOut: false });
    } };
}
function response(text: string) {
  if (text.includes('Diagnose')) return { role: 'diagnose', answer: JSON.stringify({ decision: 'repairable', reason: 'missing default', loss: 'none' }) };
  if (text.includes('Review')) return { role: 'inspect', answer: JSON.stringify({ approve: true, reason: 'honest' }) };
  return { role: 'clerk', answer: 'Rehearsal completed.' };
}
