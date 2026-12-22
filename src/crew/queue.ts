import { publicText } from './events.js';
import { land } from './landing.js';
import { order, patrol } from './patrol.js';
import { type Crew, Halt, type Job, keyOf } from './ports.js';
import { atomic, digest, read } from './storage.js';
import { losses, repair } from './repair.js';
import { workflow } from './workflow.js';

interface State {
  base: string; queue: Job[]; pending: Job[]; count: number; nextPatrol: number; nextPoll: number;
  retry: number; crashes: Record<string, number>; dry: boolean; pinned: string;
}
export interface Options { run: string; limit: number; until: number; pinned: string }
function record(c: Crew, job: Job) {
  const kind = repair(job);
  const proof = job.after?.recovery ?? job.before.recovery;
  const loss = proof?.kind === 'full' ? '' : losses(proof?.lost ?? []) || job.loss;
  c.log.once('outcome', { status: job.outcome ?? 'unknown', kind, reason: publicText(job.feedback || job.before.detail),
    diagnosis: publicText(job.reason), loss: publicText(loss), pr: job.pr ?? 0 }, keyOf(job, 'outcome_' + job.outcome));
}
function unexpected(c: Crew, s: State, job: Job, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  const fingerprint = digest(job.name + ':' + message);
  const n = (s.crashes[fingerprint] ?? 0) + 1;
  s.crashes[fingerprint] = n;
  c.log.emit('crash', { fingerprint, count: n }, keyOf(job, 'crash'));
  if (n >= 2) job.outcome = 'quarantined';
}
async function work(c: Crew, s: State) {
  let job = s.queue.shift();
  if (!job) return;
  const reconnect = keyOf(job, 'reconnect');
  try { job = await workflow(c, job); }
  catch (error) {
    c.signal.throwIfAborted();
    if (!(error instanceof Halt)) unexpected(c, s, job, error);
    else if (error.retryAt) s.retry = error.retryAt;
    else if (error.kind === 'connection_lost' && !c.log.rows.some(r => r.key === reconnect)) {
      c.log.emit('reconnect', {}, reconnect);
      s.retry = c.log.clock.now() + c.config.timeouts.backoff;
    }
    else job.outcome = error.kind;
  }
  if (!job.outcome) { s.queue.push(job); return; }
  c.log.once('counted', {}, `${job.name}:0:count`);
  s.count = c.log.rows.filter(r => r.type === 'counted').length;
  if (job.outcome === 'open') {
    s.pending.push(job);
    s.nextPoll = 0;
  }
  record(c, job);
}
async function poll(c: Crew, s: State) {
  const pending = s.pending.splice(0);
  for (const job of pending) {
    try { await land(c, job); }
    catch (error) {
      c.signal.throwIfAborted();
      c.log.emit('landing_error', {}, keyOf(job, 'landing'));
      if (job.merged) unexpected(c, s, job, error);
    }
    const elapsed = c.log.clock.now() - (job.opened ?? 0);
    if (job.outcome === 'open' && elapsed >= c.config.timeouts.sonar && !job.merged) job.outcome = 'gate_timeout';
    if (!job.outcome) s.queue.unshift(job);
    else if (job.outcome === 'open') s.pending.push(job);
    else record(c, job);
  }
  s.nextPoll = c.log.clock.now() + c.config.pollMs;
}
async function scan(c: Crew, s: State, opts: Options) {
  try {
    const result = await patrol(c, s.base, opts.pinned, opts.run);
    s.base = result.base;
    s.queue.push(...result.queue);
    s.queue.sort(order);
  } catch (error) {
    c.signal.throwIfAborted();
    if (!s.base) throw error;
    c.log.emit('patrol_error');
  }
  s.nextPatrol = c.log.clock.now() + c.config.patrolMs;
}
function next(c: Crew, s: State, opts: Options) {
  const now = c.log.clock.now();
  if (s.pending.length && s.nextPoll <= now) return poll(c, s);
  const returned = s.queue.findIndex(j => j.pr !== undefined);
  const allowed = s.count < opts.limit;
  if (!allowed && returned < 0 && !s.pending.length) return;
  if (s.queue.length && s.retry <= now && (allowed || returned >= 0)) {
    if (!allowed) s.queue.unshift(...s.queue.splice(returned, 1));
    return work(c, s);
  }
  if (allowed && s.nextPatrol <= now) return scan(c, s, opts);
  return sleepUntilWork(c, s, opts, allowed, now);
}
function sleepUntilWork(c: Crew, s: State, opts: Options, allowed: boolean, now: number) {
  const wake = [opts.until];
  if (allowed) wake.push(s.nextPatrol);
  if (s.pending.length) wake.push(s.nextPoll);
  if (s.retry > now) wake.push(s.retry);
  return c.log.clock.sleep(Math.max(1, Math.min(...wake) - now));
}
export async function queue(c: Crew, opts: Options) {
  const file = c.log.dir + '/queue.json';
  const s = read<State>(file, { base: '', queue: [], pending: [], count: 0, nextPatrol: 0, nextPoll: 0,
    retry: 0, crashes: {}, dry: c.dry, pinned: opts.pinned });
  if (s.dry !== c.dry || s.pinned !== opts.pinned) throw new Error('Do not change base or dry run on resume');
  // A stop can land between the durable limit event and the queue checkpoint.
  const limit = c.log.rows.findLast(r => r.type === 'usage_limit');
  s.retry = Math.max(s.retry, Number(limit?.data.retry ?? 0));
  atomic(file, s);
  while (c.log.clock.now() < opts.until) {
    c.signal.throwIfAborted();
    const action = next(c, s, opts);
    if (!action) return;
    await action;
    atomic(file, s);
  }
}
