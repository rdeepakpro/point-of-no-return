import { readFileSync } from 'node:fs';

export interface Config {
  target: string; fork: string; upstream: string; base: string; work: string;
  identity: { name: string; email: string };
  sonar: { host: string; project: string };
  caps: { models: number; mends: number; pulls: number; wallMs: number };
  timeouts: { model: number; mend: number; command: number; scan: number; sonar: number; backoff: number };
  patrolMs: number; pollMs: number;
}
export function validate(c: Config) {
  if (c.fork.toLowerCase() === c.upstream.toLowerCase() || c.fork !== 'rdeepakpro/activepieces' ||
    c.upstream !== 'activepieces/activepieces') throw new Error('Refusing upstream or unknown repository');
  if (c.target !== 'activepieces' || c.work !== '.worktrees/' || !/^[a-f0-9]{7,40}$/.test(c.base) ||
    c.sonar.host !== 'https://sonarqube.us' || c.sonar.project !== 'rdeepakpro_activepieces') throw new Error('Invalid target');
  if (!c.identity?.name?.trim() || !/^[^@\s<>]+@users\.noreply\.github\.com$/.test(c.identity.email)) throw new Error('Invalid crew identity');
  const { models, mends, pulls, wallMs } = c.caps;
  const { model, mend, command, scan, sonar, backoff } = c.timeouts;
  for (const n of [models, mends, pulls, wallMs, model, mend, command, scan, sonar, backoff, c.patrolMs, c.pollMs]) {
    if (!Number.isSafeInteger(n) || n < 1) throw new Error('Invalid cap or interval');
  }
  return c;
}
export function config() { return validate(JSON.parse(readFileSync('crew.config.json', 'utf8')) as Config); }
export function identifier(id: string) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,149}$/.test(id)) throw new Error('Invalid identifier');
  return id;
}
