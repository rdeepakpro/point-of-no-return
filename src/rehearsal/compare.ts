import { compareCodeUnits, type Snapshot, type Table } from '../database/snapshot.js';

function structural(name: string, left: string | undefined, right: string | undefined) {
  if (!left || !right) return true;
  if (name.startsWith('enum ')) {
    const labels = (text: string) => JSON.stringify((JSON.parse(text) as string[]).sort(compareCodeUnits));
    return labels(left) !== labels(right);
  }
  const columns = (text: string) => (JSON.parse(text) as Table).columns;
  const before = columns(left);
  const after = columns(right);
  return before.length !== after.length || before.some((column, i) =>
    column.name !== after[i]?.name || column.type !== after[i]?.type);
}

type Contents = Pick<Snapshot, 'schema' | 'data'>;
export function compare(before: Contents, after: Contents) {
  const schema = [];
  const data = [];
  for (const name of new Set([...before.schema.keys(), ...after.schema.keys()])) {
    const left = before.schema.get(name);
    const right = after.schema.get(name);
    if (left !== right) schema.push({ name, before: left ?? null, after: right ?? null, structural: structural(name, left, right) });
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
