import type { Snapshot } from '../database/snapshot.js';

export function compare(before: Snapshot, after: Snapshot) {
  const schema = [];
  const data = [];
  for (const name of new Set([...before.schema.keys(), ...after.schema.keys()])) {
    const left = before.schema.get(name);
    const right = after.schema.get(name);
    if (left !== right) schema.push({ name, before: left ?? null, after: right ?? null });
  }
  for (const name of new Set([...before.data.keys(), ...after.data.keys()])) {
    const left = before.data.get(name) ?? [];
    const right = after.data.get(name) ?? [];
    const first = left.findIndex((row, i) => row !== right[i]);
    if (first < 0 && left.length === right.length) continue;
    const index = first < 0 ? left.length : first;
    data.push({ name, beforeCount: left.length, afterCount: right.length,
      before: left[index] ?? null, after: right[index] ?? null });
  }
  return { schema, data };
}
export type Differences = ReturnType<typeof compare>;
