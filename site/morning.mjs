// node site/morning.mjs < events.jsonl > morning.html: the morning report as one page. Every fact comes from the log.
import { readFileSync } from 'node:fs';

const rows = readFileSync(0, 'utf8').split('\n').flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } });
const fork = 'https://github.com/rdeepakpro/activepieces/pull/';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const last = type => new Map(rows.filter(r => r.type === type).map(r => [r.migration, r.data]));
const at = row => new Date(row.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' });
const many = (n, one, more = one + 's') => `${n} ${n === 1 ? one : more}`;
const short = name => /^\d{13}$/.test(name.slice(-13)) ? name.slice(0, -13) : name;
const sentence = text => { const s = String(text ?? '').trim(); return s ? s[0].toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.') : ''; };

const outcomes = last('outcome'), pulls = last('pull'), verdicts = last('verdict');
const items = [...outcomes].map(([name, o]) => ({ name, ...o, pr: pulls.get(name)?.pr }));
const merged = items.filter(i => i.status === 'merged'), full = merged.filter(i => i.kind === 'full'), partial = merged.filter(i => i.kind !== 'full');
// Three attempts in which Tirion opened the file and changed nothing: the log records them as "Expected only the migration file".
const untouched = new Map();
for (const r of rows) if (r.type === 'return' && r.data.reason === 'Expected only the migration file') untouched.set(r.migration, (untouched.get(r.migration) ?? 0) + 1);
const refused = i => i.status === 'exhausted' && untouched.get(i.name) === 3;
const gone = items.filter(i => i.status === 'not_repairable' || refused(i)), waiting = items.filter(i => i.status === 'open' || i.status === 'gate_timeout');
const needs = items.filter(i => i.status !== 'merged' && !gone.includes(i) && !waiting.includes(i));
const ms = Date.parse(rows.at(-1).at) - Date.parse(rows[0].at), hours = Math.floor(ms / 36e5), minutes = Math.floor(ms % 36e5 / 6e4);

// A repair that passed the rehearsal and was still sent back by the reviewer.
const caught = new Map();
const passed = new Map();
for (const r of rows) {
  if (r.type === 'after') passed.set(r.migration, r.data.verdict === 'SAFE');
  if (r.type === 'return' && passed.get(r.migration) && !/^SonarQube/.test(r.data.reason)) caught.set(r.migration, [...caught.get(r.migration) ?? [], r.data.reason]);
}
// Waits for the model limit, joined when they are close together.
const waits = [];
for (const r of rows.filter(e => e.type === 'usage_limit')) {
  const start = Date.parse(r.at), end = Number(r.data.retry) || start, open_ = waits.at(-1);
  if (open_ && start - open_.end < 6e5) open_.end = Math.max(end, open_.end); else waits.push({ row: r, start, end });
}
const finish = Date.parse(rows.at(-1).at);
for (const w of waits) w.end = Math.min(w.end, finish);
const long = w => { const m = Math.round((w.end - w.start) / 6e4); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };

const clip = text => text.length > 220 ? text.slice(0, text.lastIndexOf(' ', 220)) + '…' : text;
const firstSentence = text => sentence(String(text ?? '').split(/(?<=[a-z\d)]\.) (?=[A-Z])/)[0]);
const link = i => i.pr ? ` <a href="${fork}${Number(i.pr)}">Pull request ${Number(i.pr)}</a>` : '';
const why = i => ({ exhausted: 'Three tries, none good enough.', gate_failed: 'The repair works, but SonarQube said no.', quarantined: 'Stopped after repeated crashes.', merged_failed: 'Merged, then failed its final check.', head_changed: 'The pull request changed or was closed.' }[i.status] ?? 'Unfinished when I stopped.');
const entry = (i, text) => `<li><b>${esc(short(i.name))}</b><p>${esc(text)}${link(i)}</p></li>`;
const section = (title, body, note = '') => `<section><h2>${title}</h2>${note && `<p class="note">${esc(note)}</p>`}${body}</section>`;
const list = entries => entries.length ? `<ul>${entries.join('')}</ul>` : '';

const events = type => rows.filter(r => r.type === type);
const night = [[rows[0], 'Started. You left.'], [events('scan')[0], `Rehearsed all ${verdicts.size} rollbacks. ${events('scan')[0]?.data.failures} needed attention.`],
  [events('merge')[0], `First repair merged: ${short(events('merge')[0]?.migration ?? '')}.`],
  ...waits.filter(w => w.end - w.start > 9e5).slice(0, 3).map(w => [w.row, `Ran out of model quota. ${w.end >= finish ? 'Still waiting when I was stopped.' : `Waited ${long(w)}, then carried on.`}`]),
  ...events('resume').map(r => [r, 'Restarted, and picked up where I stopped.']),
  [events('merge').at(-1), `Last repair merged: ${short(events('merge').at(-1)?.migration ?? '')}.`], [rows.at(-1), 'You stopped me. This is what I had.']]
  .filter(([r]) => r).sort((a, b) => Date.parse(a[0].at) - Date.parse(b[0].at));
const count = v => [...verdicts.values()].filter(d => d.verdict === v).length;
const wrong = [...[...caught].map(([name, reasons]) => `<li><b>${esc(short(name))}</b><p>Passed my own rehearsal. The Inspector read the code and sent it back${reasons.length > 1 ? ` ${reasons.length} times` : ''}: “${esc(reasons[0].split(/(?<=\.) /)[0])}”</p></li>`),
  ...(events('usage_limit').length ? [`<li><b>Quota</b><p>I hit the model limit and spent ${esc(waits.filter(w => w.end - w.start > 6e4).map(long).join(', then '))} waiting.</p></li>`] : []),
  `<li><b>Sent back</b><p>${many(events('return').length, 'repair attempt')} rejected, by the rehearsal, the Inspector or SonarQube.</p></li>`];

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Good morning</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter+Tight&display=swap"><style>
*{box-sizing:border-box}body{margin:0;padding:20px;background:#fff;color:#000;font:400 17px/1.4 "Inter Tight","Helvetica Neue",Arial,sans-serif;letter-spacing:-.01em}
.sheet{border-radius:16px;padding:clamp(20px,5vw,56px);background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2'/%3E%3CfeColorMatrix values='0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 .22 0'/%3E%3C/filter%3E%3Crect width='240' height='240' filter='url(%23n)'/%3E%3C/svg%3E"),linear-gradient(#1070f8,#3d97fc 420px,#7cc2fc 900px,#eef6ff 1900px)}
main{max-width:780px;margin:auto}h1,h2,p,ul,ol{margin:0;padding:0;font-weight:400}h1{color:#fff;font-size:clamp(40px,8vw,72px);line-height:1;letter-spacing:-.05em}
.lead{color:#fff;font-size:clamp(21px,3vw,27px);line-height:1.25;letter-spacing:-.025em;margin:18px 0 40px;max-width:27em}section{background:#fff;border-radius:12px;padding:clamp(18px,3vw,28px);margin-top:12px}
h2{font-size:clamp(24px,3.4vw,32px);line-height:1.1;letter-spacing:-.04em}ul,ol{list-style:none;margin-top:14px}li{border-top:1px solid #e6ebf2;padding:12px 0}li:last-child{padding-bottom:0}b{font-weight:400;overflow-wrap:anywhere}
li p,.note,.small{color:#4c6a99;overflow-wrap:anywhere}.note{margin-top:4px}ol li{display:grid;grid-template-columns:88px 1fr;gap:12px}ol span{color:#4c6a99}a{color:#0a53c8;text-underline-offset:3px}:focus-visible{outline:2px solid #000;outline-offset:3px}.small{font-size:14px;margin-top:24px}
</style></head><body><div class="sheet"><main><h1>Good morning.</h1>
<p class="lead">You left me alone for ${hours} hours${minutes ? ` and ${many(minutes, 'minute')}` : ''}. ${merged.length ? `I repaired and merged ${many(merged.length, 'rollback')}.` : 'I merged nothing.'} ${gone.length ? `${gone.length} cannot be fully undone.` : ''} ${needs.length ? `${needs.length} ${needs.length === 1 ? 'needs' : 'need'} you.` : 'Nothing needs you.'}</p>
${section('Repaired completely', list(full.map(i => entry(i, 'Schema and data both come back.'))), full.length ? '' : 'None this time.')}
${section('Repaired, with something missing', list(partial.map(i => entry(i, `The rollback works again. ${sentence(i.loss || 'Some deleted rows stay lost')}`))), partial.length ? 'The original change deleted rows. No rollback can invent them back.' : 'None.')}

${section('Cannot be undone', list(gone.map(i => entry(i, refused(i) ? `Tirion opened it three times and changed nothing rather than invent data. ${firstSentence(i.diagnosis)}` : firstSentence(i.loss || i.diagnosis || i.reason)))), gone.length ? `${many(gone.length, 'upgrade erases', 'upgrades erase')} data without keeping a copy. No rollback can bring it back in full. Take a backup before these.` : 'Nothing.')}
${section('Needs you', list(needs.map(i => entry(i, `${why(i)} ${clip(sentence(i.reason))}`))), needs.length ? '' : 'Nothing. Go have coffee.')}
${section('Repaired, not merged', list(waiting.map(i => entry(i, 'The repair passed its rehearsal. No SonarQube answer came, so I did not merge it.'))), waiting.length ? 'No answer is not a yes.' : 'Nothing.')}
${section('What went wrong', list(wrong))}
${section('The night', `<ol>${night.map(([r, text]) => `<li><span>${at(r)}</span><p>${esc(text)}</p></li>`).join('')}</ol>`)}
<p class="small">${verdicts.size} rehearsed, ${count('SAFE')} safe, ${count('UNTESTED')} could not be tested, ${[...verdicts].filter(([n, d]) => ['BROKEN', 'LOSSY', 'DRIFT'].includes(d.verdict) && !outcomes.has(n)).length} not reached. ${many(events('model').length, 'model call')}. ${rows.length} log entries, each chained to the one before. Last link ${esc(rows.at(-1).hash?.slice(0, 16))}. Repairs are on a public fork, tested with generated rows.</p>
</main></div></body></html>
`;
process.stdout.write(html);
