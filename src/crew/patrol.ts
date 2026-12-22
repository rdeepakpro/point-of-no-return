import { digest } from './storage.js';
import type { Crew, Item, Job } from './ports.js';

function rank({ before }: Item) {
  if (before.verdict === 'BROKEN') return before.released ? 0 : 1;
  if (before.verdict === 'LOSSY') return 2;
  return 3;
}
export function order(a: Item, b: Item) { return rank(a) - rank(b) || b.timestamp - a.timestamp; }
export async function patrol(c: Crew, previous: string, pinned: string, run: string) {
  const base = previous ? await c.git.upstream() : pinned;
  const items = base === previous ? [] : await c.effects.run(`history:0:scan_${base}`, () => c.engine.scan(base, previous));
  const queue: Job[] = [];
  for (const item of items) {
    const { verdict, detail } = item.before;
    const repair = ['BROKEN', 'LOSSY', 'DRIFT'].includes(verdict);
    c.log.once('verdict', { verdict, released: item.before.released, detail: repair ? '' : summary(detail) }, `${item.name}:0:scan`, 'Rehearser');
    if (repair) queue.push({ ...item, branch: `night/${run}/${digest(item.name).slice(0, 16)}`, attempt: 1, reason: '', loss: '', feedback: '' });
  }
  c.log.emit(previous ? 'patrol' : 'scan', { found: items.length, failures: queue.length });
  return { base, queue: queue.sort(order) };
}
function summary(detail: string) {
  if (detail.includes('TRUNCATE')) return 'Truncation destroyed the rows';
  const phase = /"phase":"(baseline|seed|snapshot|up|down|isolation|skip)"/.exec(detail)?.[1];
  return phase ? 'Incomplete at ' + phase : '';
}
