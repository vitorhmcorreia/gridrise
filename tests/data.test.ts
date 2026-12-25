import { describe, expect, it } from 'vitest';
import { SONGS } from '../src/audio/songs';
import { fresh, medalCount, parse } from '../src/game/save';
import { Governor } from '../src/render/quality';
import { dailyLevel, endlessLevel, LEVELS, levelById, SECTORS, today } from '../src/sim/levels';
import { Sim } from '../src/sim/sim';
import { HINTS } from '../src/ui/text';

describe('levels', () => {
  it('have unique ids and names, and can all be set up', () => {
    expect(new Set(LEVELS.map((l) => l.id)).size).toBe(LEVELS.length);
    expect(new Set(LEVELS.map((l) => l.name)).size).toBe(LEVELS.length);
    for (const l of LEVELS) {
      const s = new Sim(l);
      expect(s.balls).toHaveLength(l.balls.length);
      expect(s.captured).toBe(0);
      expect(levelById(l.id)).toBe(l);
    }
  });
  it('explain every ball type in the level where it first appears', () => {
    const seen = new Set(['ion']);
    for (const l of LEVELS)
      for (const k of l.balls) {
        if (seen.has(k)) continue;
        expect(l.hint, `${l.id} introduces ${k}`).toBe(k);
        seen.add(k);
      }
    for (const l of LEVELS) if (l.hint) expect(HINTS[l.hint], l.hint).toBeTypeOf('function');
  });
  it('end each sector with a core', () => {
    for (const s of SECTORS) expect(s.levels.map((l) => l.d > 1)).toEqual([false, false, false, false, false, true]);
  });
  it('endless levels fit their balls however far a run goes', () => {
    for (const volume of [false, true]) for (const n of [1, 10, 40, 200]) expect(() => new Sim(endlessLevel(n, volume, n))).not.toThrow();
  });
  it('endless levels never lose balls or speed, and walls keep up with the balls', () => {
    for (const volume of [false, true]) {
      const most = endlessLevel(999, volume, 1).balls.length;
      for (let n = 2; n <= 60; n++) {
        const was = endlessLevel(n - 1, volume, 1);
        const now = endlessLevel(n, volume, 1);
        expect(now.balls.length).toBeGreaterThanOrEqual(was.balls.length);
        expect(now.speed).toBeGreaterThanOrEqual(was.speed);
        // Once no more balls are added, slow walls would leave nothing to do but wait.
        if (now.balls.length === most) expect(now.build / now.speed).toBeGreaterThan(volume ? 3.4 : 2.4);
      }
    }
  });
});

describe('daily run', () => {
  it('is the same for everyone on one day, and different the next', () => {
    const day = today(new Date(2026, 11, 25));
    expect(day).toBe(20261225);
    expect(dailyLevel(3, day)).toEqual(dailyLevel(3, day));
    expect(dailyLevel(3, day)).not.toEqual(dailyLevel(3, day + 1));
  });
  it('can always be set up, for a year of days and far into a run', () => {
    for (let d = 0; d < 366; d++) for (const n of [1, 2, 5, 9, 30]) expect(() => new Sim(dailyLevel(n, today(new Date(2026, 0, 1 + d))))).not.toThrow();
  });
});

describe('save', () => {
  it('survives anything that can be in storage', () => {
    for (const raw of [null, '', '{', 'null', '[]', '42', '{"v":2}', '{"v":1,"top":{"flat":[{"score":"9"}]},"runs":{"flat":{"n":0}},"auto":{"mp":"x"},"daily":[],"settings":{"flash":"no"}}', '{"v":1,"levels":null,"settings":null,"best":null,"hints":7}', '{"v":1,"levels":{"1-1":{"score":"x"}},"settings":{"quality":"warp","music":9}}'])
      expect(parse(raw), String(raw)).toEqual(fresh());
  });
  it('keeps valid progress and drops levels that no longer exist', () => {
    const d = parse('{"v":1,"levels":{"1-1":{"score":10,"pct":0.8,"medals":3},"9-9":{"score":1,"pct":1,"medals":1}},"settings":{"music":0.2}}');
    expect(d.levels).toEqual({ '1-1': { score: 10, pct: 0.8, medals: 3 } });
    expect(d.settings.music).toBe(0.2);
    expect(medalCount(3)).toBe(2);
  });
  it('starts calmer for people who ask their system for less motion', () => {
    expect(fresh(true).settings).toMatchObject({ flash: false, shake: 0.2 });
  });
});

describe('songs', () => {
  it('fill whole bars and stay in range', () => {
    for (const s of Object.values(SONGS)) {
      expect(s.bass.length % 16).toBe(0);
      expect(s.lead.length).toBeGreaterThan(0);
      for (const [i, n] of s.lead.entries()) {
        // One note at a time, and the last one ends within the eight bars of the tune.
        expect(n.step + n.len).toBeLessThanOrEqual(s.lead[i + 1]?.step ?? 8 * 16);
        expect(n.midi).toBeGreaterThan(50);
        expect(n.midi).toBeLessThan(100);
      }
    }
  });
});

describe('automatic quality', () => {
  const run = (g: Governor, cost: (mp: number, samples: number) => number, seconds: number) => {
    for (let t = 0; t < seconds; ) {
      const ms = Math.max(16.7, Math.ceil(cost(g.mp, g.samples) / 16.7) * 16.7);
      g.sample(ms, true);
      t += ms / 1000;
    }
  };
  it('climbs on a fast machine', () => {
    const g = new Governor();
    run(g, () => 4, 90);
    expect(g.mp).toBeGreaterThan(3);
    expect(g.samples).toBe(4);
  });
  it('does not mistake a frame rate held down by the system for a slow card', () => {
    for (const ms of [33.3, 25]) {
      const g = new Governor();
      for (let i = 0; i < 90 * 60; i++) g.sample(ms, false);
      expect(g.mp).toBe(1.1);
      expect(g.samples).toBe(2);
    }
  });
  it('never climbs during play', () => {
    const g = new Governor();
    for (let i = 0; i < 90 * 60; i++) g.sample(16.7, false);
    expect(g.mp).toBe(1.1);
  });
  it('drops until a slow machine keeps up, then stays put', () => {
    const g = new Governor();
    const cost = (mp: number, s: number) => mp * (14 + s * 2);
    run(g, cost, 60);
    let changes = 0;
    for (let i = 0; i < 75 * 40; i++) if (g.sample(Math.ceil(cost(g.mp, g.samples) / 16.7) * 16.7, true)) changes++;
    expect(cost(g.mp, g.samples)).toBeLessThan(16.7 * 1.6);
    expect(changes).toBeLessThan(6);
  });
});
