import type { Parameter } from '../sandbox/protocol.js';

function invalid(): never {
  throw new Error('Invalid query or unsupported parameters');
}

function validate(value: unknown, ancestors: Set<object>) {
  if (value == null || typeof value === 'boolean' || typeof value === 'string' ||
      (typeof value === 'number' && Number.isFinite(value)) || Buffer.isBuffer(value)) return;
  if (value instanceof Date && Number.isFinite(value.getTime())) return;
  if (typeof value !== 'object' || ancestors.has(value)) invalid();
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== null && Object.getPrototypeOf(value) !== Object.prototype) invalid();
  ancestors.add(value);
  for (const child of Object.values(value)) validate(child, ancestors);
  ancestors.delete(value);
}

function prepare(value: unknown): Parameter {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return `\\x${value.toString('hex')}`;
  if (Array.isArray(value)) {
    const cells = Array.from(value, (item: unknown) => {
      const cell = prepare(item);
      if (cell === null) return 'NULL';
      if (Array.isArray(item)) return String(cell);
      return `"${String(cell).replace(/["\\]/g, '\\$&')}"`;
    });
    return `{${cells.join(',')}}`;
  }
  if (typeof value === 'object') return JSON.stringify(value);
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  return invalid();
}

// Only the child accepts rich values. The wire protocol still requires scalars.
export function parametersForWire(values: unknown) {
  if (!Array.isArray(values) || values.length > 65535) invalid();
  validate(values, new Set());
  return Array.from(values, prepare);
}
