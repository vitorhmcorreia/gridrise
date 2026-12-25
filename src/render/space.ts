import { Box3, Group, MathUtils, PerspectiveCamera, Ray, Vector3 } from 'three';
import type { Sim } from '../sim/sim';
import type { Axis } from '../sim/types';

/** The geometry between the window and the arena: where the camera stands, and what a pointer means. */
export interface Pose {
  pos: Vector3;
  look: Vector3;
  tilt: number;
  fov: number;
}
export const FOV = 40;

/**
 * Move the camera until the whole arena fits between the HUD bars, for any window shape.
 * `bw` and `bh` are the board's size as seen, and `safe` holds shares of the window's height.
 */
export function fit(pose: Pose, sim: Sim, [bw, bh]: readonly [number, number], aspect: number, safe: { top: number; bottom: number }): void {
  pose.fov = FOV;
  pose.tilt = sim.flat ? (aspect < 0.9 ? -0.3 : -0.6) : 0.34;
  const cam = new PerspectiveCamera(pose.fov, aspect, 0.5, 1000);
  const pitch = MathUtils.degToRad(aspect < 0.9 ? 7 : 11);
  const pts: Vector3[] = [];
  if (sim.flat) {
    const g = new Group();
    g.rotation.x = pose.tilt;
    g.updateMatrixWorld();
    for (const x of [-1, 1]) for (const y of [-1, 1]) pts.push(new Vector3((x * (bw + 0.8)) / 2, (y * (bh + 0.8)) / 2, 0).applyMatrix4(g.matrixWorld));
  } else {
    const r = Math.hypot(sim.w, sim.d) / 2;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      for (const y of [-1, 1]) {
        const v = new Vector3(Math.cos(a) * r, (y * sim.h) / 2, Math.sin(a) * r);
        pts.push(v.applyAxisAngle(new Vector3(1, 0, 0), pose.tilt));
      }
    }
  }
  const top = 1 - safe.top * 2;
  const bottom = -1 + safe.bottom * 2;
  let dist = 40;
  let ty = 0;
  const v = new Vector3();
  for (let i = 0; i < 24; i++) {
    cam.position.set(0, ty + Math.sin(pitch) * dist, Math.cos(pitch) * dist);
    cam.lookAt(0, ty, 0);
    cam.updateMatrixWorld();
    let x = 0;
    let lo = 9;
    let hi = -9;
    for (const p of pts) {
      v.copy(p).project(cam);
      x = Math.max(x, Math.abs(v.x));
      lo = Math.min(lo, v.y);
      hi = Math.max(hi, v.y);
    }
    dist *= Math.max(x / 0.95, (hi - lo) / (top - bottom)) ** 0.9;
    ty += ((hi + lo) / 2 - (top + bottom) / 2) * dist * Math.tan(MathUtils.degToRad(pose.fov / 2)) * 0.9;
  }
  pose.pos.copy(cam.position);
  pose.look.set(0, ty, 0);
}

/** The cell a ray points at, for a wall with this orientation. `o` and `d` are in arena space. */
export function pickCell(o: Vector3, d: Vector3, sim: Sim, normal: Axis): [number, number, number] | null {
  if (sim.flat) {
    const t = -o.z / d.z;
    const x = o.x + d.x * t;
    const y = o.y + d.y * t;
    const m = 1.6;
    if (t < 0 || x < -m || y < -m || x > sim.w + m || y > sim.h + m) return null;
    return [MathUtils.clamp(Math.floor(x), 0, sim.w - 1), MathUtils.clamp(Math.floor(y), 0, sim.h - 1), 0];
  }
  // Volume: first the room under the pointer, then slide the sheet along that room's own middle
  // line, to where the pointer's ray passes closest. Every aim is then a cut that can be made.
  const mid = new Vector3();
  let room = null;
  let least = Infinity;
  for (const r of sim.rooms()) {
    mid.set(r.lo[0] + r.hi[0], r.lo[1] + r.hi[1], r.lo[2] + r.hi[2]).multiplyScalar(0.5);
    const box = new Box3(new Vector3(...r.lo), new Vector3(...r.hi));
    const local = new Ray(o, d);
    const off = local.distanceToPoint(mid) / box.getSize(new Vector3()).length() + (local.intersectsBox(box) ? 0 : 10);
    if (off < least) {
      least = off;
      room = r;
    }
  }
  if (!room) return null;
  const { lo, hi } = room;
  mid.set(lo[0] + hi[0], lo[1] + hi[1], lo[2] + hi[2]).multiplyScalar(0.5);
  const ax = new Vector3().setComponent(normal, 1);
  const r = o.clone().sub(mid);
  const b = d.dot(ax);
  const den = 1 - b * b;
  if (den < 0.02) return null;
  const s = (ax.dot(r) - b * d.dot(r)) / den;
  const at = MathUtils.clamp(mid.getComponent(normal) + s, lo[normal] + 0.01, hi[normal] - 0.01);
  const hit = Math.abs(b) < 0.03 ? mid : o.clone().addScaledVector(d, (at - o.getComponent(normal)) / b);
  const cell = [0, 1, 2].map((k) => Math.floor(MathUtils.clamp(k === normal ? at : hit.getComponent(k), lo[k]! + 0.01, hi[k]! - 0.01))) as [number, number, number];
  return sim.nearestStart(normal, cell);
}
