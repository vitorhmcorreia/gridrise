import { Group, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FOV, fit, pickCell, type Pose } from '../src/render/space';
import { LEVELS, levelById } from '../src/sim/levels';
import { Sim } from '../src/sim/sim';
import type { Axis } from '../src/sim/types';

const pose = (): Pose => ({ pos: new Vector3(0, 6, 40), look: new Vector3(), tilt: -0.6, fov: FOV });

describe('fitting the arena to the window', () => {
  it('keeps every level between the HUD bars, in any window', () => {
    for (const [w, h] of [[1920, 1080], [1366, 768], [844, 390], [390, 844], [320, 568], [2560, 1080]] as const)
      for (const l of LEVELS) {
        const sim = new Sim(l);
        const p = pose();
        const aspect = w / h;
        const turned = sim.flat && aspect < 0.8;
        const [bw, bh] = turned ? [sim.h, sim.w] : [sim.w, sim.h];
        const safe = { top: 0.14, bottom: 0.15 };
        fit(p, sim, [bw, bh], aspect, safe);
        const cam = new PerspectiveCamera(p.fov, aspect, 0.5, 1000);
        cam.position.copy(p.pos);
        cam.lookAt(p.look);
        cam.updateMatrixWorld();
        const tilt = new Group();
        tilt.rotation.x = p.tilt;
        tilt.updateMatrixWorld();
        const corners = sim.flat
          ? [-1, 1].flatMap((x) => [-1, 1].map((y) => new Vector3((x * bw) / 2, (y * bh) / 2, 0)))
          : [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => new Vector3((x * sim.w) / 2, (y * sim.h) / 2, (z * sim.d) / 2))));
        for (const c of corners) {
          const q = c.applyMatrix4(tilt.matrixWorld).project(cam);
          expect(Math.abs(q.x), `${l.id} at ${w}x${h}`).toBeLessThanOrEqual(1);
          expect(q.y, `${l.id} at ${w}x${h}`).toBeLessThanOrEqual(1 - safe.top * 2 + 0.03);
          expect(q.y, `${l.id} at ${w}x${h}`).toBeGreaterThanOrEqual(-1 + safe.bottom * 2 - 0.03);
        }
      }
  });
});

describe('pointing', () => {
  const ray = (from: number[], to: number[]): [Vector3, Vector3] => {
    const o = new Vector3(...from);
    return [o, new Vector3(...to).sub(o).normalize()];
  };
  it('finds the cell on a flat board, and nothing far outside it', () => {
    const sim = new Sim(levelById('1-2')!);
    expect(pickCell(...ray([16, -10, 40], [5.5, 7.5, 0]), sim, 0)).toEqual([5, 7, 0]);
    expect(pickCell(...ray([16, -10, 40], [-9, 7, 0]), sim, 0)).toBeNull();
  });
  it('in a core, always answers with a cut that can be made', () => {
    const sim = new Sim(levelById('1-6')!);
    for (let n = 0; n < 3; n++)
      for (let k = 1; k < 8; k++) {
        const at = [sim.w / 2, sim.h / 2, sim.d / 2];
        at[n] = ([sim.w, sim.h, sim.d][n]! * k) / 8;
        const cell = pickCell(...ray([40, 30, 50], at), sim, n as Axis);
        expect(cell).not.toBeNull();
        expect(Math.abs(cell![n]! + 0.5 - at[n]!)).toBeLessThanOrEqual(1);
        expect(sim.canCut(...cell!)).toBeNull();
      }
  });
});
