import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { config, identifier } from './config.js';
import { Effects } from './effects.js';
import { type Entry, type Events, verify } from './events.js';
import { Git } from './git.js';
import { github } from './github.js';
import { lock } from './lock.js';
import { supervise } from './process.js';
import { Engine } from './rehearsal.js';
import { facts, report } from './report.js';
import { night, session } from './session.js';
import { sonar } from './sonar.js';
import { atomic, lines, read } from './storage.js';

function options(args: string[]) {
  const { values } = parseArgs({ args, options: { run: { type: 'string' }, until: { type: 'string' },
    limit: { type: 'string' }, 'dry-run': { type: 'boolean' } } });
  const limit = values.limit === undefined ? Infinity : Number(values.limit);
  const until = values.until === undefined ? Infinity : Date.parse(values.until);
  if (values.limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) throw new Error('Expected positive --limit');
  if (Number.isNaN(until)) throw new Error('Invalid --until');
  return { id: values.run, limit, until, dry: !!values['dry-run'] };
}
function offline(command: string, root: string) {
  const rows = lines<Entry>(root + '/events.jsonl');
  if (!rows.length) throw new Error('No events');
  if (command === 'verify') return console.log(verify(rows));
  const data = facts(rows, config());
  if (command === 'status') {
    console.log({ last: rows.at(-1)?.type, events: data.events, total: data.total, merged: data.merged, open: data.open, limits: data.limits });
    return;
  }
  if (command !== 'report') throw new Error('Unknown command');
  const release = lock(root);
  try {
    const previous = read<{ summary?: string; total?: number; merged?: number; open?: number }>(root + '/report.json', {});
    const current = previous.total === data.total && previous.merged === data.merged && previous.open === data.open;
    report(root, data, current ? previous.summary : '');
  } finally { release(); }
}
async function execute(log: Events, run: string, opts: ReturnType<typeof options>, stop: AbortController) {
  const c = config(), signal = stop.signal;
  const until = Math.min(opts.until, Date.parse(log.rows[0]?.at ?? '') + c.caps.wallMs);
  const interrupt = () => { log.emit('interrupt'); stop.abort(); };
  process.once('SIGINT', interrupt);
  const deadline = setTimeout(() => { log.emit('deadline'); stop.abort(); }, Math.max(0, until - Date.now()));
  try {
    if (until <= Date.now()) return;
    const exec = supervise(log.dir + '/child.json', signal);
    const git = new Git(c, exec, resolve(c.work, run));
    const pinned = await git.init();
    await night({ config: c, signal, log, git, exec, effects: new Effects(log), dry: opts.dry,
      engine: new Engine(git, exec, c), github: github(c, exec), sonar: sonar(c, signal) }, { until, limit: opts.limit, pinned, run });
  } catch (error) {
    if (!signal.aborted) throw error;
    log.emit('cancelled');
  } finally { clearTimeout(deadline); process.off('SIGINT', interrupt); }
}
export async function cli(command: string, args: string[]) {
  const opts = options(args);
  if (command === 'night' && !opts.id) throw new Error('Supply --run <id>');
  const run = identifier(opts.id ?? read('runs/latest.json', ''));
  const root = resolve('runs', run);
  if (command !== 'night') return offline(command, root);
  const stop = new AbortController();
  await session(root, { now: Date.now, sleep: ms => sleep(ms, undefined, { signal: stop.signal }) }, log => {
    atomic('runs/latest.json', run);
    return execute(log, run, opts, stop);
  });
}
if (import.meta.main) await cli(process.argv[2] ?? 'night', process.argv.slice(3));
