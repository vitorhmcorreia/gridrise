import { expect, it } from 'vitest';
import { endlessLevel } from '../../src/sim/levels';
import { CAREFUL, PERFECT } from '../../src/sim/bot';
import { play } from './run';

/**
 * One file per arena and half, so that the slow runs happen in parallel. A level is lost to the balls: if the
 * clock beats careful play more than once in four games, players spend it waiting for a gap that never comes.
 */
export function endless(volume: boolean, levels: number[]) {
  for (const n of levels)
    it(`${volume ? 'endless core' : 'endless'} level ${n}`, () => {
      const level = endlessLevel(n, volume, 1);
      const best = play(level, 0, PERFECT);
      const runs = 4;
      const careful = Array.from({ length: runs }, (_, s) => play(level, s, CAREFUL));
      const won = careful.filter((s) => s.status === 'won').length;
      const out = careful.filter((s) => s.status === 'lost' && s.timeLeft === 0).length;
      console.log(`${volume ? 'core' : 'flat'} level ${String(n).padStart(2)}  perfect ${best.status}  careful ${won}/${runs} (${out} out of time)  hits ${(careful.reduce((a, s) => a + s.hits, 0) / runs).toFixed(1)}/${level.lives}  time ${(careful.reduce((a, s) => a + s.elapsed, 0) / runs).toFixed(0)}/${level.time}s`);
      expect(best.status).toBe('won');
      expect(out).toBeLessThanOrEqual(1);
    }, 120000);
}
