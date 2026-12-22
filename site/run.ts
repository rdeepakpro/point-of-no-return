export type Verdict = 'SAFE' | 'BROKEN' | 'LOSSY' | 'DRIFT' | 'UNTESTED' | 'POINT_OF_NO_RETURN';
export type Look = Verdict | 'full' | 'partial';
export interface StepInfo { name: string; id: string; verdict: Verdict; released: boolean; detail: string }
export interface Beat { t: number; kind: string; step?: number; repair?: 'full' | 'partial'; note?: string; pr?: number; status?: string }
export interface Run {
  started: string; seconds: number; scanned: number; finished: boolean; events: number; head: string;
  steps: StepInfo[]; beats: Beat[];
}

export const colors: Record<Look, string> = {
  SAFE: '#ffffff', BROKEN: '#f0301d', LOSSY: '#ff9d8b', DRIFT: '#1a1a1a', UNTESTED: '#7f9fca',
  POINT_OF_NO_RETURN: '#000000', full: '#ffb21e', partial: '#ffb21e',
};
export const meaning: Record<Look, [string, string]> = {
  SAFE: ['Solid', 'The rollback ran and put everything back.'],
  BROKEN: ['Missing', 'The rollback crashed, or left the wrong tables behind.'],
  LOSSY: ['Bitten', 'The rollback runs, but some data never comes back.'],
  DRIFT: ['Tilted', 'The data survives, but the database ends up a different shape.'],
  UNTESTED: ['In formwork', 'It could not be rehearsed, so nobody should trust it yet.'],
  POINT_OF_NO_RETURN: ['One-way door', 'Going forward destroys data that no rollback can restore.'],
  full: ['Brass', 'Repaired overnight. The rollback now restores everything.'],
  partial: ['Brass with a gap', 'Repaired overnight. It works again, but rows deleted by the original change stay lost.'],
};

const assemble = 9;
export class Replay {
  readonly length: number;
  private readonly pace: number;
  constructor(readonly run: Run) {
    this.pace = Math.min(2.2, Math.max(0.3, 130 / Math.max(1, run.beats.length)));
    this.length = assemble + 1 + run.beats.length * this.pace + 2;
  }
  /** How many steps, from the oldest up, have been rehearsed at this playhead. */
  revealed(at: number) {
    const share = Math.min(1, Math.max(0, at / assemble));
    return Math.round(this.run.steps.length * share * share * (3 - 2 * share));
  }
  beat(at: number) { return Math.min(this.run.beats.length - 1, Math.floor((at - assemble - 1) / this.pace)); }
  startOf(beat: number) { return assemble + 1 + beat * this.pace + 0.01; }
  looks(beat: number): Look[] {
    const looks: Look[] = this.run.steps.map(s => s.verdict);
    for (const b of this.run.beats.slice(0, beat + 1)) {
      if (b.kind === 'merged' && b.step !== undefined && b.repair) looks[b.step] = b.repair;
    }
    return looks;
  }
  seconds(at: number) {
    if (at < assemble) return this.run.scanned * at / assemble;
    const i = this.beat(at);
    const now = this.run.beats[i]?.t ?? this.run.scanned;
    const next = this.run.beats[i + 1]?.t ?? this.run.seconds;
    const part = i < 0 ? at - assemble : (at - assemble - 1 - i * this.pace) / this.pace;
    return now + (next - now) * Math.min(1, Math.max(0, part));
  }
}
