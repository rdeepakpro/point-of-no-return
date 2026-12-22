import { AgentWorkflowRunner, createOmega, defineTool, defineWorkflow, outputStep, toolStep, workflowEdge,
  type AgentWorkflowCheckpoint, type OmegaWorkflowStep } from '@future-agi/omega-core';
import { diagnose, inspect } from './agents.js';
import { check } from './diff.js';
import { publicText } from './events.js';
import { findings } from './findings.js';
import { repair } from './repair.js';
import { description, publish, sendBack } from './landing.js';
import { type Crew, type Job, keyOf } from './ports.js';
import { atomic, digest, read } from './storage.js';
import { mend } from './tirion.js';

interface Snapshot { job: Job; checkpoint: AgentWorkflowCheckpoint }
type Action = (job: Job) => string | Promise<string>;
async function rehearseAfter(c: Crew, job: Job) {
  // The proof determines the commit message. Rehearse the labelled SHA too, not just its tree.
  const preview = await c.effects.run(keyOf(job, 'preview'), () => c.git.candidate(job));
  job.after = await c.effects.run(keyOf(job, 'preview_result'), () => c.engine.one(job, preview));
  const message = description(job);
  if (repair(job) !== 'none') {
    const head = await c.effects.run(keyOf(job, 'candidate'), () => c.git.candidate(job));
    job.sha = head;
    job.after = await c.engine.one(job, head);
  }
  const kind = repair(job);
  c.log.emit('after', { verdict: job.after.verdict, kind, reason: publicText(job.after.detail) }, keyOf(job, 'after'), 'Rehearser');
  if (kind === 'none') return job.after.detail || job.after.verdict;
  if (description(job) !== message) return 'Recovery changed when rehearsing the labelled commit';
  job.feedback = '';
  return '';
}
function graph(c: Crew, initial: Job) {
  const steps: OmegaWorkflowStep[] = [], edges: ReturnType<typeof workflowEdge>[] = [];
  const state = { job: structuredClone(initial), error: undefined as unknown };
  function node(id: string, member: string, targets: string[], act: Action) {
    const execute = async () => {
      const key = keyOf(state.job, 'step_' + id);
      try {
        c.signal.throwIfAborted();
        const outcome = await c.effects.run(key, async () => {
          c.log.emit('step', { node: id }, key, member);
          const job = structuredClone(state.job);
          const route = await act(job);
          if (!targets.includes(route)) throw new Error('Invalid edge');
          return { job, route };
        });
        state.job = outcome.job;
        c.log.once('finished', { node: id, next: outcome.route }, key, member);
        return { route: outcome.route };
      } catch (error) { state.error = error; throw error; }
    };
    steps.push(toolStep(id, defineTool({ name: id, description: member + ': ' + id, inputSchema: { type: 'object' }, execute })));
    for (const target of targets) edges.push(workflowEdge(id, target, { kind: 'branch', condition: { path: 'output.content.route', equals: target } }));
  }
  node('rehearse_before', 'Rehearser', ['diagnose', 'record_only'], job => {
    // Consume the immutable before result from the bulk replay, not a second replay.
    c.log.once('before', { verdict: job.before.verdict }, keyOf(job, 'before'), 'Rehearser');
    return ['BROKEN', 'LOSSY', 'DRIFT'].includes(job.before.verdict) ? 'diagnose' : 'record_only';
  });
  node('diagnose', 'Surveyor', ['mend', 'record_only'], async job => {
    const alreadyPartial = job.before.verdict === 'LOSSY' && job.before.recovery?.kind === 'partial';
    if (await diagnose(c, job) && !alreadyPartial) return 'mend';
    job.outcome = 'not_repairable';
    return 'record_only';
  });
  // Unroll the bounded returns so each pass has a distinct durable Omega node identity.
  for (let attempt = 1; attempt <= 3; attempt++) {
    const suffix = attempt === 1 ? '' : `_${attempt}`;
    const back = attempt === 3 ? 'record_only' : `mend_${attempt + 1}`;
    function decision(job: Job, reason: string, next: string) {
      if (!reason) return next;
      c.log.emit('return', { reason: publicText(reason) }, keyOf(job, 'return'));
      sendBack(job, reason);
      return back;
    }
    node('mend' + suffix, 'Mender', ['check_diff' + suffix], async job => {
      job.change = await c.effects.run(keyOf(job, 'mend'), () => mend(c, job));
      return 'check_diff' + suffix;
    });
    node('check_diff' + suffix, 'Inspector', ['rehearse_after' + suffix, back], job => {
      if (!job.change) throw new Error('Missing change');
      const invalid = check(job.file, job.change);
      const added = invalid ? [] : findings(job.change);
      c.log.emit('lint', { count: added.length }, keyOf(job, 'lint'), 'Inspector');
      return decision(job, invalid || added.join('\n'), 'rehearse_after' + suffix);
    });
    node('rehearse_after' + suffix, 'Rehearser', ['inspect' + suffix, back], async job => {
      return decision(job, await rehearseAfter(c, job), 'inspect' + suffix);
    });
    node('inspect' + suffix, 'Inspector', ['publish', back], async job => decision(job, await inspect(c, job), 'publish'));
  }
  node('publish', 'Crew', ['done'], async job => { await publish(c, job); return 'done'; });
  node('record_only', 'Crew', ['done'], job => { job.outcome ??= job.before.verdict; return 'done'; });
  steps.push(outputStep('done'));
  const entry = initial.attempt === 1 ? 'rehearse_before' : `mend_${initial.attempt}`;
  const spec = defineWorkflow({ name: 'night', steps, edges, entryNodeIds: [entry] });
  return { state, spec };
}
export async function workflow(c: Crew, initial: Job) {
  const path = `${c.log.dir}/${digest(keyOf(initial, 'workflow'))}.json`;
  const saved = read<Snapshot | null>(path, null);
  const { state, spec } = graph(c, initial);
  if (saved) {
    state.job = saved.job;
    c.log.emit('workflow_resume', { skipped: saved.checkpoint.completedNodeIds.join(','), next: saved.checkpoint.nextNodeIds.join(',') }, keyOf(initial, 'workflow'));
    if (!saved.checkpoint.nextNodeIds.length) return state.job;
  }
  const runner = new AgentWorkflowRunner({ runtime: createOmega({ tools: spec.tools }).runtime, journal: false,
    onEvent(event) {
      if (event.kind === 'workflow.checkpointed' && event.checkpoint && !state.error && event.checkpoint.phase !== 'failed') {
        atomic(path, { job: state.job, checkpoint: event.checkpoint });
      }
    } });
  const input = { input: { migration: initial.name } };
  const result = saved ? await runner.resume(spec.workflow, input, { checkpoint: saved.checkpoint }) : await runner.run(spec.workflow, input);
  if (state.error instanceof Error) throw state.error;
  if (result.status !== 'succeeded' || !state.job.outcome) throw new Error('Workflow failed: ' + result.status);
  return state.job;
}
