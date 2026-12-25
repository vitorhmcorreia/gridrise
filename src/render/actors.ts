import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  DodecahedronGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  Mesh,
  OctahedronGeometry,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Object3D,
} from 'three';
import { FLICKER_DARK, FLICKER_LIT, type Sim } from '../sim/sim';
import type { Ball, BallKind, PickupKind } from '../sim/types';
import { Shape, type Sprites } from './batch';
import type { Board } from './board';
import { G } from './shared';
import { BALL_COLORS, PICKUP_COLORS } from './themes';

const TRAIL = 34;
const MAX = 16;
const FLICKER_CYCLE = FLICKER_LIT + FLICKER_DARK;

const ICON: Record<PickupKind, number> = {
  freeze: Shape.Snow,
  overclock: Shape.Chevron,
  shield: Shape.Shield,
  life: Shape.Plus,
  data: Shape.Diamond,
};

interface Actor {
  id: number;
  kind: BallKind;
  root: Group;
  mat: ShaderMaterial;
  prev: Vector3;
  pos: Vector3;
  trail: Float32Array;
  len: number;
  spin: Vector3;
  flash: number;
  shown: number;
}

/** One geometry set per ball type. Shape and colour both tell the player what a ball does. */
const SHAPES: Record<BallKind, () => BufferGeometry[]> = {
  ion: () => [new SphereGeometry(0.86, 24, 16), new TorusGeometry(1.06, 0.07, 6, 32)],
  surge: () => [new OctahedronGeometry(1.15).scale(0.62, 1.35, 0.62), new OctahedronGeometry(1.15).scale(1.35, 0.62, 0.62)],
  flicker: () => [new TorusGeometry(0.82, 0.2, 10, 28), new IcosahedronGeometry(0.42, 1)],
  heavy: () => [new DodecahedronGeometry(1)],
  hunter: () => [new ConeGeometry(0.82, 2, 4).translate(0, 0.15, 0)],
  splitter: () => [
    new SphereGeometry(0.9, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2 - 0.12).translate(0, 0.12, 0),
    new SphereGeometry(0.9, 20, 12, 0, Math.PI * 2, Math.PI / 2 + 0.12, Math.PI / 2).translate(0, -0.12, 0),
  ],
};
const cache = new Map<BallKind, BufferGeometry[]>();
const shapes = (k: BallKind) => {
  let g = cache.get(k);
  if (!g) cache.set(k, (g = SHAPES[k]()));
  return g;
};

const UP = new Vector3(0, 1, 0);

/** Balls, their trails and the pickups. */
export class Actors {
  readonly group = new Group();
  private list: Actor[] = [];
  private ribbon: Mesh<BufferGeometry, ShaderMaterial>;
  private pos: BufferAttribute;
  private col: BufferAttribute;
  private tmp = { a: new Vector3(), b: new Vector3(), c: new Vector3(), q: new Quaternion() };
  private pops: { p: number[]; at: number; col: Color; size: number }[] = [];

  constructor(private sim: Sim) {
    const n = MAX * TRAIL * 2;
    const geo = new BufferGeometry();
    this.pos = new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage) as BufferAttribute;
    this.col = new BufferAttribute(new Float32Array(n * 4), 4).setUsage(DynamicDrawUsage) as BufferAttribute;
    geo.setAttribute('position', this.pos);
    geo.setAttribute('color', this.col);
    const idx: number[] = [];
    for (let b = 0; b < MAX; b++)
      for (let i = 0; i < TRAIL - 1; i++) {
        const k = (b * TRAIL + i) * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    geo.setIndex(idx);
    this.ribbon = new Mesh(
      geo,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        vertexShader: `attribute vec4 color; varying vec4 vC; void main(){ vC = color; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: `varying vec4 vC; void main(){ float e = 1.-abs(vC.a); gl_FragColor = vec4(vC.rgb*e*(.35+e), 1.); }`,
      }),
    );
    this.ribbon.frustumCulled = false;
    this.ribbon.renderOrder = 9;
    this.group.add(this.ribbon);
    this.sync();
  }

  private z(b: Ball): number {
    return this.sim.flat ? Math.max(0.55, b.r * 0.95) : b.p[2];
  }

  private sync(): void {
    for (const b of this.sim.balls) {
      const a = this.list.find((x) => x.id === b.id);
      if (a && a.kind === b.kind) continue;
      if (a) {
        this.group.remove(a.root);
        a.mat.dispose();
        this.list = this.list.filter((x) => x !== a);
      }
      const mat = new ShaderMaterial({
        transparent: true,
        depthTest: this.sim.flat,
        uniforms: { uTime: G.uTime, uCol: { value: BALL_COLORS[b.kind].clone() }, uDark: { value: 0 }, uFlash: { value: 0 }, uIce: { value: 0 } },
        vertexShader: `varying vec3 vN, vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
        fragmentShader: /* glsl */ `uniform vec3 uCol; uniform float uDark, uFlash, uIce, uTime; varying vec3 vN, vV;
          void main(){ float f = clamp(dot(normalize(vN), vV), 0., 1.); vec3 c = mix(uCol, vec3(.55,.9,1.), uIce*.7);
            vec3 hot = c*(1.1 + 1.6*pow(1.-f, 1.6)) + vec3(1.)*pow(f, 4.)*.8 + c*uFlash*3.; float a = mix(1., .16 + .5*pow(1.-f, 2.), uDark); gl_FragColor = vec4(mix(hot, c*.7, uDark), a); }`,
      });
      const root = new Group();
      for (const g of shapes(b.kind)) {
        const m = new Mesh(g, mat);
        if (!this.sim.flat) m.renderOrder = 14;
        root.add(m);
      }
      root.scale.setScalar(b.r);
      this.group.add(root);
      const pos = new Vector3(b.p[0], b.p[1], this.z(b));
      this.list.push({
        id: b.id,
        kind: b.kind,
        root,
        mat,
        prev: pos.clone(),
        pos,
        trail: new Float32Array(TRAIL * 3),
        len: 0,
        spin: new Vector3(Math.random(), Math.random(), Math.random()),
        flash: 0,
        shown: a ? 1 : 0,
      });
    }
  }

  flash(id: number, power = 1): void {
    const a = this.list.find((x) => x.id === id);
    if (a) a.flash = power;
  }

  pop(p: readonly number[], col: Color, size: number): void {
    this.pops.push({ p: [...p], at: G.uTime.value, col, size });
    if (this.pops.length > 24) this.pops.shift();
  }

  /** Remember where everything was, before the simulation takes its fixed steps. */
  before(): void {
    for (const b of this.sim.balls) this.list.find((x) => x.id === b.id)?.prev.set(b.p[0], b.p[1], this.z(b));
  }

  update(dt: number, alpha: number, rise: number, sprites: Sprites, board: Board | null, view: Vector3): void {
    this.sync();
    const { a: dir, b: side, c: at, q } = this.tmp;
    const { sim } = this;
    const frozen = sim.freeze > 0 ? 1 : 0;
    const visible = Math.max(0, Math.min(1, rise * 2 - 1));
    G.uBallCount.value = this.list.length;
    this.list.forEach((a, i) => {
      const b = sim.balls.find((x) => x.id === a.id);
      if (!b) return;
      a.shown = Math.min(1, a.shown + dt * 3) * (visible > 0 ? 1 : 0);
      const cur = this.z(b);
      a.pos.set(a.prev.x + (b.p[0] - a.prev.x) * alpha, a.prev.y + (b.p[1] - a.prev.y) * alpha, a.prev.z + (cur - a.prev.z) * alpha);
      a.flash *= Math.exp(-dt * 7);
      a.root.position.copy(a.pos);
      const col = BALL_COLORS[a.kind];
      const u = a.mat.uniforms;
      u.uFlash!.value = a.flash;
      u.uDark!.value += ((b.dark ? 1 : 0) - (u.uDark!.value as number)) * Math.min(1, dt * 14);
      u.uIce!.value += (frozen - (u.uIce!.value as number)) * Math.min(1, dt * 8);
      const dark = u.uDark!.value as number;
      a.root.scale.setScalar(b.r * a.shown * (1 + a.flash * 0.3));
      if (a.kind === 'hunter') {
        dir.set(b.v[0], b.v[1], b.v[2]).normalize();
        a.root.quaternion.slerp(q.setFromUnitVectors(UP, dir), Math.min(1, dt * 12));
      } else {
        const w = dt * (frozen ? 0.4 : 1) * (a.kind === 'heavy' ? 1.1 : a.kind === 'surge' ? 4 * b.boost : 2.4);
        a.root.rotateX(a.spin.x * w);
        a.root.rotateY((0.6 + a.spin.y) * w);
        a.root.rotateZ(a.spin.z * w * 0.7);
      }
      // Trail
      const t = a.trail;
      if (a.len === 0) for (let k = 0; k < TRAIL; k++) t.set([a.pos.x, a.pos.y, a.pos.z], k * 3);
      const moved = Math.hypot(a.pos.x - t[3]!, a.pos.y - t[4]!, a.pos.z - t[5]!);
      if (moved > 0.2 || a.len === 0) {
        t.copyWithin(3, 0, (TRAIL - 1) * 3);
        a.len++;
      }
      t[0] = a.pos.x;
      t[1] = a.pos.y;
      t[2] = a.pos.z;
      const heat = (a.kind === 'surge' ? b.boost : 1) * (1 - dark * 0.85) * a.shown;
      for (let k = 0; k < TRAIL; k++) {
        const n = Math.min(TRAIL - 1, k + 1);
        const m = Math.max(0, k - 1);
        dir.set(t[m * 3]! - t[n * 3]!, t[m * 3 + 1]! - t[n * 3 + 1]!, t[m * 3 + 2]! - t[n * 3 + 2]!);
        at.set(t[k * 3]!, t[k * 3 + 1]!, t[k * 3 + 2]!);
        side.crossVectors(dir, view);
        if (side.lengthSq() < 1e-8) side.set(0, 0, 0);
        const f = 1 - k / (TRAIL - 1);
        side.normalize().multiplyScalar(b.r * (0.25 + 0.65 * f));
        const v = (i * TRAIL + k) * 2;
        this.pos.setXYZ(v, at.x + side.x, at.y + side.y, at.z + side.z);
        this.pos.setXYZ(v + 1, at.x - side.x, at.y - side.y, at.z - side.z);
        const p = f ** 1.5 * 1.7 * heat;
        this.col.setXYZW(v, col.r * p, col.g * p, col.b * p, 1);
        this.col.setXYZW(v + 1, col.r * p, col.g * p, col.b * p, -1);
      }
      const lit = (1 - dark * 0.9) * a.shown;
      if (i < 16) {
        G.uBalls.value[i]!.set(a.pos.x, a.pos.y, a.pos.z, lit * (1 + a.flash));
        G.uBallColors.value[i]!.copy(col);
      }
      sprites.add(a.pos.x, a.pos.y, a.pos.z, b.r * (3.1 + a.flash), col, 0.6 * lit, Shape.Glow, 0, 0.3);
      // A dark flicker carries a clock that runs out as it comes back.
      if (a.kind === 'flicker' && b.dark) sprites.add(a.pos.x, a.pos.y, a.pos.z, b.r * 2.1, col, 1.1, Shape.Timer, 1 - ((b.phase % FLICKER_CYCLE) - FLICKER_LIT) / FLICKER_DARK, 0.3);
      board?.field.glow(a.pos.x, a.pos.y, col, (1.5 + a.flash * 2.5) * lit, a.kind === 'heavy' ? 4.4 : 3.2);
    });
    for (let v = this.list.length * TRAIL * 2; v < MAX * TRAIL * 2; v++) this.pos.setXYZ(v, 0, 0, 0);
    this.ribbon.visible = visible > 0;
    this.pos.needsUpdate = this.col.needsUpdate = true;

    for (const p of sim.pickups) {
      const col = PICKUP_COLORS[p.kind];
      const z = sim.flat ? 0.9 + Math.sin(p.age * 3) * 0.12 : p.p[2];
      const grow = Math.min(1, p.age * 4) * (p.life - p.age < 3 ? 0.75 + 0.25 * Math.sin(p.age * 18) : 1);
      sprites.add(p.p[0], p.p[1], z, 1.15 * grow, col, 1.5, Shape.Timer, 1 - p.age / p.life, 0.6);
      sprites.add(p.p[0], p.p[1], z, 0.85 * grow, col, 2.1, ICON[p.kind], 0, 0.6);
      sprites.add(p.p[0], p.p[1], z, 2.6 * grow, col, 0.35, Shape.Glow, 0, 0.5);
      board?.field.glow(p.p[0], p.p[1], col, 0.9 * grow, 3);
    }
    this.pops = this.pops.filter((p) => {
      const k = (G.uTime.value - p.at) / 0.55;
      if (k >= 1) return false;
      sprites.add(p.p[0]!, p.p[1]!, sim.flat ? 0.6 : p.p[2]!, p.size * (0.2 + 1.2 * Math.sqrt(k)), p.col, 2 * (1 - k) ** 2, Shape.Ring, 0, 0.5);
      return true;
    });
  }

  dispose(): void {
    this.list.forEach((a) => a.mat.dispose());
    this.ribbon.geometry.dispose();
    this.ribbon.material.dispose();
  }
  get root(): Object3D {
    return this.group;
  }
}
