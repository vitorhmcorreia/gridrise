import { Rng } from '../core/rng';
import {
  Cell,
  type Axis,
  type Ball,
  type BallKind,
  type Cut,
  type CutHalf,
  type LevelBonus,
  type LevelConfig,
  type Pickup,
  type Room,
  type SimEvent,
} from './types';

export const STEP = 1 / 120;
export const MAX_BALLS = 16;
export const MAX_MULT = 5;

const NEAR = 0.6;
const EPS = 1e-4;
export const FLICKER_LIT = 2.3;
export const FLICKER_DARK = 1.3;
const SURGE_GAIN = 1.09;
const SURGE_MAX = 1.9;
const HUNTER_TURN = 2.6;
const SLICK = 2;
const WELL_PULL = 2.4;
/** Part of its normal speed at which a wall grows through a lit firewall. */
const GATE_DRAG = 0.4;
const WELL_REACH = 6.5;
const WELL_POINTS = 1500;
/** Captures smaller than this share of the arena score, but don't raise the multiplier. */
export const BOLD = 0.06;
export const FREEZE_TIME = 5;
export const OVERCLOCK_TIME = 9;

const RADIUS: Record<BallKind, number> = {
  ion: 0.46,
  surge: 0.42,
  flicker: 0.46,
  heavy: 0.95,
  hunter: 0.46,
  splitter: 0.5,
};
const SPEED: Record<BallKind, number> = {
  ion: 1,
  surge: 0.8,
  flicker: 1,
  heavy: 0.62,
  hunter: 0.86,
  splitter: 0.95,
};

/**
 * The whole game rule set, for both arenas. It is pure data in and data out: no DOM, no clock,
 * no Math.random. A flat arena is simply a volume that is one cell deep.
 */
export class Sim {
  readonly w: number;
  readonly h: number;
  readonly d: number;
  readonly flat: boolean;
  cells: Uint8Array;
  balls: Ball[] = [];
  cut: Cut | null = null;
  pickups: Pickup[] = [];
  freeze = 0;
  overclock = 0;
  shield = 0;
  timeLeft: number;
  elapsed = 0;
  lives: number;
  hits = 0;
  cuts = 0;
  score = 0;
  mult = 1;
  captured = 0;
  total = 0;
  regions = 1;
  status: 'play' | 'won' | 'lost' = 'play';
  events: SimEvent[] = [];
  private rng: Rng;
  private nextId = 1;
  private pickupClock: number;
  /** Per cell: 0, or the number of the gate that covers it. Null when the level has none. */
  private gateOf: Uint8Array | null = null;
  private slickOf: Uint8Array | null = null;
  /** Which gates are lit now. */
  lit: boolean[] = [];
  /** Which gravity wells still pull. */
  pulling: boolean[] = [];
  /** Scratch space for flood fills, shared by all of them. */
  private mark: Int32Array;
  private stack: Int32Array;
  /** Region id of each open cell after the last flood (0 = none). */
  region: Int32Array;

  /** Steps taken, and every cut made with the step it was made at. Together they are the whole game. */
  ticks = 0;
  readonly log: number[] = [];

  constructor(readonly cfg: LevelConfig, init = true) {
    this.w = cfg.w;
    this.h = cfg.h;
    this.d = cfg.d;
    this.flat = cfg.d === 1;
    const n = cfg.w * cfg.h * cfg.d;
    this.cells = new Uint8Array(n);
    this.mark = new Int32Array(n);
    this.stack = new Int32Array(n);
    this.region = new Int32Array(n);
    this.timeLeft = cfg.time;
    this.lives = cfg.lives;
    this.rng = new Rng(cfg.seed);
    this.pickupClock = (cfg.pickupEvery ?? 12) * 0.55;
    const cover = (rects: readonly (readonly number[])[], value: (k: number) => number) => {
      const map = new Uint8Array(n);
      rects.forEach(([x, y, rw, rh], k) => {
        for (let j = y!; j < y! + rh!; j++) for (let i = x!; i < x! + rw!; i++) map[this.idx(i, j, 0)] = value(k);
      });
      return map;
    };
    if (cfg.gates) this.gateOf = cover(cfg.gates.map((g) => g.r), (k) => k + 1);
    if (cfg.slick) this.slickOf = cover(cfg.slick, () => 1);
    this.lit = (cfg.gates ?? []).map((_, k) => this.isLit(k));
    this.pulling = (cfg.wells ?? []).map(() => true);
    if (!init) return;
    for (const [x, y, bw, bh] of cfg.blocks ?? []) {
      for (let j = y; j < y + bh; j++) for (let i = x; i < x + bw; i++) this.cells[this.idx(i, j, 0)] = Cell.Block;
    }
    this.total = this.cells.reduce((a, c) => a + (c === Cell.Open ? 1 : 0), 0);
    cfg.balls.forEach((k) => this.spawnBall(k));
    this.flood();
  }

  idx(x: number, y: number, z: number): number {
    return x + this.w * (y + this.h * z);
  }
  xyz(i: number): [number, number, number] {
    const x = i % this.w;
    const y = Math.floor(i / this.w) % this.h;
    return [x, y, Math.floor(i / (this.w * this.h))];
  }
  get pct(): number {
    return this.total ? this.captured / this.total : 0;
  }
  dim(a: Axis): number {
    return a === 0 ? this.w : a === 1 ? this.h : this.d;
  }

  /** Rebuild a game from its cuts. The rules hold no chance and no clock, so it comes out identical. */
  static replay(cfg: LevelConfig, log: readonly number[], ticks: number): Sim {
    const s = new Sim(cfg);
    let k = 0;
    for (;;) {
      for (; k < log.length && log[k]! <= s.ticks; k += 5) s.startCut(log[k + 1] as Axis, log[k + 2]!, log[k + 3]!, log[k + 4]!);
      if (s.ticks >= ticks) return s;
      s.step();
    }
  }

  clone(): Sim {
    const s = new Sim(this.cfg, false);
    s.cells = this.cells.slice();
    s.region = this.region.slice();
    s.balls = this.balls.map((b) => ({ ...b, p: [...b.p], v: [...b.v] }));
    s.cut = this.cut && {
      ...this.cut,
      origin: [...this.cut.origin],
      halves: this.cut.halves.map((h) => ({ ...h })),
    };
    s.pickups = this.pickups.map((p) => ({ ...p }));
    s.freeze = this.freeze;
    s.overclock = this.overclock;
    s.shield = this.shield;
    s.timeLeft = this.timeLeft;
    s.elapsed = this.elapsed;
    s.lives = this.lives;
    s.hits = this.hits;
    s.cuts = this.cuts;
    s.score = this.score;
    s.mult = this.mult;
    s.captured = this.captured;
    s.total = this.total;
    s.regions = this.regions;
    s.status = this.status;
    s.nextId = this.nextId;
    s.pickupClock = this.pickupClock;
    s.rng = new Rng(this.rng.state);
    s.lit = [...this.lit];
    s.pulling = [...this.pulling];
    return s;
  }

  drain(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  // ---------------------------------------------------------------- balls

  private spawnBall(kind: BallKind): void {
    const r = RADIUS[kind];
    const speed = this.cfg.speed * SPEED[kind];
    for (let tries = 0; tries < 500; tries++) {
      const p: [number, number, number] = [
        this.rng.range(r + 0.5, this.w - r - 0.5),
        this.rng.range(r + 0.5, this.h - r - 0.5),
        this.flat ? 0.5 : this.rng.range(r + 0.5, this.d - r - 0.5),
      ];
      if (this.overlaps(p, r, Cell.Block)) continue;
      if (this.gateOf && this.find(p, r, (_, i) => this.gateOf![i]! > 0) >= 0) continue;
      if (this.cfg.wells?.some((q) => dist(p, q) < 4)) continue;
      const clear = this.balls.every((b) => dist(b.p, p) > b.r + r + (tries < 250 ? 4 : 0.2));
      if (!clear) continue;
      this.balls.push({
        id: this.nextId++,
        kind,
        r,
        p,
        v: [speed * this.rng.sign(), speed * this.rng.sign(), this.flat ? 0 : speed * this.rng.sign()],
        speed,
        boost: 1,
        phase: this.rng.range(0, FLICKER_LIT),
        dark: false,
      });
      return;
    }
    throw new Error(`no room to place a ${kind}`);
  }

  /** Does the box around `p` touch a cell in the given state? */
  private overlaps(p: readonly number[], r: number, state: number): boolean {
    return this.find(p, r, (c) => c === state) >= 0;
  }

  private find(p: readonly number[], r: number, test: (c: number, i: number) => boolean): number {
    const x0 = Math.max(0, Math.floor(p[0]! - r + EPS));
    const x1 = Math.min(this.w - 1, Math.floor(p[0]! + r - EPS));
    const y0 = Math.max(0, Math.floor(p[1]! - r + EPS));
    const y1 = Math.min(this.h - 1, Math.floor(p[1]! + r - EPS));
    const z0 = this.flat ? 0 : Math.max(0, Math.floor(p[2]! - r + EPS));
    const z1 = this.flat ? 0 : Math.min(this.d - 1, Math.floor(p[2]! + r - EPS));
    for (let z = z0; z <= z1; z++)
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const i = this.idx(x, y, z);
          if (test(this.cells[i]!, i)) return i;
        }
    return -1;
  }

  private isLit(k: number): boolean {
    const g = this.cfg.gates![k]!;
    return (this.elapsed + (g.shift ?? 0)) % (g.on + g.off) < g.on;
  }

  private stepGates(): void {
    for (let k = 0; k < this.lit.length; k++) {
      const lit = this.isLit(k);
      if (lit === this.lit[k]) continue;
      this.lit[k] = lit;
      this.events.push({ t: 'gate', gate: k, lit });
    }
  }

  /** Bend a ball's path towards a point without changing its speed. */
  private steer(b: Ball, goal: readonly number[], rate: number, dt: number): void {
    const away = dist(b.p, goal);
    if (away < 0.2) return;
    const n = this.flat ? 2 : 3;
    const mag = b.speed * Math.sqrt(n);
    let len = 0;
    for (let a = 0; a < n; a++) {
      b.v[a]! += ((goal[a]! - b.p[a]!) / away) * mag * rate * dt;
      len += b.v[a]! ** 2;
    }
    len = Math.sqrt(len) || 1;
    for (let a = 0; a < n; a++) {
      b.v[a]! *= mag / len;
      // Keep every axis moving, so a ball can't settle into a dull straight line.
      const min = mag * 0.22;
      if (Math.abs(b.v[a]!) < min) b.v[a] = min * (Math.sign(b.v[a]!) || 1);
    }
  }

  private moveBall(b: Ball, dt: number): void {
    const axes = this.flat ? 2 : 3;
    const { gateOf, slickOf } = this;
    if (slickOf?.[this.idx(Math.floor(b.p[0]), Math.floor(b.p[1]), 0)]) dt *= SLICK;
    // A gate that lights up around a ball lets that ball leave.
    let inside = 0;
    if (gateOf) this.find(b.p, b.r, (_, i) => ((inside |= gateOf[i] ? 1 << gateOf[i]! : 0), false));
    const solid = (c: number, i: number) => c >= Cell.Wall || (!!gateOf?.[i] && this.lit[gateOf[i]! - 1]! && !(inside & (1 << gateOf[i]!)));
    for (let a = 0 as Axis; a < axes; a++) {
      const from = b.p[a];
      const step = b.v[a] * b.boost * dt;
      let to = from + step;
      const size = this.dim(a);
      let blocked = false;
      if (to - b.r < 0) {
        to = b.r;
        blocked = true;
      } else if (to + b.r > size) {
        to = size - b.r;
        blocked = true;
      } else {
        b.p[a] = to;
        const hit = this.find(b.p, b.r, solid);
        if (hit >= 0) {
          const c = this.xyz(hit)[a];
          to = step > 0 ? c - b.r : c + 1 + b.r;
          // Never let the correction push a ball further than it came.
          if (Math.abs(to - from) > Math.abs(step) + 0.05) to = from;
          blocked = true;
        }
      }
      b.p[a] = to;
      if (!blocked) continue;
      const dir = Math.sign(step) || 1;
      b.v[a] = -dir * Math.abs(b.v[a]);
      if (b.kind === 'surge') b.boost = Math.min(SURGE_MAX, b.boost * SURGE_GAIN);
      const at: [number, number, number] = [...b.p];
      at[a] += dir * b.r;
      this.events.push({ t: 'bounce', ball: b.id, kind: b.kind, p: at, axis: a, dir });
    }
  }

  private steerHunter(b: Ball, dt: number): void {
    const cut = this.cut;
    if (!cut) return;
    let best = Infinity;
    let goal: number[] | null = null;
    for (const h of cut.halves) {
      if (h.state !== 'growing') continue;
      for (let k = 0; k < h.grown; k++) {
        const c = this.xyz(h.cells[k]!);
        const q = [c[0] + 0.5, c[1] + 0.5, c[2] + 0.5];
        const dd = dist(b.p, q);
        if (dd < best) {
          best = dd;
          goal = q;
        }
      }
    }
    if (goal) this.steer(b, goal, HUNTER_TURN, dt);
  }

  private collideBalls(): void {
    const n = this.flat ? 2 : 3;
    for (let i = 0; i < this.balls.length; i++)
      for (let j = i + 1; j < this.balls.length; j++) {
        const a = this.balls[i]!;
        const b = this.balls[j]!;
        if (dist(a.p, b.p) >= a.r + b.r) continue;
        let axis = 0;
        for (let k = 1; k < n; k++) if (Math.abs(a.p[k]! - b.p[k]!) > Math.abs(a.p[axis]! - b.p[axis]!)) axis = k;
        const s = a.p[axis]! >= b.p[axis]! ? 1 : -1;
        const closing = (a.v[axis]! - b.v[axis]!) * s < 0;
        a.v[axis] = Math.abs(a.v[axis]!) * s;
        b.v[axis] = -Math.abs(b.v[axis]!) * s;
        if (closing)
          this.events.push({
            t: 'clack',
            p: [(a.p[0] + b.p[0]) / 2, (a.p[1] + b.p[1]) / 2, (a.p[2] + b.p[2]) / 2],
          });
      }
  }

  // ---------------------------------------------------------------- cuts

  /** Can a wall start here? Returns the reason it can't, or null. */
  canCut(x: number, y: number, z: number): 'busy' | 'solid' | 'ball' | null {
    if (this.status !== 'play' || this.cut) return 'busy';
    if (x < 0 || y < 0 || z < 0 || x >= this.w || y >= this.h || z >= this.d) return 'solid';
    if (this.cells[this.idx(x, y, z)] !== Cell.Open) return 'solid';
    for (const b of this.balls) {
      if (b.dark) continue;
      const dz = this.flat ? 0 : Math.abs(b.p[2] - z - 0.5);
      if (Math.abs(b.p[0] - x - 0.5) < b.r + 0.5 && Math.abs(b.p[1] - y - 0.5) < b.r + 0.5 && dz < b.r + 0.5) return 'ball';
    }
    return null;
  }

  /** Cells a wall from here would cover, split into halves. Also used for the aim preview. */
  plan(normal: Axis, x: number, y: number, z: number): CutHalf[] {
    const origin = this.idx(x, y, z);
    const inPlane = ([0, 1, 2] as Axis[]).filter((a) => a !== normal && this.dim(a) > 1);
    const split = inPlane[0]!;
    // Flat walls are two independent halves, as in the original. In a volume the sheet is
    // one piece, so that every region stays a clean box that can be read at a glance.
    const make = (cells: number[], di: number[]): CutHalf => ({
      cells,
      dist: di,
      grown: 0,
      reach: 0,
      maxDist: di[di.length - 1] ?? 0,
      state: 'growing',
      near: false,
    });
    const strides = [1, this.w, this.w * this.h];
    const o = [x, y, z][split]!;
    const queue = [origin];
    const dists = [0];
    this.mark.fill(0);
    this.mark[origin] = 1;
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q]!;
      const c = this.xyz(i);
      for (const a of inPlane)
        for (const s of [-1, 1]) {
          const k = c[a] + s;
          if (k < 0 || k >= this.dim(a)) continue;
          const j = i + s * strides[a]!;
          if (this.mark[j] || this.cells[j] !== Cell.Open) continue;
          this.mark[j] = 1;
          queue.push(j);
          dists.push(dists[q]! + 1);
        }
    }
    if (!this.flat) return [make(queue, dists)];
    const lo: [number[], number[]] = [[], []];
    const hi: [number[], number[]] = [[], []];
    queue.forEach((i, q) => {
      const side = this.xyz(i)[split] < o ? lo : hi;
      side[0].push(i);
      side[1].push(dists[q]!);
    });
    return [lo, hi].filter((s) => s[0].length).map((s) => make(s[0], s[1]));
  }

  startCut(normal: Axis, x: number, y: number, z: number): 'busy' | 'solid' | 'ball' | null {
    const no = this.canCut(x, y, z);
    if (no) return no;
    this.cuts++;
    this.log.push(this.ticks, normal, x, y, z);
    const halves = this.plan(normal, x, y, z);
    this.cut = { id: this.cuts, normal, origin: [x, y, z], halves, age: 0 };
    this.events.push({ t: 'cutStart', normal, p: [x + 0.5, y + 0.5, z + 0.5], reach: Math.max(...halves.map((h) => h.maxDist)) });
    return null;
  }

  private growCut(dt: number): void {
    const cut = this.cut;
    if (!cut) return;
    cut.age += dt;
    const speed = this.cfg.build * (this.overclock > 0 ? 2 : 1);
    cut.halves.forEach((h, k) => {
      // The first half may have just won the level.
      if (h.state !== 'growing' || this.status !== 'play') return;
      // A lit firewall is hard to build through.
      const next = h.cells[Math.min(h.grown, h.cells.length - 1)]!;
      const g = this.gateOf?.[next];
      h.reach += speed * dt * (g && this.lit[g - 1] ? GATE_DRAG : 1);
      while (h.grown < h.cells.length && h.dist[h.grown]! <= h.reach) this.cells[h.cells[h.grown++]!] = Cell.Build;
      if (h.grown === h.cells.length && h.reach >= h.maxDist + 0.5) this.finishHalf(cut, k);
    });
  }

  private finishHalf(cut: Cut, k: number): void {
    const h = cut.halves[k]!;
    h.state = 'done';
    for (const i of h.cells) this.cells[i] = Cell.Wall;
    // A dark flicker may be sitting inside the new wall: slide it out along the normal.
    for (const b of this.balls) {
      if (!b.dark || !this.overlaps(b.p, b.r, Cell.Wall)) continue;
      const a = cut.normal;
      const lo = cut.origin[a] - b.r - EPS;
      const hi = cut.origin[a] + 1 + b.r + EPS;
      const order = b.v[a] < 0 ? [lo, hi] : [hi, lo];
      let free = false;
      for (const p of order) {
        const q: [number, number, number] = [...b.p];
        q[a] = p;
        if (p - b.r < 0 || p + b.r > this.dim(a) || this.find(q, b.r, (c) => c >= Cell.Wall) >= 0) continue;
        b.p = q;
        free = true;
        break;
      }
      if (!free) this.rescue(b);
    }
    this.events.push({ t: 'halfDone', half: k, normal: cut.normal, cells: h.cells, origin: cut.origin });
    if (h.near) {
      const points = 100 * this.balls.length * this.mult;
      this.score += points;
      const c = this.xyz(h.cells[h.cells.length >> 1]!);
      this.events.push({ t: 'near', p: [c[0] + 0.5, c[1] + 0.5, c[2] + 0.5], points });
    }
    this.capture(cut);
  }

  /** Move a ball that is caught in solid ground to the nearest place where it fits. */
  private rescue(b: Ball): void {
    let best = Infinity;
    let to: [number, number, number] | null = null;
    for (let i = 0; i < this.cells.length; i++) {
      if (this.cells[i]! >= Cell.Wall) continue;
      const c = this.xyz(i);
      const q: [number, number, number] = [c[0] + 0.5, c[1] + 0.5, c[2] + 0.5];
      const far = dist(q, b.p);
      if (far < best && this.find(q, b.r, (v) => v >= Cell.Wall) < 0) {
        best = far;
        to = q;
      }
    }
    if (to) b.p = to;
  }

  private checkHits(): void {
    const cut = this.cut;
    if (!cut) return;
    for (const b of this.balls) {
      if (b.dark) continue;
      const near = this.find(b.p, b.r + NEAR, (c) => c === Cell.Build);
      if (near < 0) continue;
      const hit = this.find(b.p, b.r, (c) => c === Cell.Build);
      const touched = hit >= 0 ? hit : near;
      const h = cut.halves.findIndex((x) => x.state === 'growing' && x.cells.includes(touched));
      if (h < 0) continue;
      if (hit < 0) {
        cut.halves[h]!.near = true;
        continue;
      }
      this.breakHalf(cut, h, b, hit);
      if (this.status !== 'play' || !this.cut) return;
    }
  }

  private breakHalf(cut: Cut, k: number, b: Ball, cell: number): void {
    const h = cut.halves[k]!;
    h.state = 'broken';
    const lost = h.cells.slice(0, h.grown);
    for (const i of lost) this.cells[i] = Cell.Open;
    const c = this.xyz(cell);
    const p: [number, number, number] = [c[0] + 0.5, c[1] + 0.5, c[2] + 0.5];
    const shielded = this.shield > 0;
    b.v[cut.normal] = Math.abs(b.v[cut.normal]) * (b.p[cut.normal] < c[cut.normal] + 0.5 ? -1 : 1);
    this.events.push({ t: 'halfBroken', half: k, normal: cut.normal, cells: lost, p, shielded, ball: b.id });
    if (shielded) this.shield--;
    else {
      this.lives--;
      this.hits++;
      this.mult = 1;
      if (b.kind === 'splitter') this.splitBall(b);
    }
    if (this.lives <= 0) {
      this.status = 'lost';
      this.events.push({ t: 'lost', reason: 'lives' });
      return;
    }
    this.capture(cut);
  }

  private splitBall(b: Ball): void {
    if (this.balls.length >= MAX_BALLS) return;
    b.kind = 'ion';
    b.r = RADIUS.ion;
    const twin: Ball = { ...b, id: this.nextId++, p: [...b.p], v: [-b.v[0], b.v[1], -b.v[2]] };
    this.balls.push(twin);
    this.events.push({ t: 'split', ball: twin.id, p: [...b.p] });
  }

  // ---------------------------------------------------------------- capture

  /** Label every region a ball can reach. Growing walls count as open ground. */
  private flood(): void {
    this.region.fill(0);
    let regions = 0;
    const strides = [1, this.w, this.w * this.h];
    const dims = [this.w, this.h, this.d];
    for (const b of this.balls) {
      const start = this.find(b.p, b.r, (c) => c <= Cell.Build);
      if (start < 0 || this.region[start]) continue;
      regions++;
      let top = 0;
      this.stack[top++] = start;
      this.region[start] = regions;
      while (top) {
        const i = this.stack[--top]!;
        const c = this.xyz(i);
        for (let a = 0; a < 3; a++)
          for (let s = -1; s <= 1; s += 2) {
            const k = c[a]! + s;
            if (k < 0 || k >= dims[a]!) continue;
            const j = i + s * strides[a]!;
            if (this.region[j] || this.cells[j]! > Cell.Build) continue;
            this.region[j] = regions;
            this.stack[top++] = j;
          }
      }
    }
    this.regions = regions;
  }

  /** Bounds of every region that holds a ball, in cells. In a volume these are always exact boxes. */
  rooms(): Room[] {
    const out: Room[] = Array.from({ length: this.regions }, () => ({ lo: [99, 99, 99], hi: [0, 0, 0] }));
    for (let i = 0; i < this.region.length; i++) {
      const r = this.region[i]!;
      if (!r) continue;
      const { lo, hi } = out[r - 1]!;
      const c = this.xyz(i);
      for (let a = 0; a < 3; a++) {
        lo[a] = Math.min(lo[a]!, c[a]!);
        hi[a] = Math.max(hi[a]!, c[a]! + 1);
      }
    }
    return out;
  }

  /** The cell itself if a wall can start there, else the nearest one in the same plane and region. */
  nearestStart(normal: Axis, cell: [number, number, number]): [number, number, number] {
    if (this.canCut(...cell) !== 'ball') return cell;
    const home = this.region[this.idx(...cell)];
    let best = cell;
    let bd = 26;
    for (let i = 0; i < this.cells.length; i++) {
      if (this.region[i] !== home) continue;
      const q = this.xyz(i);
      if (q[normal] !== cell[normal]) continue;
      const dd = (q[0] - cell[0]) ** 2 + (q[1] - cell[1]) ** 2 + (q[2] - cell[2]) ** 2;
      if (dd < bd && this.canCut(...q) === null) {
        bd = dd;
        best = q;
      }
    }
    return best;
  }

  private capture(cut: Cut): void {
    const before = this.regions;
    this.flood();
    const filled: number[] = [];
    for (let i = 0; i < this.cells.length; i++) {
      if (this.cells[i]! <= Cell.Build && !this.region[i]) {
        // An unfinished half swallowed by the captured area is simply finished for free.
        filled.push(i);
        this.cells[i] = Cell.Fill;
      }
    }
    for (const h of cut.halves)
      if (h.state === 'growing' && this.cells[h.cells[0]!] === Cell.Fill) {
        h.state = 'done';
        for (const i of h.cells) if (this.cells[i] === Cell.Fill) this.cells[i] = Cell.Wall;
      }
    const was = this.captured;
    let now = 0;
    for (const c of this.cells) if (c === Cell.Wall || c === Cell.Fill) now++;
    this.captured = now;
    const gain = now - was;
    if (gain > 0 && filled.length) {
      // Bold cuts pay twice: more ground, and more for each piece of it.
      const share = gain / this.total;
      const points = Math.round(share * 6000 * (0.5 + 3 * share) * this.balls.length * this.mult);
      this.score += points;
      this.events.push({
        t: 'capture',
        cells: filled,
        gain: share,
        points,
        mult: this.mult,
        pct: this.pct,
        origin: cut.origin,
        normal: cut.normal,
      });
      this.mult = Math.min(MAX_MULT, this.mult + (share >= 0.35 ? 3 : share >= 0.18 ? 2 : share >= BOLD ? 1 : 0));
    }
    if (this.regions > before) {
      const points = 250 * (this.regions - before) * this.mult;
      this.score += points;
      this.events.push({ t: 'isolate', regions: this.regions, points });
    }
    this.takePickups();
    this.sealWells();
    if (cut.halves.every((h) => h.state !== 'growing')) this.cut = null;
    if (this.status === 'play' && this.pct >= this.cfg.target) {
      this.status = 'won';
      this.cut = null;
      // Halves still in flight when the level is won stay as scenery, never as Build cells.
      for (let i = 0; i < this.cells.length; i++) if (this.cells[i] === Cell.Build) this.cells[i] = Cell.Open;
      this.events.push({ t: 'won' });
    }
  }

  // ---------------------------------------------------------------- pickups

  private takePickups(): void {
    this.pickups = this.pickups.filter((p) => {
      if (this.cells[p.cell]! < Cell.Wall) return true;
      this.events.push({ t: 'pickupTake', pickup: p });
      if (p.kind === 'freeze') this.freeze = FREEZE_TIME;
      else if (p.kind === 'overclock') this.overclock = OVERCLOCK_TIME;
      else if (p.kind === 'shield') this.shield = Math.min(2, this.shield + 1);
      else if (p.kind === 'life') this.lives++;
      else this.score += 2500;
      return false;
    });
  }

  private sealWells(): void {
    this.cfg.wells?.forEach((p, k) => {
      if (!this.pulling[k] || this.cells[this.idx(Math.floor(p[0]), Math.floor(p[1]), Math.floor(p[2]))]! < Cell.Wall) return;
      this.pulling[k] = false;
      const points = WELL_POINTS * this.mult;
      this.score += points;
      this.events.push({ t: 'wellOut', well: k, p: [...p], points });
    });
  }

  private stepPickups(dt: number): void {
    this.pickups = this.pickups.filter((p) => {
      p.age += dt;
      if (p.age < p.life) return true;
      this.events.push({ t: 'pickupExpire', pickup: p });
      return false;
    });
    const kinds = this.cfg.pickups;
    if (!kinds?.length) return;
    this.pickupClock -= dt;
    if (this.pickupClock > 0 || this.pickups.length >= 2) return;
    this.pickupClock = this.cfg.pickupEvery ?? 12;
    for (let tries = 0; tries < 40; tries++) {
      const i = this.rng.int(this.cells.length);
      if (this.cells[i] !== Cell.Open) continue;
      const c = this.xyz(i);
      const pickup: Pickup = {
        id: this.nextId++,
        kind: this.rng.pick(kinds),
        cell: i,
        p: [c[0] + 0.5, c[1] + 0.5, c[2] + 0.5],
        age: 0,
        life: 14,
      };
      this.pickups.push(pickup);
      this.events.push({ t: 'pickupSpawn', pickup });
      return;
    }
  }

  // ---------------------------------------------------------------- main step

  step(dt = STEP): void {
    this.ticks++;
    if (this.status !== 'play') return;
    this.elapsed += dt;
    this.timeLeft -= dt;
    if (this.timeLeft <= 0) {
      this.timeLeft = 0;
      this.status = 'lost';
      this.events.push({ t: 'lost', reason: 'time' });
      return;
    }
    for (const key of ['freeze', 'overclock'] as const) {
      if (this[key] <= 0) continue;
      this[key] -= dt;
      if (this[key] <= 0) {
        this[key] = 0;
        this.events.push({ t: 'effectEnd', effect: key });
      }
    }
    this.stepGates();
    const bdt = dt * (this.freeze > 0 ? 0.3 : 1);
    this.growCut(dt);
    if (this.status !== 'play') return;
    for (const b of this.balls) {
      if (b.kind === 'flicker') {
        b.phase += bdt;
        const dark = b.phase % (FLICKER_LIT + FLICKER_DARK) > FLICKER_LIT;
        if (dark !== b.dark) {
          b.dark = dark;
          this.events.push({ t: 'flicker', ball: b.id, dark });
        }
      } else if (b.kind === 'surge') b.boost = Math.max(1, b.boost - 0.12 * bdt);
      else if (b.kind === 'hunter') this.steerHunter(b, bdt);
      this.cfg.wells?.forEach((q, k) => {
        if (this.pulling[k]) this.steer(b, q, WELL_PULL * Math.exp(-dist(b.p, q) / WELL_REACH), bdt);
      });
      this.moveBall(b, bdt);
    }
    this.collideBalls();
    this.checkHits();
    if (this.status === 'play') this.stepPickups(dt);
  }

  /** Ground needed for the third medal. */
  get overload(): number {
    return this.cfg.overload ?? Math.min(0.96, this.cfg.target + 0.1);
  }

  /**
   * End-of-level bonus. As in the original, it pays most for one greedy last cut: every percent
   * above the target adds to the points of the whole level, and the last ones add far more.
   */
  bonus(): LevelBonus {
    const n = this.balls.length;
    const over = (this.pct - this.cfg.target) * 100;
    const share = (Math.max(0, over - 5) * 3 + Math.max(0, over - 15) * 6) / 100;
    const efficiency = Math.round(this.score * share);
    // A quick finish is worth up to half the level's points.
    const time = Math.round(this.score * 0.5 * (this.timeLeft / this.cfg.time) ** 2) + Math.floor(this.timeLeft) * 5 * n;
    const lives = this.lives * 500;
    return { share, efficiency, time, lives, total: efficiency + time + lives };
  }
}

function dist(a: readonly number[], b: readonly number[]): number {
  return Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
}
