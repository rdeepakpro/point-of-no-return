import { publicText } from './events.js';
import { type Crew, type Job, keyOf } from './ports.js';
import { reserve } from './tirion.js';

const signature = '🤖 Repaired by Tirion, rehearsed and landed by the Point of No Return night crew on Omega';
export function description(job: Job, after = job.after?.verdict) {
  return `Repair rollback for ${job.name}\n\nBroken: ${publicText(job.reason)}\nRehearsal: ${job.before.verdict} → ${after}.\nUnrecoverable: ${publicText(job.loss) || 'none identified'}.\nTirion wrote the repair.\n\nNight-Key: ${keyOf(job, 'mend')}\n${signature}`;
}
export async function publish(c: Crew, job: Job) {
  if (job.after?.verdict !== 'SAFE') throw new Error('No passing rehearsal');
  const body = description(job);
  const sha = await c.effects.run(keyOf(job, 'commit'), () => c.git.commit(job), () => c.git.committed(job, keyOf(job, 'mend')));
  if (job.sha !== sha) throw new Error('Commit differs from rehearsed head');
  if (c.dry) { job.outcome = 'dry_run'; return; }
  const open = keyOf(job, 'open');
  if (!job.pr) reserve(c, 'pulls', open);
  await c.effects.run(keyOf(job, 'push'), () => c.git.push(job.branch, sha, job), async () => (await c.git.remote(job.branch)) === sha || undefined);
  job.pr = await c.effects.run(open, () => c.github.open(job.branch, body), async () => {
    const pull = await c.github.find(job.branch);
    if (pull && (pull.head !== sha || pull.state !== 'OPEN')) throw new Error('Unrelated or closed pull request');
    return pull?.number;
  });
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
  c.log.emit('sonar', { status: gate.status, exact: gate.sha === sha, pr }, key);
  if (gate.sha === sha && gate.status === 'OK') {
    c.log.once('approved', { sha, pr }, key);
    return true;
  }
  if (gate.sha === sha && gate.status === 'ERROR') {
    c.log.emit('return', { reason: 'SonarQube ERROR' }, key);
    sendBack(job, 'SonarQube ERROR: ' + gate.issues);
  }
  return false;
}
export async function land(c: Crew, job: Job) {
  const { sha, pr } = job;
  if (!pr || !sha || c.dry || job.after?.verdict !== 'SAFE') throw new Error('Invalid landing');
  const pull = await c.github.find(job.branch);
  if (pull?.number !== pr || pull.head !== sha || pull.state === 'CLOSED') { job.outcome = 'head_changed'; return; }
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
  job.outcome = result.verdict === 'SAFE' ? 'merged' : 'merged_failed';
  c.log.once('merged_verdict', { verdict: result.verdict }, keyOf(job, 'rehearse_merged'), 'Rehearser');
}
