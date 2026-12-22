import { pathToFileURL } from 'node:url';
import { executeMigration } from './execute.js';
import { encode, messages, MigrationError, reason, reply, type Query } from './protocol.js';

const responses = messages(process.stdin);
async function send(query: Query) {
  process.stdout.write(encode(query));
  return reply((await responses.next()).value);
}

async function main() {
  const [, , file, direction] = process.argv;
  if (!file || (direction !== 'up' && direction !== 'down')) throw new Error('Invalid worker arguments');
  const exports: unknown = await import(pathToFileURL(file).href);
  let tail = Promise.resolve();
  const transaction = await executeMigration(exports, direction, request => {
    const result = tail.then(() => send(request));
    tail = result.then(() => undefined, () => undefined);
    return result;
  }, start => { process.stdout.write(encode({ start })); });
  await tail;
  process.stdout.write(encode({ done: true, transaction }));
}

try {
  await main();
} catch (error) {
  process.stdout.write(encode({ error: reason(error).slice(0, 8192), migration: error instanceof MigrationError }));
} finally {
  process.stdin.destroy();
}
