import { colors, meaning, Replay, type Beat, type Look, type Run } from './run.js';
import { grain, sky } from './sky.js';
import type { Stairs } from './stairs.js';

const pulls = 'https://github.com/rdeepakpro/activepieces/pull/';
function el<T extends HTMLElement = HTMLElement>(id: string) {
  const found = document.getElementById(id);
  if (!found) throw new Error('Missing ' + id);
  return found as T;
}
const captions: Record<string, [string, string]> = {
  diagnose: ['Surveyor', 'Working out why the rollback fails.'],
  mend: ['Tirion', 'Rewriting the rollback.'],
  rehearse: ['Rehearser', 'Running the repair against a real database.'],
  proved: ['Rehearser', 'The repair holds.'],
  inspect: ['Inspector', 'Reviewing the change.'],
  publish: ['Crew', 'Opening a pull request.'],
  pull: ['Crew', 'Pull request open. Waiting for SonarQube.'],
  approved: ['SonarQube', 'Quality gate passed.'],
  merged: ['Crew', 'Merged, then rehearsed once more.'],
  returned: ['Crew', 'Sent back for another try.'],
  outcome: ['Crew', 'Left for a person to decide.'],
  limit: ['Crew', 'Usage limit reached. Waiting for it to reset.'],
  resume: ['Crew', 'Killed and restarted. Picking up where it stopped.'],
};
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
sky(el<HTMLCanvasElement>('sky'), still);
grain(el('grain'));
const response = await fetch('assets/run.json');
const run = await response.json() as Run;
const replay = new Replay(run);
const final = replay.looks(run.beats.length - 1);
let at = still ? replay.length : 0, playing = !still, last = -2, shownCount = -1, picked = -1;
let stairs: Stairs | undefined;

const amount = (...looks: Look[]) => final.filter(l => looks.includes(l)).length;
const broken = run.steps.filter(s => s.verdict === 'BROKEN').length;
const mended = amount('full', 'partial');
el('headline').textContent = `${run.steps.length} steps back.`;
el('tail').textContent = `${broken} of them weren’t there.`;
el('intro').textContent = `Every step undoes one database change in Activepieces. ` +
  `The crew rebuilt ${mended} ${mended === 1 ? 'step' : 'steps'} with nobody watching.`;
const started = new Date(run.started);
el('when').textContent = started.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const ticks = run.steps.map((step, i) => {
  const tick = document.createElement('i');
  tick.title = step.name;
  el('gauge').append(tick);
  tick.dataset.i = String(i);
  return tick;
});
function paint(looks: (Look | undefined)[]) {
  for (const [i, tick] of ticks.entries()) {
    const look = looks[i];
    tick.style.setProperty('--c', look ? colors[look] : '#ffffff40');
    tick.style.setProperty('--m', look && look !== 'SAFE' ? '6px' : '18px');
  }
}
/** Log details are fragments. */
function sentence(text: string) { return text ? text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? '' : '.') : ''; }
function duration(seconds: number) {
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds % 3600 / 60);
  return `${h}h ${String(m).padStart(2, '0')}m`;
}
function card(index: number, what: string, pr?: number) {
  const step = run.steps[index];
  const name = step?.name ?? 'Walking every step';
  if (el('name').textContent !== name) {
    el('name').textContent = name;
    el('card').classList.remove('pop');
    void el('card').offsetWidth;
    el('card').classList.add('pop');
  }
  el('what').textContent = what;
  // Read out what happens to a step, but not a running count.
  el('card').setAttribute('aria-live', step ? 'polite' : 'off');
  const link = el<HTMLAnchorElement>('link');
  link.hidden = !pr;
  if (pr) { link.href = pulls + String(pr); link.textContent = `Pull request ${pr}`; }
  for (const [i, tick] of ticks.entries()) tick.classList.toggle('on', i === index);
  place();
}
/** Keep the bubble on its step, and its tail on the step even when the bubble has to stop at an edge. */
function place() {
  const spot = stairs?.anchor(), box = el('card'), stage = el('stage');
  if (!spot) return;
  const wide = stage.clientWidth, w = box.offsetWidth, h = box.offsetHeight;
  const left = wide > 860 ? el('title').offsetWidth + el('title').offsetLeft + 12 : 12, right = wide - 60;
  const x = Math.min(right - w / 2, Math.max(left + w / 2, spot.x));
  const y = Math.min(stage.clientHeight - 90, Math.max(h + 88, spot.y));
  box.style.setProperty('--x', `${x.toFixed(1)}px`);
  box.style.setProperty('--y', `${y.toFixed(1)}px`);
  box.style.setProperty('--t', `${Math.min(w / 2 - 28, Math.max(28 - w / 2, spot.x - x)).toFixed(1)}px`);
  box.style.opacity = stairs?.overview ? '0' : '1';
  box.style.pointerEvents = stairs?.overview ? 'none' : '';
}
function describe(beat: Beat) {
  const [who, line] = captions[beat.kind] ?? ['Crew', beat.kind];
  const loses = (beat.kind === 'proved' || beat.kind === 'merged') && beat.repair === 'partial';
  let note = '';
  if (loses && beat.note) note = ` ${beat.note}.`;
  if (['returned', 'outcome'].includes(beat.kind) && beat.note) note = ` ${beat.note}`;
  card(beat.step ?? -1, `${who}: ${line.charAt(0).toLowerCase()}${line.slice(1)}${note}`, beat.pr ?? run.beats.find(b => b.step === beat.step && b.pr && beat.kind === 'merged')?.pr);
}
function pick(index: number) {
  picked = index;
  toggle(false);
  if (stairs) { stairs.focus = index; stairs.overview = stairs.scanning = false; el('view').setAttribute('aria-pressed', 'false'); }
  const look = final[index], step = run.steps[index];
  if (look && step) {
    const pr = run.beats.findLast(b => b.step === index && b.pr)?.pr;
    card(index, look === 'full' || look === 'partial' ? meaning[look][1] : `${meaning[look][1]} ${sentence(step.detail)}`, pr);
  }
}
function toggle(on: boolean) {
  playing = on;
  if (on) picked = -1;
  if (on && at >= replay.length) at = 0;
  el('play').textContent = on ? 'Pause' : 'Play';
}
function sync() {
  const beat = replay.beat(at), count = replay.revealed(at);
  if (beat !== last || count !== shownCount) {
    const total = run.steps.length;
    const looks = replay.looks(beat).map((look, i) => i >= total - count ? look : undefined);
    paint(looks);
    stairs?.show(looks, beat === last + 1 && run.beats[beat]?.kind === 'merged');
    const now = run.beats[beat];
    if (picked < 0) {
      if (now) describe(now);
      else card(-1, `${count} of ${total} rehearsed`);
      if (stairs) {
        stairs.scanning = !now;
        stairs.focus = now ? now.step ?? stairs.focus : Math.max(0, total - 1 - count);
      }
    }
    last = beat;
    shownCount = count;
  }
  el<HTMLInputElement>('time').value = String(Math.round(at / replay.length * 1000));
  el('time').style.setProperty('--p', `${(at / replay.length * 100).toFixed(1)}%`);
  el('clock').textContent = duration(replay.seconds(at));
}

el('play').addEventListener('click', () => { toggle(!playing); });
el('time').addEventListener('input', event => {
  toggle(false);
  picked = -1;
  at = Number((event.target as HTMLInputElement).value) / 1000 * replay.length;
  last = -2;
  sync();
});
el('view').addEventListener('click', () => {
  if (!stairs) return;
  stairs.overview = !stairs.overview;
  el('view').setAttribute('aria-pressed', String(stairs.overview));
});
el('gauge').addEventListener('pointerdown', event => {
  const box = el('gauge').getBoundingClientRect();
  pick(Math.min(run.steps.length - 1, Math.max(0, Math.floor((event.clientY - box.top) / box.height * run.steps.length))));
});
addEventListener('keydown', event => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLButtonElement) return;
  if (event.key === ' ') { event.preventDefault(); toggle(!playing); }
  const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (move && picked >= 0) { event.preventDefault(); pick(Math.min(run.steps.length - 1, Math.max(0, picked + move))); }
});

function list(filter: Look[]) {
  el('list').replaceChildren(...run.steps.flatMap((step, i) => {
    const look = final[i];
    if (!look || !filter.includes(look)) return [];
    const item = document.createElement('li'), button = document.createElement('button');
    const name = document.createElement('b'), detail = document.createElement('span');
    button.type = 'button';
    name.textContent = step.name;
    detail.textContent = look === 'full' || look === 'partial' ? `Before the repair: ${step.detail}.` : sentence(step.detail);
    button.append(name, detail);
    button.addEventListener('click', () => { pick(i); el('stage').scrollIntoView({ behavior: still ? 'auto' : 'smooth' }); });
    item.append(button);
    return [item];
  }));
}
const filters: [string, Look[]][] = [['Repaired', ['full', 'partial']], ['Missing', ['BROKEN']], ['Loses data', ['LOSSY']],
  ['Tilted', ['DRIFT']], ['Not rehearsed', ['UNTESTED']], ['Solid', ['SAFE']]];
for (const [name, looks] of filters) {
  if (!amount(...looks)) continue;
  const button = document.createElement('button');
  button.type = 'button';
  const total = document.createElement('span');
  total.textContent = String(amount(...looks));
  button.append(name, total);
  button.setAttribute('aria-pressed', 'false');
  button.addEventListener('click', () => {
    for (const other of el('filters').children) other.setAttribute('aria-pressed', String(other === button));
    el('about').textContent = [...new Set(looks.filter(l => amount(l)).map(l => meaning[l][1]))].join(' ');
    list(looks);
  });
  el('filters').append(button);
}
el('filters').querySelector('button')?.click();
el('proof').textContent = `Replayed from ${run.events} logged events, started ${started.toLocaleString()}. ` +
  `Each event is chained to the one before it. Last link: ${run.head.slice(0, 16)}.`;

toggle(playing);
sync();
try {
  const module = await import('./stairs.js');
  stairs = await module.Stairs.load(el<HTMLCanvasElement>('well'), run.steps.length);
} catch (error) {
  console.warn('Showing the flat version', error);
  el('stage').classList.add('flat');
}
at = still ? replay.length : 0;
last = -2;
let before = performance.now();
let visible = true;
new IntersectionObserver(([entry]) => { visible = entry?.isIntersecting ?? true; }).observe(el('stage'));
function loop(now: number) {
  const dt = Math.min(0.25, (now - before) / 1000);
  before = now;
  if (playing) {
    at = Math.min(replay.length, at + dt);
    if (at >= replay.length) toggle(false);
  }
  if (visible) { sync(); stairs?.frame(dt, still); place(); }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
