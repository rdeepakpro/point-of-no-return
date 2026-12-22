import { Readable } from 'node:stream';
import { expect, it } from 'vitest';
import { launch } from '../../src/sandbox/launch.js';
import { encode, messages, reply, request } from '../../src/sandbox/protocol.js';

it('fails closed on platforms without a network wrapper', () => {
  expect(() => launch('worker', 'bundle', 'up', 'blocked', 'win32')).toThrow('refusing');
  const linux = launch('worker', 'bundle', 'up', 'blocked', 'linux');
  expect(linux.args).toContain('--net');
  const mac = launch('worker', 'bundle', 'up', 'blocked', 'darwin');
  expect(mac.args).toContain('(version 1)(allow default)(deny network*)');
  expect(mac.args).toContain('--permission');
  expect(mac.args.filter(arg => arg.startsWith('--allow'))).toEqual([
    '--allow-fs-read=worker', '--allow-fs-read=bundle',
  ]);
});

it('handles fragmented and coalesced messages', async () => {
  const stream = Readable.from(['{"sql":"SELECT 1",', '"parameters":[]}\n{"done":true,"transaction":false}\n']);
  const received = [];
  for await (const value of messages(stream)) received.push(request(value));
  expect(received).toEqual([{ sql: 'SELECT 1', parameters: [] }, { done: true, transaction: false }]);
});

it('rejects malformed and oversized traffic in both directions', async () => {
  expect(() => request({ sql: 4, parameters: [] })).toThrow('Invalid query');
  expect(() => request({ sql: 'select $1', parameters: [{}] })).toThrow('unsupported parameters');
  expect(() => reply({ rows: [null] })).toThrow('Invalid database response');
  expect(() => reply({ error: 'SQL failed' })).toThrow('SQL failed');
  const large = 'x'.repeat(1024 * 1024 + 1);
  expect(() => encode({ rows: [{ large }] })).toThrow('exceeds');
  await expect(messages(Readable.from([large])).next()).rejects.toThrow('exceeds');
  await expect(messages(Readable.from(['{}'])).next()).rejects.toThrow('Truncated');
});
