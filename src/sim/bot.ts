import { Rng } from '../core/rng';
import { BOLD, STEP, type Sim } from './sim';
import { Cell, type Axis } from './types';

export interface BotOptions {
  /** Candidate cuts tried per decision. */
  tries: number;
  /** Aim error in cells and reaction delay in seconds: 0 and 0 is a perfect player. */
  jitter: number;
  delay: number;
  /** Smallest gain (fraction of the arena) worth taking; falls as the bot waits. */
  greed: number;
  /** Extra futures each cut must survive, with late and misplaced clicks. 0 trusts the first. */
  margin?: number;
  /** Start with six of the smallest cuts there are. */
  small?: boolean;
}
export const PERFECT: BotOptions = { tries: 36, jitter: 0, delay: 0, greed: 0.12 };
export const HUMAN: BotOptions = { tries: 14, jitter: 0.8, delay: 0.22, greed: 0.1 };

/** Someone who has played a while: human hands, but only takes cuts with room for error. */
export const CAREFUL: BotOptions = { tries: 14, jitter: 0.7, delay: 0.2, greed: 0.1, margin: 3 };

/** Someone gaming the score: a row of slivers first, then normal play. It must never pay better. */
export const FARMER: BotOptions = { ...PERFECT, small: true };

export interface Aim {
  normal: Axis;
  x: number;
  y: number;
  z: number;
  value: number;
}

/**
 * Plays by imagining: it copies the simulation, tries a cut in the copy, and keeps the best
 * one that survives. Used for attract mode and to check that every level can be won.
 */
export class Bot {
  private rng: Rng;
  private wait = 0;
  private pending: { aim: Aim; in: number } | null = null;
  constructor(seed: number, readonly opt: BotOptions = PERFECT) {
    this.rng = new Rng(seed);
  }

  choose(sim: Sim): Aim | null {
    let best: Aim | null = null;
    const axes: Axis[] = sim.flat ? [0, 1] : [0, 1, 2];
    for (let k = 0; k < this.opt.tries; k++) {
      const x = this.rng.int(sim.w);
      const y = this.rng.int(sim.h);
      const z = this.rng.int(sim.d);
      const normal = this.rng.pick(axes);
      if (sim.canCut(x, y, z)) continue;
      const s = sim.clone();
      s.startCut(normal, x, y, z);
      const hits = s.hits + (sim.shield - s.shield);
      let guard = 0;
      while (s.cut && s.status === 'play' && guard++ < 260) s.step(STEP * 2);
      if (s.hits > hits || s.status === 'lost' || s.shield < sim.shield) continue;
      const gain = s.pct - sim.pct;
      if (this.opt.small && sim.cuts < 6 && gain > BOLD) continue;
      const value = this.opt.small && sim.cuts < 6 ? 0.5 - gain : s.pct - sim.pct + 0.06 * Math.max(0, s.regions - sim.regions) + (s.status === 'won' ? 0.2 : 0);
      if (best && value <= best.value) continue;
      if (this.opt.margin && !this.robust(sim, normal, x, y, z)) continue;
      best = { normal, x, y, z, value };
    }
    return best;
  }

  /** Would the cut also survive being made a little late, or a cell off? */
  private robust(sim: Sim, normal: Axis, x: number, y: number, z: number): boolean {
    for (let k = 0; k < this.opt.margin!; k++) {
      const s = sim.clone();
      const late = this.opt.delay * (0.5 + k * 0.5);
      for (let t = 0; t < late; t += STEP * 2) s.step(STEP * 2);
      const q = [x, y, z].map((v, a) => Math.max(0, Math.min(s.dim(a as Axis) - 1, v + ((k + a) % 3) - 1))) as [number, number, number];
      if (s.startCut(normal, ...q)) return false;
      const { hits } = s;
      let guard = 0;
      while (s.cut && s.status === 'play' && guard++ < 260) s.step(STEP * 2);
      if (s.hits > hits) return false;
    }
    return true;
  }

  /** Call regularly. Returns the cut to make now, if any. */
  think(sim: Sim, dt: number): Aim | null {
    if (sim.cut || sim.status !== 'play') {
      this.pending = null;
      this.wait = 0;
      return null;
    }
    if (this.pending) {
      this.pending.in -= dt;
      if (this.pending.in > 0) return null;
      const { aim } = this.pending;
      this.pending = null;
      const j = this.opt.jitter;
      const off = (n: number, v: number) => Math.max(0, Math.min(n - 1, Math.round(v + this.rng.range(-j, j))));
      const out = { ...aim, x: off(sim.w, aim.x), y: off(sim.h, aim.y), z: off(sim.d, aim.z) };
      return sim.cells[sim.idx(out.x, out.y, out.z)] === Cell.Open ? out : null;
    }
    this.wait += dt;
    const aim = this.choose(sim);
    if (!aim) return null;
    const need = Math.min(this.opt.greed, (sim.cfg.target - sim.pct) * 0.4) * Math.max(0.05, 1 - this.wait / 4);
    if (aim.value < need) return null;
    if (this.opt.delay === 0) return aim;
    this.pending = { aim, in: this.opt.delay };
    return null;
  }
}
