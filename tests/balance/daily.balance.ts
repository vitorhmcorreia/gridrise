import { expect, it } from 'vitest';
import { CAREFUL, PERFECT } from '../../src/sim/bot';
import { dailyLevel } from '../../src/sim/levels';
import { play } from './run';

for (const n of [1, 3, 6, 9, 12])
  it(`daily level ${n}`, () => {
    const runs = [20261225, 20261226, 20270101].map((day) => {
      const level = dailyLevel(n, day);
      return { perfect: play(level, 0, PERFECT), careful: play(level, 1, CAREFUL), lives: level.lives, time: level.time };
    });
    const won = (k: 'perfect' | 'careful') => runs.filter((r) => r[k].status === 'won').length;
    console.log(`daily level ${String(n).padStart(2)}  perfect ${won('perfect')}/3  careful ${won('careful')}/3  time ${runs.map((r) => `${r.careful.elapsed.toFixed(0)}/${r.time}`).join(' ')}  hits ${runs.map((r) => `${r.careful.hits}/${r.lives}`).join(' ')}`);
    if (n <= 9) expect(won('perfect')).toBeGreaterThan(1);
  }, 120000);
