import { expect, it } from 'vitest';
import { SECTORS } from '../../src/sim/levels';
import { Bot, CAREFUL, HUMAN, PERFECT, type BotOptions } from '../../src/sim/bot';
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
  const runs = Number(process.env.RUNS ?? 6);
  for (const level of SECTORS[sector]!.levels) {
    it(`${level.id} ${level.name}`, () => {
      const best = [0, 1, 2].map((s) => play(level, s, PERFECT));
      const human = Array.from({ length: runs }, (_, s) => play(level, s, HUMAN));
      const careful = Array.from({ length: runs }, (_, s) => play(level, s, CAREFUL));
      const wins = careful.filter((s) => s.status === 'won');
      const rate = (l: Sim[]) => `${String(Math.round((l.filter((s) => s.status === 'won').length / l.length) * 100)).padStart(3)}%`;
      const avg = (f: (s: Sim) => number, l = careful) => (l.length ? l.reduce((a, s) => a + f(s), 0) / l.length : 0);
      console.log(
        `${level.id.padEnd(4)} ${level.name.padEnd(20)} perfect ${best.filter((s) => s.status === 'won').length}/3` +
          `  careless ${rate(human)}  careful ${rate(careful)}  time ${avg((s) => s.elapsed, wins).toFixed(0).padStart(3)}/${level.time}s` +
          `  hits ${avg((s) => s.hits).toFixed(1)}/${level.lives}  cuts ${avg((s) => s.cuts).toFixed(0)}  final ${(avg((s) => s.pct, wins) * 100).toFixed(0)}%`,
      );
      expect(best.some((s) => s.status === 'won')).toBe(true);
    }, 120000);
  }
}
