#!/usr/bin/env node
// Turns a run's events.jsonl into the small file the staircase replays.
// node site/export.mjs <events.jsonl> <out.json>. Nothing is added: every beat is a logged event.
import { readFileSync, writeFileSync } from 'node:fs';

const [, , from, to] = process.argv;
if (!from || !to) throw new Error('Usage: export.mjs <events.jsonl> <out.json>');
const lines = readFileSync(from, 'utf8').split('\n').filter(Boolean);
const rows = [];
for (const [i, line] of lines.entries()) {
  try { rows.push(JSON.parse(line)); } catch (error) {
    if (i !== lines.length - 1) throw error; // Only the last line of a live log may be half written.
  }
}
const start = Date.parse(rows[0].at);
const at = row => Math.round((Date.parse(row.at) - start) / 1000);
const verdicts = rows.filter(r => r.type === 'verdict' && !/_rev_/.test(r.migration));
// The newest migration is the top step: rolling back walks down, into the past.
const order = verdicts.toSorted((a, b) => Number(b.migration.slice(-13)) - Number(a.migration.slice(-13)));
const index = new Map(order.map((r, i) => [r.migration, i]));
const steps = order.map(r => ({ name: r.migration.slice(0, -13), id: r.migration.slice(-13), verdict: r.data.verdict,
  released: r.data.released, detail: r.data.detail }));

const kinds = { diagnose: 'diagnose', mend: 'mend', rehearse_after: 'rehearse', inspect: 'inspect', publish: 'publish' };
const beats = [];
for (const r of rows) {
  const step = index.get(r.migration);
  if (r.type === 'resume') beats.push({ t: at(r), kind: 'resume' });
  if (r.type === 'usage_limit') beats.push({ t: at(r), kind: 'limit' });
  if (step === undefined) continue;
  if (r.type === 'step') {
    const kind = kinds[r.data.node.replace(/_\d$/, '')];
    if (kind) beats.push({ t: at(r), step, kind });
  }
  if (r.type === 'after' && r.data.kind !== 'none') beats.push({ t: at(r), step, kind: 'proved', repair: r.data.kind, note: r.data.reason });
  if (r.type === 'return') beats.push({ t: at(r), step, kind: 'returned', note: r.data.reason });
  if (r.type === 'pull') beats.push({ t: at(r), step, kind: 'pull', pr: r.data.pr });
  if (r.type === 'approved') beats.push({ t: at(r), step, kind: 'approved', pr: r.data.pr });
  if (r.type === 'merged_verdict') beats.push({ t: at(r), step, kind: 'merged', repair: r.data.kind, note: r.data.reason });
  if (r.type === 'outcome' && r.data.status !== 'open' && r.data.status !== 'merged') {
    beats.push({ t: at(r), step, kind: 'outcome', status: r.data.status, note: r.data.diagnosis || r.data.reason });
  }
}
const scan = rows.find(r => r.type === 'scan');
writeFileSync(to, JSON.stringify({ started: rows[0].at, seconds: at(rows.at(-1)), scanned: scan ? at(scan) : 0,
  finished: rows.at(-1).type === 'stop', events: rows.length, head: rows.at(-1).hash, steps, beats }));
console.log(`${steps.length} steps, ${beats.length} beats`);
