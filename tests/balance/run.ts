import { afterAll, expect, it } from 'vitest';
import { SECTORS } from '../../src/sim/levels';
import { Bot, CAREFUL, FARMER, HUMAN, PERFECT, type BotOptions } from '../../src/sim/bot';
import { Sim, STEP } from '../../src/sim/sim';
import type { LevelConfig } from '../../src/sim/types';

export function play(cfg: LevelConfig, seed: number, opt: BotOptions) {
  const sim = new Sim({ ...cfg, seed: cfg.seed + seed * 101 });
  const bot = new Bot(seed + 1, opt);
  let n = 0;
  while (sim.status === 'play') {
    if (n++ % 12 === 0) {
      const a = bot.think(sim, 12 * STEP);
      if (a) sim.startCut(a.normal, a.x, a.y, a.z);
    }
    sim.step();
    sim.events.length = 0;
  }
  return sim;
}

/** One file per sector, so that vitest runs the four sectors in parallel. */
export function balance(sector: number) {
  const runs = Number(process.env.RUNS ?? 12);
  // Share of wins a careless player should get in each sector: always falling, never hopeless.
  const [low, high] = ([[0.6, 0.95], [0.4, 0.75], [0.2, 0.6], [0.12, 0.5]] as const)[sector]!;
  const all: number[] = [];
  const paid = { bold: 0, timid: 0 };
  // The same levels without what their sector adds to the board, to see that it matters.
  const plain: number[] = [];
  const special: number[] = [];
  afterAll(() => {
    const mid = all.reduce((a, v) => a + v, 0) / all.length;
    console.log(`sector ${sector + 1}  careless average ${Math.round(mid * 100)}%, wanted ${low * 100} to ${high * 100}%  bold play pays ${(paid.bold / paid.timid).toFixed(2)} times timid play`);
    const mean = (l: number[]) => l.reduce((a, v) => a + v, 0) / l.length;
    if (plain.length) console.log(`sector ${sector + 1}  broken walls per careless game: ${mean(special).toFixed(2)} with lanes, firewalls and wells, ${mean(plain).toFixed(2)} without`);
    expect(mid).toBeGreaterThan(low);
    expect(mid).toBeLessThan(high);
    expect(paid.bold).toBeGreaterThan(paid.timid);
  });
  for (const level of SECTORS[sector]!.levels) {
    it(`${level.id} ${level.name}`, () => {
      const best = [0, 1, 2].map((s) => play(level, s, PERFECT));
      const human = Array.from({ length: runs * 2 }, (_, s) => play(level, s, HUMAN));
      const careful = Array.from({ length: Math.ceil(runs / 3) }, (_, s) => play(level, s, CAREFUL));
      const timid = [0, 1, 2].map((s) => play(level, s, FARMER));
      const mean = (l: Sim[]) => { const w = l.filter((s) => s.status === 'won'); return w.length ? Math.round(w.reduce((a, s) => a + s.score + s.bonus().total, 0) / w.length / 100) / 10 + 'k' : '-'; };
      const wins = careful.filter((s) => s.status === 'won');
      const rate = (l: Sim[]) => `${String(Math.round((l.filter((s) => s.status === 'won').length / l.length) * 100)).padStart(3)}%`;
      const avg = (f: (s: Sim) => number, l = careful) => (l.length ? l.reduce((a, s) => a + f(s), 0) / l.length : 0);
      console.log(
        `${level.id.padEnd(4)} ${level.name.padEnd(20)} perfect ${best.filter((s) => s.status === 'won').length}/3` +
          `  careless ${rate(human)}  careful ${rate(careful)}  time ${avg((s) => s.elapsed, wins).toFixed(0).padStart(3)}/${level.time}s` +
          `  score bold ${mean(best)} timid ${mean(timid)}  hits ${avg((s) => s.hits).toFixed(1)}/${level.lives}  cuts ${avg((s) => s.cuts).toFixed(0)}  final ${(avg((s) => s.pct, wins) * 100).toFixed(0)}%`,
      );
      if (level.slick || level.gates || level.wells) {
        const { slick: _s, gates: _g, wells: _w, ...bare } = level;
        // Lives without end, so that every game is counted to the same point: the goal.
        const count = (cfg: LevelConfig) => avg((s) => s.hits, Array.from({ length: runs * 2 }, (_, s) => play({ ...cfg, lives: 99, time: 999 }, s, HUMAN)));
        special.push(count(level));
        plain.push(count(bare));
      }
      // Bots cut without hesitating. A person needs a few seconds for each.
      expect(wins.length).toBeGreaterThan(0);
      expect(level.time / avg((s) => s.cuts, wins)).toBeGreaterThan(4.5);
      const total = (l: Sim[]) => l.reduce((a, s) => a + (s.status === 'won' ? s.score + s.bonus().total : 0), 0);
      paid.bold += total(best);
      paid.timid += total(timid);
      all.push(human.filter((s) => s.status === 'won').length / human.length);
      expect(best.some((s) => s.status === 'won')).toBe(true);
    }, 120000);
  }
}
