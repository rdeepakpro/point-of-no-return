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

function simulate(action: (peer: Peer) => void, execute: Execute, deadline = 1000, collect?: (value: unknown) => void) {
  const start = vi.fn();
  const peer = new Peer();
  spawn.mockImplementationOnce(() => {
    setImmediate(() => action(peer));
    return peer;
  });
  const result = runBundle('', 'down', 'unsandboxed', deadline, { execute, start, collect });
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

it('requires one coverage frame immediately before completion', async () => {
  const coverage = '{"coverage":{"file":{}}}\n', done = '{"done":true,"transaction":true}\n';
  const collect = vi.fn();
  function send(text: string) {
    return simulate(peer => { peer.stdout.write(text); peer.finish(0); }, () => Promise.resolve([]), 1000, collect).result;
  }
  for (const invalid of [done, coverage + coverage + done, coverage + done + coverage,
    coverage + '{"start":{"transaction":true}}\n' + done, '{"coverage":{},"done":true}\n']) {
    await expect(send(invalid)).rejects.toThrow(/coverage|completion/);
  }
  expect(collect).not.toHaveBeenCalled();
  await expect(send(coverage + done)).resolves.toBe(true);
  await expect(send(coverage + '{"error":"failed","migration":true}\n')).rejects.toThrow('failed');
  expect(collect).toHaveBeenCalledTimes(2);
  expect(collect).toHaveBeenCalledWith({ file: {} });
});

it('collects after a query error without replacing the trusted SQLSTATE', async () => {
  const failure = Object.assign(new Error('missing'), { code: '42P01' });
  const collect = vi.fn();
  const { result } = simulate(peer => {
    peer.stdin.once('data', () => {
      peer.stdout.write('{"coverage":{}}\n{"error":"other"}\n');
      peer.finish(0);
    });
    peer.stdout.write('{"sql":"DROP TABLE absent","parameters":[]}\n');
  }, () => Promise.reject(failure), 1000, collect);
  await expect(result).rejects.toBe(failure);
  expect(collect).toHaveBeenCalledOnce();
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
