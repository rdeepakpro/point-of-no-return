import { publicText } from './events.js';
import { Halt, type Crew, type Job, keyOf } from './ports.js';
import { losses, repair } from './repair.js';
import { reserve } from './tirion.js';

const signature = '🤖 Repaired by Tirion, rehearsed and landed by the Point of No Return night crew on Omega';
export function description(job: Job) {
  const partial = repair(job) === 'partial';
  const title = partial ? 'Partially repair' : 'Repair';
  const loss = partial ? losses(job.after?.recovery?.lost ?? []) : 'none observed';
  return `${title} rollback of ${job.name}\n\nBefore: ${publicText(job.before.detail)}\nRehearsal: ${job.before.verdict} → ${job.after?.verdict}.\nUnrecoverable: ${publicText(loss)}.\nTirion wrote the repair.\n\nNight-Key: ${keyOf(job, 'mend')}\n${signature}`;
}
async function publishedHead(c: Crew, job: Job, sha: string) {
  const { clock } = c.log;
  const deadline = clock.now() + 90000;
  for (;;) {
    c.signal.throwIfAborted();
    const pull = await c.github.find(job.branch);
    if (!pull && !job.pr) return undefined;
    if (pull && (pull.state !== 'OPEN' || pull.merged || (job.pr && pull.number !== job.pr))) {
      throw new Error('Unrelated or closed pull request');
    }
    if (pull?.head === sha) return pull.number;
    const remaining = deadline - clock.now();
    if (remaining <= 0) {
      c.log.emit('landing_error', { reason: 'Waiting for GitHub head', sha }, keyOf(job, 'landing'));
      throw new Halt('head_pending', clock.now() + c.config.pollMs);
    }
    await clock.sleep(Math.min(3000, remaining));
  }
}
export async function publish(c: Crew, job: Job) {
  if (repair(job) === 'none') throw new Error('No passing rehearsal');
  const body = description(job);
  const sha = await c.effects.run(keyOf(job, 'commit'), () => c.git.commit(job), () => c.git.committed(job, keyOf(job, 'mend')));
  if (job.sha !== sha) throw new Error('Commit differs from rehearsed head');
  if (c.dry) { job.outcome = 'dry_run'; return; }
  const open = keyOf(job, 'open');
  if (!job.pr) reserve(c, 'pulls', open);
  await c.effects.run(keyOf(job, 'push'), () => c.git.push(job.branch, sha, job), async () => (await c.git.remote(job.branch)) === sha || undefined);
  const previous = job.pr;
  job.pr = await c.effects.run(open, async () => {
    const pr = await c.github.open(job.branch, body);
    await publishedHead(c, { ...job, pr }, sha);
    return pr;
  }, () => publishedHead(c, job, sha));
  if (previous) await c.effects.run(keyOf(job, 'update'), () => c.github.update(previous, body));
  job.opened = c.log.clock.now();
  job.outcome = 'open';
  c.log.once('pull', { pr: job.pr, sha }, open);
}
export function sendBack(job: Job, reason: string) {
  job.feedback = reason;
  if (job.attempt >= 3) { job.outcome = 'exhausted'; return false; }
  job.attempt++;
  delete job.change;
  delete job.after;
  delete job.sha;
  delete job.outcome;
  return true;
}
async function approved(c: Crew, job: Job, pr: number, sha: string) {
  const key = keyOf(job, 'gate');
  if (c.log.clock.now() - (job.opened ?? 0) >= c.config.timeouts.sonar) return false;
  const gate = await c.sonar(pr);
  c.log.emit('sonar', { status: gate.status, exact: gate.sha === sha, pr, reason: publicText(gate.conditions ?? '') }, key);
  if (gate.sha === sha && gate.status === 'OK') {
    c.log.once('approved', { sha, pr }, key);
    return true;
  }
  if (gate.sha === sha && gate.status === 'ERROR') {
    const reason = ['SonarQube ERROR', gate.conditions, gate.issues].filter(Boolean).join(': ');
    if (!gate.issues && gate.coverageOnly) {
      job.feedback = reason;
      job.outcome = 'gate_failed';
    } else {
      c.log.emit('return', { reason: publicText(reason) }, key);
      sendBack(job, reason);
    }
  }
  return false;
}
export async function land(c: Crew, job: Job) {
  const { sha, pr } = job;
  if (!pr || !sha || c.dry || repair(job) === 'none') throw new Error('Invalid landing');
  const pull = await c.github.find(job.branch);
  if (pull?.number !== pr || pull.state === 'CLOSED') { job.outcome = 'head_changed'; return; }
  if (pull.head !== sha) {
    if (await c.git.remote(job.branch) !== sha) job.outcome = 'head_changed';
    return;
  }
  if (pull.merged) {
    const key = keyOf(job, 'gate');
    if (!c.log.rows.some(r => r.type === 'approved' && r.key === key && r.data.sha === sha)) {
      job.outcome = 'externally_merged';
      return;
    }
  } else if (!await approved(c, job, pr, sha)) return;
  job.merged = await c.effects.run(keyOf(job, 'merge'), () => c.github.merge(pr, sha), () => Promise.resolve(pull.merged));
  c.log.once('merge', { pr, sha: job.merged }, keyOf(job, 'merge'));
  const ref = job.merged;
  const result = await c.effects.run(keyOf(job, 'rehearse_merged'), () => c.engine.one(job, ref));
  job.after = result;
  const kind = repair(job);
  job.outcome = kind === 'none' ? 'merged_failed' : 'merged';
  if (kind === 'none') job.feedback = result.detail;
  c.log.once('merged_verdict', { verdict: result.verdict, kind, reason: publicText(result.detail) }, keyOf(job, 'rehearse_merged'), 'Rehearser');
}
