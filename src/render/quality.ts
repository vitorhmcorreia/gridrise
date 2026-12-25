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
 * Watches frame times and moves the pixel budget. It counts late frames rather than averaging,
 * because those are the ones a player feels. During play it only ever steps down. Steps up wait for
 * menus, where a hitch costs nothing, and never go back to a setting that has already failed.
 */
export class Governor {
  mp = 1.1;
  samples = 2;
  private times: number[] = [];
  private calm = 0;
  /** Cost of the cheapest setting that was too slow. */
  private ceiling = Infinity;
  /** Display refresh interval estimate, in ms. */
  private refresh = 16.7;

  /** Begin from where an earlier visit settled. */
  restore(at: { mp: number; samples: number } | null): void {
    if (at) Object.assign(this, { mp: at.mp, samples: at.samples });
  }

  reset(): void {
    this.times = [];
    this.calm = 0;
  }

  private static cost(mp: number, samples: number): number {
    return mp * (1 + samples * 0.12);
  }

  /** Returns true when the drawing buffer should change size. */
  sample(ms: number, canClimb: boolean): boolean {
    if (ms > 250) return false;
    this.times.push(ms);
    if (this.times.length < 90) return false;
    const s = this.times.sort((a, b) => a - b);
    this.refresh = Math.max(6.9, Math.min(this.refresh, s[Math.floor(s.length * 0.2)]!));
    const goal = Math.max(16.7, this.refresh);
    const late = s.filter((t) => t > goal * 1.3).length / s.length;
    this.times = [];
    if (late > 0.08) {
      this.calm = 0;
      this.ceiling = Math.min(this.ceiling, Governor.cost(this.mp, this.samples));
      if (this.mp > 0.95) this.mp = Math.max(0.9, this.mp * (late > 0.5 ? 0.66 : 0.82));
      else if (this.samples > 0) this.samples -= 2;
      else if (this.mp > 0.4) this.mp = Math.max(0.4, this.mp * 0.8);
      else return false;
      return true;
    }
    if (!canClimb || late > 0.02 || ++this.calm < 2) return false;
    this.calm = 0;
    let { mp, samples } = this;
    if (samples < 2) samples = 2;
    else if (mp < 1.7) mp *= 1.2;
    else if (samples < 4) samples = 4;
    else if (mp < 3.4) mp *= 1.25;
    else return false;
    // Leave some room below what failed, since play is heavier than a menu.
    if (Governor.cost(mp, samples) > this.ceiling * 0.88) return false;
    Object.assign(this, { mp, samples });
    return true;
  }
}
