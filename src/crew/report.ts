import type { Config } from './config.js';
import { type Entry, publicText, verify } from './events.js';
import { losses } from './repair.js';
import { atomic } from './storage.js';
import { renameSync, writeFileSync } from 'node:fs';

function last(rows: Entry[], type: string) {
  return new Map(rows.filter(r => r.type === type).map(r => [r.migration, r.data]));
}
function readable(value: unknown, fallback: string) {
  const text = typeof value === 'string' && value ? value : fallback;
  // Older runs can contain a truncated JSON array instead of a sentence.
  if (!text.startsWith('[{') && !text.startsWith('{"')) return text;
  const row = /"name":"([^"\\]+)","beforeCount":(\d+),"afterCount":(\d+)/.exec(text);
  if (!row?.[1]) return 'Rehearsal did not establish recovery';
  const rows = Number(row[2]) - Number(row[3]);
  return rows > 0 ? losses([{ table: row[1], rows }]) : `down changed data in ${row[1]}`;
}
function limitWait(rows: Entry[]) {
  let until = 0, previous = 0, elapsed = 0;
  for (const row of rows) {
    const now = Date.parse(row.at);
    if (row.type !== 'resume') elapsed += Math.max(0, Math.min(now, until) - previous);
    if (row.type === 'usage_limit') until = Number(row.data.retry ?? now);
    previous = now;
  }
  return elapsed;
}
function duration(ms: number) {
  const minutes = Math.floor(ms / 60000);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
export function facts(rows: Entry[], config: Config) {
  const started = last(rows, 'step');
  const outcomes = last(rows, 'outcome'), pulls = last(rows, 'pull'), merged = last(rows, 'merge');
  const items = Array.from(last(rows, 'verdict'), ([name, before]) => {
    const result = outcomes.get(name), pr = Number(pulls.get(name)?.pr ?? 0);
    const queued = ['BROKEN', 'LOSSY', 'DRIFT'].includes(String(before.verdict));
    const pending = started.has(name) ? 'unfinished' : 'not_reached';
    const status = String(result?.status ?? (queued ? pending : before.verdict));
    const links = pr ? `PR ${pr}: https://github.com/${config.fork}/pull/${pr} · ${config.sonar.host}/dashboard?id=${config.sonar.project}&pullRequest=${pr}` : '';
    return { name, before: String(before.verdict), status, open: !!pr && !merged.has(name), links,
      kind: String(result?.kind ?? 'none'), diagnosis: String(result?.diagnosis ?? ''),
      reason: readable(result?.reason || before.detail, ''), loss: String(result?.loss ?? '') };
  });
  const calls = rows.filter(r => r.type === 'model');
  const sum = (key: string) => calls.reduce((n, r) => n + Number(r.data[key] ?? 0), 0);
  const durationMs = Date.parse(rows.at(-1)?.at ?? '') - Date.parse(rows[0]?.at ?? '') || 0;
  const failures = items.filter(i => i.before !== 'SAFE');
  return { items: failures, total: items.length, safe: items.length - failures.length, limitWaitMs: limitWait(rows),
    full: items.filter(i => i.status === 'merged' && i.kind === 'full').length,
    partial: items.filter(i => i.status === 'merged' && i.kind === 'partial').length,
    merged: merged.size, open: items.filter(i => i.open).length, durationMs, ...verify(rows),
    calls: calls.length, modelMs: sum('durationMs'), input: sum('input'), output: sum('output'),
    limits: rows.filter(r => r.type === 'usage_limit').length, returns: rows.filter(r => r.type === 'return').length };
}
type Facts = ReturnType<typeof facts>;
type Item = Facts['items'][number];
const labels: Record<string, string> = {
  BROKEN: 'Rollback crashed', LOSSY: 'Rollback lost data', DRIFT: 'Rollback changed the schema',
  POINT_OF_NO_RETURN: 'Cannot be undone', UNTESTED: 'Not tested', merged: 'repaired and merged',
  dry_run: 'repair accepted but not published', open: 'pull request open', exhausted: 'repair attempts exhausted',
  unfinished: 'work interrupted', not_reached: 'not reached', not_repairable: 'no repair available',
  merged_failed: 'merged but failed verification', quarantined: 'stopped after repeated crashes',
  gate_failed: 'SonarQube gate failed',
  gate_timeout: 'timed out waiting for SonarQube', head_changed: 'pull request changed or closed',
};
function needsHuman(i: Item) {
  return !['merged', 'dry_run', 'open', 'not_reached', 'POINT_OF_NO_RETURN', 'not_repairable', 'UNTESTED'].includes(i.status);
}
function describe(i: Item) {
  const before = i.before === 'BROKEN' && i.reason.startsWith('down did not restore')
    ? 'Rollback left a broken schema' : labels[i.before] ?? i.before;
  const action = i.status === i.before ? '' : '; ' + (labels[i.status] ?? i.status.replaceAll('_', ' '));
  const kind = i.kind === 'partial' && !needsHuman(i) ? ' (partial)' : '';
  const detail = needsHuman(i) || i.status === i.before || i.status === 'not_repairable';
  const evidence = new Set([i.loss, detail ? i.reason : '', detail ? i.diagnosis : '']);
  return `- ${i.name}: ${before}${action}${kind}` + [...evidence].filter(Boolean).map(s => `, ${s}`).join('') + ` ${i.links}`.trimEnd();
}
export function clerkFacts({ total, merged, full, partial, open, limits, safe, items, returns, limitWaitMs }: Facts) {
  const first = items.find(needsHuman);
  const ready = items.filter(i => i.status === 'dry_run').length;
  const minutes = Math.floor(limitWaitMs / 60000);
  return { total, merged, full, partial, open, limits, safe, readyNotPublished: ready,
    repairsAccepted: items.filter(i => ['merged', 'dry_run', 'open', 'gate_timeout'].includes(i.status)).length,
    repairsReturned: returns, lostData: items.map(i => i.loss).filter(loss => loss && loss !== 'none'),
    limitWaitHours: Math.floor(minutes / 60), limitWaitMinutes: minutes % 60,
    firstDecision: first ? `Decide whether to retry or repair manually: ${describe(first).slice(2)}` :
      (ready ? 'Decide whether to publish the ready repairs after reviewing remaining losses.' : 'No decision recorded.') };
}
export function report(root: string, data: Facts, prose = '') {
  const allowed = new Set(Object.values(clerkFacts(data)).filter(value => typeof value === 'number').map(String));
  const valid = prose.trim() && (prose.match(/\d+(?:\.\d+)?/g) ?? []).every(n => allowed.has(n));
  const summary = valid ? publicText(prose) : 'Plain template: Clerk prose unavailable or discarded. See recorded results below.';
  const lines = ['# Night shift', summary, `Rehearsed: ${data.total}; SAFE before: ${data.safe}; merged: ${data.merged} (${data.full} full, ${data.partial} partial); open: ${data.open}.`,
    `Elapsed: ${duration(data.durationMs)}. Calls: ${data.calls} (${duration(data.modelMs)}); reported input/output tokens: ${data.input}/${data.output}. Usage limits: ${data.limits} (${duration(data.limitWaitMs)} waiting); returns: ${data.returns}.`];
  function section(title: string, select: (item: Facts['items'][number]) => boolean) {
    lines.push('## ' + title);
    const selected = data.items.filter(select);
    lines.push(selected.map(describe).join('\n') || 'None.');
  }
  section('Repaired and merged', i => i.status === 'merged');
  if (data.items.some(i => i.status === 'dry_run')) section('Ready, not published (dry run)', i => i.status === 'dry_run');
  section('Open', i => i.open);
  section('Needs a human', needsHuman);
  section('Not reached', i => i.status === 'not_reached');
  section('Cannot be undone', i => i.before === 'POINT_OF_NO_RETURN' || i.status === 'not_repairable');
  section('Mistakes or untested', i => ['UNTESTED', 'exhausted', 'merged_failed', 'quarantined'].includes(i.status));
  atomic(root + '/report.json', { ...data, summary });
  writeFileSync(root + '/report.md.tmp', lines.join('\n\n') + '\n');
  renameSync(root + '/report.md.tmp', root + '/report.md');
}
