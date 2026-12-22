import { colors, meaning, Replay, type Beat, type Look, type Run } from './run.js';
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
const response = await fetch('assets/run.json');
const run = await response.json() as Run;
const replay = new Replay(run);
const final = replay.looks(run.beats.length - 1);
let at = still ? replay.length : 0, playing = !still, last = -2, shownCount = -1, picked = -1;
let stairs: Stairs | undefined;

const amount = (...looks: Look[]) => final.filter(l => looks.includes(l)).length;
const broken = run.steps.filter(s => s.verdict === 'BROKEN').length;
const mended = amount('full', 'partial');
el('headline').textContent = `${run.steps.length} steps back. ${broken} of them weren’t there.`;
el('intro').textContent = `Every step is one database change in Activepieces. Undoing a release means walking down. ` +
  `The crew rebuilt ${mended} ${mended === 1 ? 'step' : 'steps'} with nobody watching.`;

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
    tick.style.setProperty('--c', look ? colors[look] : '#ffffff14');
    tick.style.setProperty('--m', look && look !== 'SAFE' ? '8px' : '20px');
  }
}
function duration(seconds: number) {
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds % 3600 / 60);
  return `${h}h ${String(m).padStart(2, '0')}m`;
}
function card(index: number, who: string, what: string, pr?: number) {
  const step = run.steps[index];
  el('who').textContent = who;
  el('name').textContent = step?.name ?? 'The whole staircase';
  el('what').textContent = what;
  const link = el<HTMLAnchorElement>('link');
  link.hidden = !pr;
  if (pr) { link.href = pulls + String(pr); link.textContent = `Open pull request ${pr}`; }
  for (const [i, tick] of ticks.entries()) tick.classList.toggle('on', i === index);
}
function describe(beat: Beat) {
  const [who, line] = captions[beat.kind] ?? ['Crew', beat.kind];
  const loses = (beat.kind === 'proved' || beat.kind === 'merged') && beat.repair === 'partial';
  let note = '';
  if (loses && beat.note) note = ` ${beat.note}.`;
  if (['returned', 'outcome'].includes(beat.kind) && beat.note) note = ` ${beat.note}`;
  card(beat.step ?? -1, who, line + note, beat.pr ?? run.beats.find(b => b.step === beat.step && b.pr && beat.kind === 'merged')?.pr);
}
function pick(index: number) {
  picked = index;
  toggle(false);
  if (stairs) { stairs.focus = index; stairs.overview = stairs.scanning = false; el('view').setAttribute('aria-pressed', 'false'); }
  const look = final[index], step = run.steps[index];
  if (look && step) {
    const pr = run.beats.findLast(b => b.step === index && b.pr)?.pr;
    card(index, meaning[look][0], `${meaning[look][1]} ${step.detail}`, pr);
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
      else card(-1, 'Rehearser', `Walking every step, oldest first. ${count} of ${total} rehearsed.`);
      if (stairs) {
        stairs.scanning = !now;
        stairs.focus = now ? now.step ?? stairs.focus : Math.max(0, total - 1 - count);
      }
    }
    last = beat;
    shownCount = count;
  }
  el<HTMLInputElement>('time').value = String(Math.round(at / replay.length * 1000));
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

const shapes: Record<Look, string> = {
  SAFE: '<path d="M0 6h62v14H0z" fill="#d8cfb9"/>',
  BROKEN: '<path d="M0 6h13l-3 5 4 4-4 5H0z" fill="#d8cfb9"/><path d="M12 9h16l8 6M12 16h12l6 7" stroke="#b0593a" fill="none" stroke-width="2"/>',
  LOSSY: '<path d="M0 6h40l-5 4 6 4-5 6H0z" fill="#d8cfb9"/>',
  DRIFT: '<path d="M0 2l62 9v14L0 16z" fill="#d8cfb9"/>',
  UNTESTED: '<path d="M0 5h62v4H0zM0 11h62v4H0zM0 17h62v4H0z" fill="#9a7247"/>',
  POINT_OF_NO_RETURN: '<path d="M22 0h18v30H22z" fill="#c23a2e"/><path d="M24 16h14" stroke="#e3a748" stroke-width="2"/>',
  full: '<path d="M0 6h13l-3 5 4 4-4 5H0z" fill="#d8cfb9"/><path d="M14 6h48v14H11l4-5-4-4z" fill="#e3a748"/>',
  partial: '<path d="M0 6h13l-3 5 4 4-4 5H0z" fill="#d8cfb9"/><path d="M14 6h25l-4 5 4 4-4 5H11l4-5-4-4zM46 6h16v14H43l4-6-4-4z" fill="#e3a748"/>',
};
const order: Look[] = ['BROKEN', 'full', 'partial', 'LOSSY', 'DRIFT', 'UNTESTED', 'SAFE', 'POINT_OF_NO_RETURN'];
for (const look of order.filter(l => amount(l) > 0)) {
  const item = document.createElement('li');
  // Fixed drawings from this file, never run data.
  item.innerHTML = `<svg viewBox="0 0 62 30" aria-hidden="true">${shapes[look]}</svg>`;
  const text = document.createElement('div'), title = document.createElement('strong'), body = document.createElement('span');
  title.textContent = `${meaning[look][0]}: ${amount(look)}`;
  body.textContent = meaning[look][1];
  text.append(title, body);
  item.append(text);
  el('key').append(item);
}
function list(filter: Look[]) {
  el('list').replaceChildren(...run.steps.flatMap((step, i) => {
    const look = final[i];
    if (!look || !filter.includes(look)) return [];
    const item = document.createElement('li'), button = document.createElement('button');
    const dot = document.createElement('i'), name = document.createElement('b'), detail = document.createElement('span');
    button.type = 'button';
    dot.style.setProperty('--c', colors[look]);
    name.textContent = step.name;
    detail.textContent = `${meaning[look][0]}. ${step.detail}`;
    button.append(dot, name, detail);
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
  button.textContent = `${name} ${amount(...looks)}`;
  button.setAttribute('aria-pressed', 'false');
  button.addEventListener('click', () => {
    for (const other of el('filters').children) other.setAttribute('aria-pressed', String(other === button));
    list(looks);
  });
  el('filters').append(button);
}
el('filters').querySelector('button')?.click();
el('proof').textContent = `Replayed from ${run.events} logged events, started ${new Date(run.started).toLocaleString()}. ` +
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
  if (visible) { sync(); stairs?.frame(dt, still); }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
