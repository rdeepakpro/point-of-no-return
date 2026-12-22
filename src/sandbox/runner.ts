import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PGlite } from '@electric-sql/pglite';
import { databaseQuery } from '../database/pglite.js';
import type { Execute } from '../database/query-runner.js';
import { bundleMigration } from '../migrations/load.js';
import type { Direction } from './execute.js';
import { launch, type Network } from './launch.js';
import { encode, messages, reason, request, type Query } from './protocol.js';

const worker = fileURLToPath(new URL('../../dist/sandbox/worker.mjs', import.meta.url));

interface Options {
  deadlineMs?: number;
  dependencies?: readonly string[];
  networkOverride?: '--allow-unsandboxed-network';
}

type Result = { network: Network } & (
  | { status: 'completed'; transaction: boolean }
  | { status: 'UNTESTED'; reason: string }
);

async function answer(query: Query, execute: Execute) {
  try {
    return encode({ rows: await execute(query) });
  } catch (error) {
    return encode({ error: reason(error).slice(0, 8192) });
  }
}

async function exchange(child: ChildProcessWithoutNullStreams, execute: Execute) {
  let transaction: boolean | undefined;
  let count = 0;
  for await (const value of messages(child.stdout)) {
    if (transaction !== undefined) throw new Error('Unexpected message after completion');
    const message = request(value);
    if ('error' in message) throw new Error(message.error);
    if ('done' in message) transaction = message.transaction;
    else {
      if (++count > 10000) throw new Error('Query limit exceeded');
      child.stdin.write(await answer(message, execute));
    }
  }
  return transaction;
}

async function supervise(child: ChildProcessWithoutNullStreams, execute: Execute, deadline: number) {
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
    const transaction = await exchange(child, execute);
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

async function runBundle(bundle: string, direction: Direction, network: Network,
  deadline: number, execute: Execute) {
  const cwd = await mkdtemp(join(tmpdir(), 'rehearse-'));
  try {
    const file = join(await realpath(cwd), 'migration.mjs');
    await writeFile(file, bundle, { mode: 0o400 });
    const { command, args } = launch(worker, file, direction, network);
    const child = spawn(command, args, { cwd, env: {}, stdio: 'pipe' });
    return await supervise(child, execute, deadline);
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
    const transaction = await runBundle(bundle, direction, network, deadline, databaseQuery(db));
    return { status: 'completed', transaction, network };
  } catch (error) {
    return { status: 'UNTESTED', reason: reason(error), network };
  }
}
