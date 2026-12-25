export type QualityName = 'auto' | 'low' | 'medium' | 'high' | 'ultra';

export interface Tier {
  /** Drawing-buffer budget in megapixels. A pixel ratio alone would say nothing about cost. */
  mp: number;
  samples: number;
  particles: number;
}
export const TIERS: Record<Exclude<QualityName, 'auto'>, Tier> = {
  low: { mp: 0.62, samples: 0, particles: 0.4 },
  medium: { mp: 1.1, samples: 2, particles: 0.75 },
  high: { mp: 2.1, samples: 4, particles: 1 },
  ultra: { mp: 5.2, samples: 4, particles: 1 },
};

/**
 * Watches frame times and moves the pixel budget. It judges the slow frames, not the average,
 * because those are the ones a player feels. It backs off after each failed attempt to go up,
 * so it settles instead of hunting.
 */
export class Governor {
  mp = 1.1;
  samples = 2;
  private times: number[] = [];
  private calm = 0;
  private patience = 4;
  private lastUp = -1;
  /** Display refresh interval estimate, in ms. */
  private refresh = 16.7;

  reset(): void {
    this.times = [];
    this.calm = 0;
  }

  /** Returns true when the drawing buffer should change size. */
  sample(ms: number): boolean {
    if (ms > 250) return false;
    this.times.push(ms);
    if (this.times.length < 75) return false;
    const s = this.times.sort((a, b) => a - b);
    const p80 = s[Math.floor(s.length * 0.8)]!;
    this.refresh = Math.max(6.9, Math.min(this.refresh, s[Math.floor(s.length * 0.2)]!));
    const goal = Math.max(16.7, this.refresh);
    this.times = [];
    if (p80 > goal * 1.22) {
      this.calm = 0;
      if (this.lastUp >= 0) this.patience = Math.min(40, this.patience * 2);
      this.lastUp = -1;
      if (this.samples > 0 && p80 > goal * 1.5) this.samples = 0;
      else this.mp = Math.max(0.4, this.mp * (p80 > goal * 1.7 ? 0.66 : 0.82));
      return true;
    }
    this.calm++;
    if (this.calm < this.patience) return false;
    this.calm = 0;
    if (this.mp >= 3.4 && this.samples >= 4) return false;
    this.lastUp = 1;
    if (this.mp < 1.3) this.mp *= 1.2;
    else if (this.samples < 4) this.samples += 2;
    else this.mp *= 1.25;
    return true;
  }
}
