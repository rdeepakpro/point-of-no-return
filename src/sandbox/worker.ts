import { pathToFileURL } from 'node:url';
import { executeMigration } from './execute.js';
import { counters, encode, messages, MigrationError, reason, reply, type Query } from './protocol.js';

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
  return transaction;
}

async function terminal() {
  try {
    return encode({ done: true, transaction: await main() });
  } catch (error) {
    return encode({ error: reason(error).slice(0, 8192), migration: error instanceof MigrationError });
  }
}

try {
  const message = await terminal();
  if (process.argv[4] === '--coverage') process.stdout.write(encode({ coverage: counters() }));
  process.stdout.write(message);
} finally {
  process.stdin.destroy();
}
