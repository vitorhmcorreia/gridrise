import { describe, expect, it } from 'vitest';
import { Sim, STEP } from '../src/sim/sim';
import { Cell, type LevelConfig } from '../src/sim/types';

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

  it('wins at the target and pays the efficiency bonus only above 80%', () => {
    const s = make();
    park(s, 0, [30, 10, 0.5]);
    s.startCut(0, 27, 10, 0);
    run(s, 2);
    expect(s.status).toBe('won');
    expect(s.pct).toBeCloseTo(28 / 32);
    expect(s.bonus().efficiency).toBeCloseTo(750, 0);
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
