import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PGlite } from '@electric-sql/pglite';
import { databaseQuery, sqlstate, unsupported } from '../database/pglite.js';
import type { Execute } from '../database/query-runner.js';
import { bundleMigration } from '../migrations/load.js';
import type { Direction } from './execute.js';
import { launch, type Network } from './launch.js';
import { encode, messages, MigrationError, reason, request, type Metadata, type Query } from './protocol.js';

const worker = fileURLToPath(new URL('../../dist/sandbox/worker.mjs', import.meta.url));

interface Options {
  deadlineMs?: number;
  dependencies?: readonly string[];
  networkOverride?: '--allow-unsandboxed-network';
}

type Result = { network: Network } & (
  | { status: 'completed'; transaction: boolean }
  | { status: 'database-error'; phase: Direction; sqlstate: string; reason: string }
  | { status: 'UNTESTED'; reason: string; sqlstate?: string; phase?: Direction }
);

interface Session {
  collect?: ((value: unknown) => void) | undefined;
  execute: Execute;
  start: (meta: Metadata) => void;
}

async function* frames(child: ChildProcessWithoutNullStreams, collect: Session['collect']) {
  let counters: unknown;
  let ended = false;
  for await (const value of messages(child.stdout)) {
    if (ended) throw new Error('Unexpected message after completion');
    const message = request(value);
    if ('coverage' in message) {
      if (!collect || counters !== undefined) throw new Error('Unexpected coverage message');
      counters = message.coverage;
      continue;
    }
    ended = 'error' in message || 'done' in message;
    if (collect && ended && counters === undefined) throw new Error('Missing coverage message');
    if (!ended && counters !== undefined) throw new Error('Expected terminal message after coverage');
    yield message;
  }
  if (ended) collect?.(counters);
}

async function exchange(child: ChildProcessWithoutNullStreams, session: Session) {
  let transaction: boolean | undefined;
  let count = 0;
  let failure: Error | undefined;
  for await (const message of frames(child, session.collect)) {
    if ('error' in message) {
      failure ??= message.migration ? new MigrationError(message.error) : new Error(message.error);
      if (!session.collect) throw failure;
      continue;
    }
    if ('done' in message) {
      transaction = message.transaction;
      continue;
    }
    if ('start' in message) {
      session.start(message.start);
      continue;
    }
    if (++count > 10000) throw new Error('Query limit exceeded');
    if (failure) throw failure;
    failure = await respond(child, session, message);
  }
  if (failure) throw failure;
  return transaction;
}

async function respond(child: ChildProcessWithoutNullStreams, session: Session, query: Query) {
  try {
    const rows = await session.execute(query);
    child.stdin.write(encode(rows === undefined ? { batch: true } : { rows }));
  } catch (error) {
    // Let the measured worker flush counters, but retain the parent's SQLSTATE.
    if (!session.collect || !(error instanceof Error)) throw error;
    child.stdin.write(encode({ error: 'Query failed' }));
    return error;
  }
}

async function supervise(child: ChildProcessWithoutNullStreams, session: Session, deadline: number) {
  let diagnostic = '';
  let expired = false;
  child.stderr.setEncoding('utf8').on('data', (text: string) => {
    diagnostic = (diagnostic + text).slice(0, 4096);
  });
  child.stdin.on('error', (error) => { diagnostic = error.message; });
  child.on('error', (error) => { diagnostic = error.message; });
  const closed = new Promise<number | null>(resolve => child.once('close', resolve));
  const timer = setTimeout(() => {
    expired = true;
    child.kill('SIGKILL');
  }, deadline);
  try {
    const transaction = await exchange(child, session);
    const code = await closed;
    if (expired) throw new Error(`Migration deadline exceeded (${deadline} ms)`);
    if (code !== 0 || transaction === undefined) {
      throw new Error(`Sandbox worker failed (exit ${String(code)}): ${diagnostic}`);
    }
    return transaction;
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await closed;
  }
}

export async function runBundle(bundle: string, direction: Direction, network: Network,
  deadline: number, session: Session) {
  const cwd = await mkdtemp(join(tmpdir(), 'rehearse-'));
  try {
    const file = join(await realpath(cwd), 'migration.mjs');
    await writeFile(file, bundle, { mode: 0o400 });
    const { command, args } = launch(worker, file, direction, network);
    if (session.collect) args.push('--coverage');
    const child = spawn(command, args, { cwd, env: {}, stdio: 'pipe' });
    return await supervise(child, session, deadline);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

export async function runMigration(db: PGlite, file: string, direction: Direction,
  options: Options = {}): Promise<Result> {
  const network = options.networkOverride === '--allow-unsandboxed-network' ? 'unsandboxed' : 'blocked';
  try {
    const deadline = options.deadlineMs ?? 30000;
    if (!Number.isSafeInteger(deadline) || deadline <= 0 || deadline > 2147483647) {
      throw new Error('Invalid migration deadline');
    }
    const bundle = await bundleMigration(file, options.dependencies);
    const transaction = await runBundle(bundle, direction, network, deadline, { execute: databaseQuery(db), start: () => undefined });
    return { status: 'completed', transaction, network };
  } catch (error) {
    const code = sqlstate(error);
    if (code) return { status: unsupported(code) ? 'UNTESTED' : 'database-error',
      phase: direction, sqlstate: code, reason: reason(error), network };
    return { status: 'UNTESTED', reason: reason(error), network };
  }
}
