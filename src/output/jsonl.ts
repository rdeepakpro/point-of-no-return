import { open } from 'node:fs/promises';
import type { Result } from '../rehearsal/engine.js';

export async function writeResults(path: string, results: AsyncIterable<Result>) {
  const file = await open(path, 'wx', 0o600);
  let status = 0;
  try {
    for await (const result of results) {
      await file.writeFile(`${JSON.stringify(result)}\n`);
      await file.sync();
      if (result.verdict !== 'SAFE') status = 1;
    }
    return status;
  } finally {
    await file.close();
  }
}
