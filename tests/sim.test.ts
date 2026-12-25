import { describe, expect, it } from 'vitest';
import { Bot, HUMAN } from '../src/sim/bot';
import { LEVELS } from '../src/sim/levels';
import { Rng } from '../src/core/rng';
import { Sim, STEP } from '../src/sim/sim';
import { type Axis, Cell, type LevelConfig } from '../src/sim/types';

const base: LevelConfig = { w: 32, h: 20, d: 1, balls: ['ion'], speed: 6, build: 17, time: 60, lives: 3, target: 0.75, seed: 5 };
const make = (o: Partial<LevelConfig> = {}) => new Sim({ ...base, ...o });
const park = (s: Sim, i: number, p: [number, number, number], v: [number, number, number] = [0, 0, 0]) => {
  s.balls[i]!.p = p;
  s.balls[i]!.v = v;
};
const run = (s: Sim, sec: number) => {
  for (let t = 0; t < sec; t += STEP) s.step();
};

describe('walls and capture', () => {
  it('captures the side without a ball and counts the wall itself', () => {
    const s = make();
    park(s, 0, [25, 10, 0.5]);
    expect(s.startCut(0, 10, 10, 0)).toBeNull();
    run(s, 2);
    expect(s.cut).toBeNull();
    expect(s.captured).toBe(11 * 20);
    expect(s.cells[s.idx(3, 3, 0)]).toBe(Cell.Fill);
    expect(s.cells[s.idx(10, 3, 0)]).toBe(Cell.Wall);
    expect(s.cells[s.idx(20, 3, 0)]).toBe(Cell.Open);
  });

  it('captures nothing when both sides hold a ball, but rewards the isolation', () => {
    const s = make({ balls: ['ion', 'ion'] });
    park(s, 0, [5, 10, 0.5]);
    park(s, 1, [25, 10, 0.5]);
    s.startCut(0, 16, 10, 0);
    run(s, 2);
    expect(s.captured).toBe(20);
    expect(s.regions).toBe(2);
    expect(s.events.some((e) => e.t === 'isolate')).toBe(true);
  });

  it('breaks only the half that was hit; the other half still completes', () => {
    const s = make();
    park(s, 0, [16.5, 3, 0.5]);
    s.startCut(0, 16, 10, 0);
    run(s, 2);
    expect(s.lives).toBe(2);
    expect(s.hits).toBe(1);
    expect(s.cells[s.idx(16, 15, 0)]).toBe(Cell.Wall);
    expect(s.cells[s.idx(16, 5, 0)]).toBe(Cell.Open);
  });

  it('ends the level when lives run out', () => {
    const s = make({ lives: 1 });
    park(s, 0, [16.5, 3, 0.5]);
    s.startCut(0, 16, 10, 0);
    run(s, 1);
    expect(s.status).toBe('lost');
  });

  it('a shield absorbs the hit instead of a life', () => {
    const s = make();
    s.shield = 1;
    park(s, 0, [16.5, 3, 0.5]);
    s.startCut(0, 16, 10, 0);
    run(s, 2);
    expect(s.lives).toBe(3);
    expect(s.shield).toBe(0);
  });

  it('allows one wall at a time and refuses solid ground', () => {
    const s = make();
    park(s, 0, [28, 10, 0.5]);
    s.startCut(0, 10, 10, 0);
    expect(s.startCut(1, 20, 5, 0)).toBe('busy');
    run(s, 2);
    expect(s.startCut(1, 3, 3, 0)).toBe('solid');
    expect(s.startCut(1, 28, 10, 0)).toBe('ball');
  });

it('wins at the target, and pays extra only for ground well above it', () => {
    const s = make({ target: 0.5, time: 60 });
    s.score = 1000;
    s.captured = Math.round(s.total * 0.55);
    expect(s.bonus().efficiency).toBe(0);
    s.captured = Math.round(s.total * 0.65);
    expect(s.bonus().share).toBeCloseTo(0.3, 2);
    s.captured = Math.round(s.total * 0.75);
    expect(s.bonus().share).toBeCloseTo(0.6 + 0.6, 1);
  });
  it('raises the multiplier for bold captures only, and more for bigger ones', () => {
    const after = (x: number) => {
      const s = make({ balls: ['ion'], target: 2 });
      const b = s.balls[0]!;
      b.p = [30, 10, 0.5];
      b.v = [0.01, 0.01, 0];
      s.startCut(0, x, 10, 0);
      while (s.cut) s.step();
      return s.mult;
    };
    expect([after(0), after(2), after(7), after(14)]).toEqual([1, 2, 3, 4]);
  });
});

describe('special balls', () => {
  it('a dark flicker passes through an unfinished wall and is never left inside it', () => {
    const s = make({ balls: ['flicker'] });
    const b = s.balls[0]!;
    b.phase = 2.4;
    park(s, 0, [16.5, 3, 0.5]);
    s.step();
    expect(b.dark).toBe(true);
    s.startCut(0, 16, 10, 0);
    run(s, 0.9);
    expect(s.lives).toBe(3);
    expect(Math.abs(b.p[0] - 16.5)).toBeGreaterThanOrEqual(0.5 + b.r - 1e-3);
  });

  it('a splitter becomes two ions when it breaks a wall', () => {
    const s = make({ balls: ['splitter'] });
    park(s, 0, [16.5, 3, 0.5]);
    s.startCut(0, 16, 10, 0);
    run(s, 1.5);
    expect(s.balls.map((b) => b.kind)).toEqual(['ion', 'ion']);
  });
});

describe('volume', () => {
  it('cuts a box in two with one sheet', () => {
    const s = make({ w: 18, h: 12, d: 18 });
    park(s, 0, [14, 6, 9]);
    s.startCut(0, 6, 6, 9);
    expect(s.cut!.halves).toHaveLength(1);
    expect(s.cut!.halves[0]!.cells).toHaveLength(12 * 18);
    run(s, 2.5);
    expect(s.captured).toBe(7 * 12 * 18);
  });
});

describe('invariants', () => {
  it.each([1, 2, 3, 4])('balls never end up inside solid ground (seed %i)', (seed) => {
    for (const d of [1, 14]) {
      const s = make({ d, seed, balls: ['ion', 'surge', 'flicker', 'heavy', 'hunter', 'splitter'], lives: 999, time: 999, target: 2 });
      for (let i = 0; i < 120 * 25; i++) {
        if (!s.cut && i % 40 === 0) s.startCut(((i / 40) % (d > 1 ? 3 : 2)) as 0 | 1 | 2, (i * 7) % 32, (i * 13) % 20, (i * 5) % d);
        s.step();
        for (const b of s.balls) {
          const inside = s.cells[s.idx(Math.floor(b.p[0]), Math.floor(b.p[1]), Math.floor(b.p[2]))]!;
          expect(inside, `${b.kind} at ${b.p} step ${i}`).toBeLessThan(Cell.Wall);
        }
      }
    }
  });

  it('is deterministic, and a clone continues identically', () => {
    const a = make({ balls: ['ion', 'hunter', 'surge'], pickups: ['freeze'] });
    run(a, 3);
    a.startCut(0, 12, 8, 0);
    const b = a.clone();
    run(a, 5);
    run(b, 5);
    expect(b.balls).toEqual(a.balls);
    expect(b.cells).toEqual(a.cells);
    expect(b.score).toBe(a.score);
  });
});

describe('board mechanics', () => {
  const lone = (extra: Partial<LevelConfig>, p: [number, number, number], v: [number, number, number]) => {
    const s = make({ balls: ['ion'], target: 2, time: 99, ...extra });
    Object.assign(s.balls[0]!, { p, v });
    return s;
  };
  const steps = (s: Sim, seconds: number) => {
    for (let t = 0; t < seconds; t += STEP) s.step();
  };
  it('a lit firewall stops balls, a dark one lets them through, and walls grow through both', () => {
    const gates = [{ r: [15, 0, 2, 20] as [number, number, number, number], on: 3, off: 3 }];
    const s = lone({ gates }, [10, 10, 0.5], [6, 0.01, 0]);
    steps(s, 1.5);
    expect(s.balls[0]!.p[0]).toBeLessThan(15);
    const t = lone({ gates: [{ ...gates[0]!, shift: 3 }] }, [10, 10, 0.5], [6, 0.01, 0]);
    steps(t, 1.5);
    expect(t.balls[0]!.p[0]).toBeGreaterThan(17);
    const c = lone({ gates }, [28, 4, 0.5], [0.01, 0.01, 0]);
    c.startCut(1, 5, 10, 0);
    while (c.cut) c.step();
    expect(c.cells[c.idx(16, 10, 0)]).toBeGreaterThanOrEqual(2);
  });
  it('a firewall that lights around a ball lets it leave', () => {
    const s = lone({ gates: [{ r: [15, 0, 2, 20], on: 9, off: 1, shift: 9.05 }] }, [15.4, 10, 0.5], [1.2, 0.01, 0]);
    steps(s, 3);
    expect(s.balls[0]!.p[0]).toBeGreaterThan(17.4);
  });
  it('a wall crawls through a lit firewall', () => {
    const time = (shift: number) => {
      const c = lone({ gates: [{ r: [15, 0, 2, 20], on: 8, off: 8, shift }] }, [28, 4, 0.5], [0.01, 0.01, 0]);
      c.startCut(1, 5, 10, 0);
      while (c.cut) c.step();
      return c.elapsed;
    };
    expect(time(0) - time(8)).toBeGreaterThan(0.12);
  });
  it('balls run faster on slick ground', () => {
    const at = (slick?: [number, number, number, number][]) => {
      const s = lone(slick ? { slick } : {}, [4, 10, 0.5], [6, 0.01, 0]);
      steps(s, 1);
      return s.balls[0]!.p[0] - 4;
    };
    expect(at([[0, 0, 32, 20]]) / at()).toBeCloseTo(2, 1);
  });
  it('a well bends paths without changing speed, until it is captured', () => {
    const wells: [number, number, number][] = [[8, 10, 0.5]];
    const s = lone({ wells }, [12, 10, 0.5], [0.01, 6, 0]);
    steps(s, 0.4);
    const { v } = s.balls[0]!;
    expect(v[0]).toBeLessThan(-0.5);
    expect(Math.hypot(...v)).toBeCloseTo(s.balls[0]!.speed * Math.SQRT2, 1);
    Object.assign(s.balls[0]!, { p: [28, 10, 0.5], v: [0.01, 0.01, 0] });
    s.startCut(0, 18, 10, 0);
    s.balls[0]!.p = [28, 10, 0.5];
    while (s.cut) s.step();
    expect(s.pulling).toEqual([false]);
    expect(s.events.some((e) => e.t === 'wellOut')).toBe(true);
  });
  it('a game can be rebuilt exactly from its cuts', () => {
    for (const id of ['1-5', '2-4', '3-5', '4-5', '4-6']) {
      const l = { ...LEVELS.find((x) => x.id === id)!, lives: 99 };
      const s = new Sim(l);
      const bot = new Bot(5, HUMAN);
      for (let i = 0; i < 120 * 12; i++) {
        if (i % 60 === 0) {
          const a = bot.choose(s);
          if (a) s.startCut(a.normal, a.x, a.y, a.z);
        }
        s.step();
      }
      const r = Sim.replay(l, s.log, s.ticks);
      expect(r.balls).toEqual(s.balls);
      expect([r.score, r.lives, r.captured, r.timeLeft, r.mult]).toEqual([s.score, s.lives, s.captured, s.timeLeft, s.mult]);
      expect(r.cells).toEqual(s.cells);
    }
  });
  it('no ball ever ends up inside a wall, whatever the level throws at it', () => {
    for (const l of LEVELS) {
      const s = new Sim({ ...l, lives: 999, time: 999, target: 2 });
      const rng = new Rng(7);
      for (let i = 0; i < 120 * 25; i++) {
        if (i % 40 === 0) s.startCut(rng.int(s.flat ? 2 : 3) as Axis, rng.int(s.w), rng.int(s.h), rng.int(s.d));
        s.step();
        for (const b of s.balls) {
          const c = s.cells[s.idx(...(b.p.map(Math.floor) as [number, number, number]))]!;
          if (!(c < Cell.Wall) || b.p.some((v) => !Number.isFinite(v))) throw new Error(`${l.id}: ${b.kind} at ${b.p.join()} in cell ${c}`);
        }
      }
    }
  });
});
