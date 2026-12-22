import type { Loss, Outcome, Recovery } from '../rehearsal/verdict.js';
import type { Job } from './ports.js';

export function losses(lost: Loss[]) {
  return lost.map(({ table, columns, rows }) => {
    const name = table.replace(/^public\./, '');
    if (columns) return `${name}.${columns.join(', ')} stays lost in ${rows} ${rows === 1 ? 'row' : 'rows'}`;
    return rows === 1 ? `1 row of ${name} stays lost` : `${rows} rows of ${name} stay lost`;
  }).join('; ');
}

export function combine(modes: Outcome[]): Recovery {
  const proofs = modes.map(mode => mode.recovery);
  if (proofs.some(p => !p || p.kind === 'none')) return { kind: 'none', lost: [] };
  // Modes are independent observations, not two sets of lost production rows.
  const observed = new Map<string, Loss>();
  for (const loss of proofs.flatMap(p => p.lost)) {
    const key = JSON.stringify([loss.table, loss.columns]);
    if ((observed.get(key)?.rows ?? -1) < loss.rows) observed.set(key, loss);
  }
  return { kind: proofs.every(p => p.kind === 'full') ? 'full' : 'partial', lost: [...observed.values()] };
}

export function explain(mode: Outcome, proof: Recovery) {
  if (mode.failure) return `${mode.failure.phase} failed: ${mode.failure.message}`;
  if (mode.irreversible) return mode.irreversible;
  if (proof.lost.length) return losses(proof.lost);
  const schema = mode.down?.schema[0], data = mode.down?.data[0];
  if (schema) return `down did not restore the schema of ${schema.name}`;
  if (data) return `down changed ${data.name} (${data.beforeCount} rows before, ${data.afterCount} after)`;
  return mode.verdict === 'SAFE' ? 'Schema and data restored' : 'Recovery not proved';
}

export function repair(job: Job) {
  const { after } = job;
  if (after?.verdict === 'SAFE' && after.recovery?.kind !== 'none') return 'full';
  if (job.before.verdict === 'BROKEN' && after?.verdict === 'LOSSY' &&
      after.recovery?.kind === 'partial' && after.recovery.lost.length) return 'partial';
  return 'none';
}
