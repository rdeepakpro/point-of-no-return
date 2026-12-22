import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { PGlite } from '@electric-sql/pglite';
import { expect, it, vi } from 'vitest';
import { runBundle, runMigration } from '../../src/sandbox/runner.js';
import type { Execute } from '../../src/database/query-runner.js';

// No OS processes: the protocol peer is an in-memory pair of streams.
const spawn = vi.hoisted(() => vi.fn<() => Peer>());
vi.mock('node:child_process', () => ({ spawn }));

class Peer extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  exitCode: number | null = null;
  signalCode: string | null = null;
  kill() {
    this.signalCode = 'SIGKILL';
    this.stdout.end();
    this.emit('close', null);
  }
  finish(code: number) {
    this.exitCode = code;
    this.stdout.end();
    this.emit('close', code);
  }
}

function simulate(action: (peer: Peer) => void, execute: Execute, deadline = 1000) {
  const start = vi.fn();
  const peer = new Peer();
  spawn.mockImplementationOnce(() => {
    setImmediate(() => action(peer));
    return peer;
  });
  const result = runBundle('', 'down', 'unsandboxed', deadline, { execute, start });
  return { result, peer, start };
}

it('exchanges metadata and results, including batches, with a simulated peer', async () => {
  const writes: unknown[] = [];
  const { result, start } = simulate(peer => {
    peer.stdin.setEncoding('utf8').on('data', (text: string) => {
      writes.push(JSON.parse(text) as unknown);
      if (writes.length === 2) {
        peer.stdout.write('{"done":true,"transaction":false}\n');
        peer.finish(0);
      }
    });
    peer.stdout.write('{"start":{"transaction":false}}\n{"sql":"SELECT 1","parameters":[]}\n');
    peer.stdout.write('{"sql":"SELECT 1;SELECT 2","parameters":[]}\n');
  }, ({ sql }) => Promise.resolve(sql.includes(';') ? undefined : [{ id: 1 }]));
  await expect(result).resolves.toBe(false);
  expect(start).toHaveBeenCalledWith({ transaction: false });
  expect(writes).toEqual([{ rows: [{ id: 1 }] }, { batch: true }]);
});

it('retains trusted parent SQLSTATE instead of trusting a worker error string', async () => {
  const error = Object.assign(new Error('missing'), { code: '42P01' });
  const { result, peer } = simulate(child => {
    child.stdout.write('{"sql":"DROP TABLE absent","parameters":[]}\n');
  }, () => Promise.reject(error));
  await expect(result).rejects.toBe(error);
  expect(peer.signalCode).toBe('SIGKILL');
});

it('handles timeout, truncation, launch errors and extra messages', async () => {
  const execute = () => Promise.resolve([]);
  await expect(simulate(() => undefined, execute, 10).result).rejects.toThrow('deadline');
  await expect(simulate(child => {
    child.stderr.write('startup');
    child.stdin.emit('error', new Error('closed pipe'));
    child.emit('error', new Error('launch failure'));
    child.finish(1);
  }, execute).result).rejects.toThrow('launch failure');
  await expect(simulate(child => { child.finish(0); }, execute).result).rejects.toThrow('Sandbox worker');
  await expect(simulate(child => {
    child.stdout.write('{"done":true,"transaction":true}\n{}\n');
  }, execute).result).rejects.toThrow('after completion');
  await expect(simulate(child => { child.stdout.write('{"error":"refused","migration":true}\n'); }, execute).result)
    .rejects.toThrow('refused');
  await expect(simulate(child => { child.stdout.write('{"error":"denied"}\n'); }, execute).result)
    .rejects.toThrow('denied');
});

it('refuses invalid deadlines before using the database or launching a peer', async () => {
  const db = vi.mockObject({} as PGlite);
  for (const deadlineMs of [0, 1.5, 2147483648]) {
    expect(await runMigration(db, 'unused', 'up', { deadlineMs })).toMatchObject({ status: 'UNTESTED',
      reason: 'Invalid migration deadline' });
  }
});
