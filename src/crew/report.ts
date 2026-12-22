import type { Config } from './config.js';
import { type Entry, publicText, verify } from './events.js';
import { atomic } from './storage.js';
import { renameSync, writeFileSync } from 'node:fs';

function last(rows: Entry[], type: string) {
  return new Map(rows.filter(r => r.type === type).map(r => [r.migration, r.data]));
}
export function facts(rows: Entry[], config: Config) {
  const outcomes = last(rows, 'outcome'), pulls = last(rows, 'pull'), merged = last(rows, 'merge');
  const items = Array.from(last(rows, 'verdict'), ([name, before]) => {
    const result = outcomes.get(name), pr = Number(pulls.get(name)?.pr ?? 0);
    const status = String(result?.status ?? before.verdict);
    const links = pr ? `PR ${pr}: https://github.com/${config.fork}/pull/${pr} · ${config.sonar.host}/dashboard?id=${config.sonar.project}&pullRequest=${pr}` : '';
    return { name, before: String(before.verdict), status, open: !!pr && !merged.has(name), links,
      reason: String(result?.reason || before.detail || status), loss: String(result?.loss ?? '') };
  });
  const calls = rows.filter(r => r.type === 'model');
  const sum = (key: string) => calls.reduce((n, r) => n + Number(r.data[key] ?? 0), 0);
  const durationMs = Date.parse(rows.at(-1)?.at ?? '') - Date.parse(rows[0]?.at ?? '') || 0;
  return { items, total: items.length, safe: items.filter(i => i.before === 'SAFE').length,
    merged: merged.size, open: items.filter(i => i.open).length, durationMs, ...verify(rows),
    calls: calls.length, modelMs: sum('durationMs'), input: sum('input'), output: sum('output'),
    limits: rows.filter(r => r.type === 'usage_limit').length, returns: rows.filter(r => r.type === 'return').length };
}
type Facts = ReturnType<typeof facts>;
export function clerkFacts({ total, merged, open, limits, safe }: Facts) {
  return { total, merged, open, limits, safe };
}
export function report(root: string, data: Facts, prose = '') {
  const allowed = new Set(Object.values(clerkFacts(data)).map(String));
  const valid = prose.trim() && (prose.match(/\d+(?:\.\d+)?/g) ?? []).every(n => allowed.has(n));
  const summary = valid ? publicText(prose) : 'Plain template: Clerk prose unavailable or discarded. See recorded results below.';
  const lines = ['# Night shift', summary, `Rehearsed: ${data.total}; SAFE before: ${data.safe}; merged: ${data.merged}; open: ${data.open}.`,
    `Elapsed: ${data.durationMs} ms. Calls: ${data.calls} (${data.modelMs} ms); reported input/output tokens: ${data.input}/${data.output}. Usage limits: ${data.limits}; returns: ${data.returns}.`];
  function section(title: string, select: (item: Facts['items'][number]) => boolean) {
    lines.push('## ' + title);
    const selected = data.items.filter(select);
    lines.push(selected.map(i => `- ${i.name}: ${i.before} → ${i.status}. ${i.reason} ${i.loss} ${i.links}`).join('\n') || 'None.');
  }
  section('Repaired and merged', i => i.status === 'merged');
  section('Open', i => i.open);
  section('Needs a human', i => !['SAFE', 'merged', 'POINT_OF_NO_RETURN', 'UNTESTED'].includes(i.status));
  section('Cannot be undone', i => i.before === 'POINT_OF_NO_RETURN' || i.status === 'not_repairable');
  section('Mistakes or untested', i => ['UNTESTED', 'exhausted', 'merged_failed', 'quarantined'].includes(i.status));
  section('Full list', () => true);
  atomic(root + '/report.json', { ...data, summary });
  writeFileSync(root + '/report.md.tmp', lines.join('\n\n') + '\n');
  renameSync(root + '/report.md.tmp', root + '/report.md');
}
