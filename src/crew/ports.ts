import type { Outcome, Recovery, Verdict } from '../rehearsal/verdict.js';
import type { Config } from './config.js';
import type { Effects } from './effects.js';
import type { Events } from './events.js';
import type { Execute } from './process.js';

export interface Evidence {
  verdict: Verdict; detail: string; released: boolean;
  recovery?: Recovery;
  modes?: { seeded: Outcome; empty: Outcome };
}
export interface Item { name: string; file: string; timestamp: number; base: string; before: Evidence }
export interface Change { files: string[]; before: string; after: string }
export interface Job extends Item {
  attempt: number; branch: string; reason: string; loss: string; feedback: string;
  change?: Change; after?: Evidence; sha?: string; pr?: number; opened?: number; merged?: string;
  outcome?: string;
}
export interface Checkout {
  source(item: Item): Promise<string>;
  prepare(job: Job): Promise<string>;
  changes(job: Job): Promise<Change>;
  candidate(job: Job): Promise<string>;
  committed(job: Job, key: string): Promise<string | undefined>;
  commit(job: Job): Promise<string>;
  remote(branch: string): Promise<string>;
  push(branch: string, sha: string, job: Job): Promise<boolean>;
  upstream(): Promise<string>;
}
export interface Pull { number: number; head: string; state: string; merged?: string }
export interface GitHub {
  find(branch: string): Promise<Pull | undefined>;
  open(branch: string, body: string): Promise<number>;
  update(pr: number, body: string): Promise<void>;
  merge(pr: number, sha: string): Promise<string>;
}
export type Sonar = (pr: number) => Promise<{ sha: string; status: string; issues: string; conditions?: string; coverageOnly?: boolean }>;
export interface Rehearsal {
  scan(base: string, previous: string): Promise<Item[]>;
  one(item: Item, ref: string): Promise<Evidence>;
}
export interface Crew {
  config: Config; log: Events; effects: Effects; git: Checkout; github: GitHub; sonar: Sonar;
  exec: Execute; engine: Rehearsal; dry: boolean; signal: AbortSignal;
}
export const keyOf = (job: Job, action: string) => `${job.name}:${job.attempt}:${action}`;
export class Halt extends Error {
  constructor(readonly kind: string, readonly retryAt = 0) { super(kind); }
}
