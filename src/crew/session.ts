import { agent } from './agents.js';
import { type Clock, Events } from './events.js';
import { lock } from './lock.js';
import type { Crew } from './ports.js';
import { recoverChild } from './process.js';
import { type Options, queue } from './queue.js';
import { clerkFacts, facts, report } from './report.js';
import { digest } from './storage.js';

export async function session(root: string, clock: Clock, run: (log: Events) => Promise<void>, identity?: (pid: number) => string) {
  const release = lock(root, identity);
  try {
    const log = new Events(root, clock);
    const recovered = recoverChild(log.dir + '/child.json');
    log.emit(log.rows.length ? 'resume' : 'start', { recovered });
    const beat = setInterval(() => log.emit('heartbeat'), 60000);
    try { await run(log); }
    finally { clearInterval(beat); log.emit('stop'); }
  } finally { release(); }
}
export async function night(c: Crew, opts: Options) {
  let prose = '';
  try {
    const reserve = Math.min(c.config.timeouts.model + 5000, Math.max(0, (opts.until - c.log.clock.now()) / 10));
    await queue(c, { ...opts, until: opts.until - reserve });
    const data = facts(c.log.rows, c.config);
    const lastLimit = c.log.rows.findLast(r => r.type === 'usage_limit');
    if (Number(lastLimit?.data.retry ?? 0) > c.log.clock.now() || c.log.clock.now() >= opts.until) return;
    const totals = clerkFacts(data);
    try { prose = await agent(c, 'Clerk', `report:0:${digest(JSON.stringify(totals))}`, totals); }
    catch (error) { c.log.emit('clerk_unavailable', { interrupted: c.signal.aborted, error: error instanceof Error }); }
  } finally { report(c.log.root, facts(c.log.rows, c.config), prose); }
}
