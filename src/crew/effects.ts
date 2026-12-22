import type { Events } from './events.js';
import { append, lines } from './storage.js';

interface Effect { key: string; stage: 'intent' | 'done'; result?: unknown }
export class Effects {
  private readonly path: string;
  private readonly entries = new Map<string, Effect>();
  constructor(readonly log: Events) {
    this.path = log.dir + '/effects.jsonl';
    for (const row of lines<Effect>(this.path, tail => {
      append(log.dir + '/torn.log', tail);
      log.emit('torn', { journal: true });
    })) this.entries.set(row.key, row);
  }
  private save(effect: Effect) {
    append(this.path, JSON.stringify(effect));
    this.entries.set(effect.key, effect);
  }
  async run<T>(key: string, perform: () => Promise<T>, reconcile?: () => Promise<T | undefined>): Promise<T> {
    const saved = this.entries.get(key);
    if (saved?.stage === 'done') {
      this.log.emit('skipped', {}, key);
      return structuredClone(saved.result as T);
    }
    if (!saved) this.save({ key, stage: 'intent' });
    const existing = await reconcile?.();
    if (saved || existing !== undefined) this.log.emit(existing === undefined ? 'repeat' : 'reconciled', {}, key);
    const result = existing ?? await perform();
    this.save({ key, stage: 'done', result });
    return result;
  }
}
