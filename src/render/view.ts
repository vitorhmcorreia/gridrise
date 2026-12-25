import { Box3, Color, Group, MathUtils, PerspectiveCamera, Ray, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from 'three';
import type { ThemeId } from '../sim/levels';
import type { Sim } from '../sim/sim';
import { type Axis, type SimEvent } from '../sim/types';
import { Actors } from './actors';
import { Backdrop } from './backdrop';
import { Lines, Particles, Shape, Sprites } from './batch';
import { Board } from './board';
import { Post } from './post';
import { Governor, TIERS, type QualityName } from './quality';
import { G } from './shared';
import { BALL_COLORS, DANGER, HALF_COLORS, PICKUP_COLORS, THEMES, type Theme } from './themes';
import { Volume } from './volume';

export type Shot = 'menu' | 'play' | 'finish' | 'over';
export interface AimState {
  normal: Axis;
  cell: [number, number, number];
  ok: boolean;
}
export interface ViewSettings {
  quality: QualityName;
  shake: number;
  flash: boolean;
  scan: boolean;
}
interface Pose {
  pos: Vector3;
  look: Vector3;
  tilt: number;
  fov: number;
}

const WHITE = new Color(1, 1, 1);
const FOV = 40;

export class View {
  readonly gl: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(FOV, 1, 0.5, 1600);
  readonly post: Post;
  readonly governor = new Governor();
  private tilt = new Group();
  private spin = new Group();
  private content = new Group();
  private sprites = new Sprites(400);
  private lines = new Lines(700);
  private particles = new Particles(4096);
  private backdrop: Backdrop | null = null;
  private actors: Actors | null = null;
  private board: Board | null = null;
  private volume: Volume | null = null;
  private sim: Sim | null = null;
  theme: Theme = THEMES.sunset;
  shot: Shot = 'menu';
  private shotTime = 0;
  private rise = 0;
  private riseTo = 1;
  private lift = 0;
  private show = 1;
  private climb = 0;
  private trauma = 0;
  private flash = new Vector3();
  private aberration = 0;
  private warp = 0;
  private desat = 0;
  private yaw = 0;
  yawTo = 0;
  private parallax = new Vector2();
  private pointer = new Vector2();
  private look = new Vector3();
  private playPose: Pose = { pos: new Vector3(0, 6, 40), look: new Vector3(), tilt: -0.6, fov: FOV };
  private snap = true;
  /** True when the flat board is shown on its side, in tall windows. */
  turned = false;
  private css = { w: 1, h: 1 };
  /** Pixels at the top and bottom kept free for the HUD, which knows its own size. */
  private safe = { top: 90, bottom: 90 };
  settings: ViewSettings = { quality: 'auto', shake: 1, flash: true, scan: true };
  private ray = new Raycaster();

  constructor(canvas: HTMLCanvasElement) {
    this.gl = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false, depth: false });
    this.gl.setPixelRatio(1);
    this.gl.info.autoReset = false;
    this.post = new Post(this.gl);
    this.scene.add(this.tilt);
    this.tilt.add(this.spin);
    this.spin.add(this.content);
    this.content.add(this.sprites.mesh, this.lines.mesh, this.particles.mesh);
    this.resize();
  }

  resize(): void {
    const c = this.gl.domElement;
    const w = Math.max(1, c.clientWidth || window.innerWidth);
    const h = Math.max(1, c.clientHeight || window.innerHeight);
    this.css = { w, h };
    const q = this.settings.quality;
    const tier = q === 'auto' ? { mp: this.governor.mp, samples: this.governor.samples, particles: this.governor.mp < 0.8 ? 0.5 : 1 } : TIERS[q];
    const native = window.devicePixelRatio || 1;
    const ratio = Math.min(native, Math.sqrt((tier.mp * 1e6) / (w * h)));
    const bw = Math.max(2, Math.round(w * ratio));
    const bh = Math.max(2, Math.round(h * ratio));
    this.particles.density = tier.particles;
    this.gl.setSize(bw, bh, false);
    this.post.resize(bw, bh, tier.samples);
    G.uRes.value.set(bw, bh);
    (this.post.final.uniforms.uOut!.value as Vector2).set(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.frame();
  }

  /** The browser gave the graphics card back: everything on it has to be sent again. */
  restore(): void {
    this.post.reset();
    this.resize();
  }

  get bufferSize(): [number, number] {
    return [this.post.target.width, this.post.target.height];
  }

  applySettings(s: Partial<ViewSettings>): void {
    const was = this.settings.quality;
    Object.assign(this.settings, s);
    if (this.settings.quality !== was) this.governor.reset();
    this.resize();
  }

  // ------------------------------------------------------------- content

  setTheme(id: ThemeId): void {
    if (this.backdrop?.theme.id === id) return;
    if (this.backdrop) {
      this.scene.remove(this.backdrop.group);
      this.backdrop.dispose();
    }
    this.theme = THEMES[id];
    this.backdrop = new Backdrop(this.theme);
    this.scene.add(this.backdrop.group);
  }

  /** `quick` skips the entrance, for trying a level again. */
  load(sim: Sim, theme: ThemeId, quick = false): void {
    this.setTheme(theme);
    this.unload();
    this.sim = sim;
    if (sim.flat) {
      this.board = new Board(sim, this.theme);
      this.content.add(this.board.group);
    } else {
      this.volume = new Volume(sim, this.theme);
      this.content.add(this.volume.group);
    }
    this.actors = new Actors(sim);
    this.content.add(this.actors.group);
    this.particles.clear();
    // In a core nothing may hide a ball, so there they are drawn over everything.
    this.sprites.mesh.material.depthTest = sim.flat;
    this.rise = quick ? 0.55 : 0;
    this.riseTo = 1;
    this.lift = 0;
    this.desat = 0;
    this.yaw = sim.flat ? 0 : quick ? -0.62 : -0.62 - 0.9;
    this.yawTo = sim.flat ? 0 : -0.62;
    this.frame();
    this.warm();
  }

  /** Show something that happened before the level was loaded. */
  replay(e: SimEvent): void {
    this.board?.onEvent(e);
  }

  setSafe(safe: { top: number; bottom: number }): void {
    this.safe = safe;
    this.frame();
  }

  private unload(): void {
    for (const x of [this.board, this.volume, this.actors]) {
      if (!x) continue;
      this.content.remove(x.group);
      x.dispose();
    }
    this.board = null;
    this.volume = null;
    this.actors = null;
  }

  setShot(shot: Shot, snap = false): void {
    this.shot = shot;
    this.shotTime = 0;
    this.snap = snap;
    if (shot === 'finish') this.board?.finish();
  }

  /** Compile every shader for the loaded level now, rather than on first use during play. */
  private warm(): void {
    // Programs depend on the target they are compiled for, so bind the real one first.
    this.gl.setRenderTarget(this.post.target);
    this.gl.compile(this.scene, this.camera);
    this.gl.setRenderTarget(null);
  }

  // -------------------------------------------------------------- camera

  /** Move the camera until the whole arena fits between the HUD bars, for any window shape. */
  private frame(): void {
    const { sim } = this;
    if (!sim) return;
    const aspect = this.css.w / this.css.h;
    const pose = this.playPose;
    // A wide board in a tall window would be tiny, so it is turned a quarter to fill the height.
    this.turned = sim.flat && aspect < 0.8;
    this.board?.setTurned(this.turned);
    this.content.rotation.z = this.turned ? Math.PI / 2 : 0;
    if (this.turned) this.content.position.set(sim.h / 2, -sim.w / 2, 0);
    else this.content.position.set(-sim.w / 2, -sim.h / 2, sim.flat ? 0 : -sim.d / 2);
    const [bw, bh] = this.turned ? [sim.h, sim.w] : [sim.w, sim.h];
    // A core turns, so its lowest corner needs some air above the bar.
    const safe = { top: this.safe.top / this.css.h, bottom: Math.min(0.4, this.safe.bottom / this.css.h + (sim.flat ? 0 : 0.02)) };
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

  private pose(): Pose {
    const t = this.shotTime;
    const p = this.playPose;
    const wide = this.css.w / this.css.h > 1.1;
    if (this.shot === 'menu') {
      const a = Math.sin(t * 0.07) * 0.22 + (wide ? 0.16 : 0);
      return { pos: new Vector3(Math.sin(a) * 34 + (wide ? -5 : 0), 9 + Math.sin(t * 0.11) * 1.5, Math.cos(a) * 34), look: new Vector3(wide ? -7 : 0, wide ? 3.5 : 7, -4), tilt: -1.22, fov: wide ? 46 : 58 };
    }
    if (this.shot === 'finish' && this.sim?.flat) {
      const a = t * 0.09 - 0.42;
      return { pos: new Vector3(Math.sin(a) * 26, 7.2 + t * 0.22, Math.cos(a) * 24), look: new Vector3(0, 4.6, -10), tilt: -1.42, fov: 48 };
    }
    if (this.shot === 'over') return { pos: p.pos.clone().multiplyScalar(1.1), look: p.look, tilt: p.tilt - 0.12, fov: p.fov };
    return p;
  }

  private moveCamera(dt: number): void {
    const p = this.pose();
    const k = this.snap ? 1 : 1 - Math.exp(-dt * (this.shot === 'play' ? 3.4 : 1.5));
    this.snap = false;
    const cam = this.camera;
    cam.position.sub(this.offset);
    cam.position.lerp(p.pos, k);
    this.look.lerp(p.look, k);
    cam.fov += (p.fov - cam.fov) * k;
    this.tilt.rotation.x += (p.tilt - this.tilt.rotation.x) * k;
    this.parallax.lerp(this.pointer, 1 - Math.exp(-dt * 4));
    if (!this.sim?.flat) {
      if (this.shot === 'finish') this.yawTo += dt * 0.35;
      this.yaw += (this.yawTo - this.yaw) * (1 - Math.exp(-dt * 7));
      this.spin.rotation.y = this.yaw + (this.shot === 'play' ? Math.sin(G.uTime.value * 0.45) * 0.035 : 0);
    } else this.spin.rotation.y = 0;
    this.trauma = Math.max(0, this.trauma - dt * 1.5);
    const s = this.trauma ** 2 * this.settings.shake;
    const t = G.uTime.value * 31;
    this.offset.set(this.parallax.x * 0.9 + s * 1.5 * Math.sin(t * 1.1), this.parallax.y * 0.5 + s * 1.2 * Math.sin(t * 1.37 + 2), 0);
    cam.position.add(this.offset);
    cam.lookAt(this.look);
    cam.rotateZ(s * 0.03 * Math.sin(t * 0.9 + 1));
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
  private offset = new Vector3();

  setPointer(x: number, y: number): void {
    this.pointer.set((x / this.css.w) * 2 - 1, -((y / this.css.h) * 2 - 1));
  }

  // ------------------------------------------------------------- picking

  /** Which cell is under this screen position, for a wall with this orientation? */
  pick(px: number, py: number, normal: Axis): [number, number, number] | null {
    const { sim } = this;
    if (!sim) return null;
    const ndc = new Vector2((px / this.css.w) * 2 - 1, -((py / this.css.h) * 2 - 1));
    this.ray.setFromCamera(ndc, this.camera);
    this.content.updateWorldMatrix(true, false);
    const inv = this.content.matrixWorld.clone().invert();
    const o = this.ray.ray.origin.clone().applyMatrix4(inv);
    const d = this.ray.ray.direction.clone().transformDirection(inv);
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

  /** Where a point of the arena lands on screen, in CSS pixels. */
  project(p: readonly number[]): [number, number] {
    const v = new Vector3(p[0], p[1], this.sim?.flat ? 0.6 : p[2]);
    this.content.localToWorld(v);
    v.project(this.camera);
    return [((v.x + 1) / 2) * this.css.w, ((1 - v.y) / 2) * this.css.h];
  }

  /** On screen, does this axis run right (1) or left (-1)? Upward counts as right. */
  facing(axis: Axis): number {
    const { sim } = this;
    if (!sim) return 1;
    const a = [sim.w / 2, sim.h / 2, sim.d / 2];
    const b = [...a];
    b[axis]! += 1;
    const [x0, y0] = this.project(a);
    const [x1, y1] = this.project(b);
    return x1 - x0 - (y1 - y0) * 0.4 < 0 ? -1 : 1;
  }

  /** Horizontal screen position from -1 to 1, for stereo sound. */
  pan(p: readonly number[]): number {
    return MathUtils.clamp((this.project(p)[0] / this.css.w) * 2 - 1, -1, 1);
  }

  // ------------------------------------------------------------- effects

  private kick(trauma: number, aberration = 0): void {
    this.trauma = Math.min(1, this.trauma + trauma);
    this.aberration = Math.max(this.aberration, aberration);
  }
  private blaze(c: Color, k: number): void {
    if (!this.settings.flash) k *= 0.15;
    this.flash.set(c.r * k, c.g * k, c.b * k);
  }

  onEvent(e: SimEvent): void {
    const { sim, actors, particles: fx } = this;
    if (!sim || !actors) return;
    this.board?.onEvent(e);
    this.volume?.onEvent(e);
    const up = (p: readonly number[]): number[] => (sim.flat ? [p[0]!, p[1]!, 0.55] : [...p]);
    switch (e.t) {
      case 'bounce': {
        const c = BALL_COLORS[e.kind];
        actors.flash(e.ball, 0.9);
        for (let i = 0; i < (e.kind === 'heavy' ? 12 : 5); i++) {
          const v = [(Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, sim.flat ? Math.random() * 6 : (Math.random() - 0.5) * 9];
          v[e.axis] = -e.dir * (2 + Math.random() * 7);
          fx.emit(up(e.p), v, c, 2.4, 0.35 + Math.random() * 0.25, 0.09, 3);
        }
        if (e.kind === 'heavy') this.kick(0.16);
        break;
      }
      case 'clack':
        fx.burst(up(e.p), 8, 8, WHITE, 1.8, 0.35, 0.09);
        actors.pop(up(e.p), WHITE, 0.9);
        break;
      case 'cutStart':
        fx.burst(up(e.p), 14, 9, HALF_COLORS[0], 2, 0.4, 0.1);
        fx.burst(up(e.p), 14, 9, HALF_COLORS[1], 2, 0.4, 0.1);
        actors.pop(up(e.p), WHITE, 1.4);
        break;
      case 'halfDone': {
        const c = HALF_COLORS[e.half % 2]!;
        const step = Math.max(1, Math.floor(e.cells.length / 36));
        for (let i = 0; i < e.cells.length; i += step) {
          const q = sim.xyz(e.cells[i]!);
          const v = [(Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, sim.flat ? 3 + Math.random() * 6 : (Math.random() - 0.5) * 3];
          v[e.normal]! += (Math.random() - 0.5) * 9;
          fx.emit(up([q[0] + 0.5, q[1] + 0.5, q[2] + 0.5]), v, c, 2.2, 0.5 + Math.random() * 0.4, 0.1, 2.4);
        }
        this.kick(0.12);
        break;
      }
      case 'halfBroken': {
        const c = e.shielded ? PICKUP_COLORS.shield : DANGER;
        fx.burst(up(e.p), 90, 22, c, 3, 0.9, 0.16);
        fx.burst(up(e.p), 26, 12, WHITE, 3, 0.5, 0.13);
        const step = Math.max(1, Math.floor(e.cells.length / 60));
        for (let i = 0; i < e.cells.length; i += step) {
          const q = sim.xyz(e.cells[i]!);
          fx.burst(up([q[0] + 0.5, q[1] + 0.5, q[2] + 0.5]), 3, 8, c, 2.4, 0.7, 0.12);
        }
        actors.pop(up(e.p), c, 6);
        actors.pop(up(e.p), WHITE, 3);
        actors.flash(e.ball, 1.6);
        this.kick(e.shielded ? 0.4 : 0.8, e.shielded ? 0.008 : 0.02);
        this.blaze(c, e.shielded ? 0.12 : 0.3);
        const [sx, sy] = this.project(e.p);
        (this.post.final.uniforms.uFocus!.value as Vector2).set(sx / this.css.w, 1 - sy / this.css.h);
        this.warp = e.shielded ? 0.02 : 0.05;
        break;
      }
      case 'capture': {
        const k = Math.min(1, e.gain * 3);
        const step = Math.max(1, Math.floor(e.cells.length / (60 + 90 * k)));
        for (let i = 0; i < e.cells.length; i += step) {
          const q = sim.xyz(e.cells[i]!);
          const c = this.theme.windows[i % 3]!;
          fx.emit(up([q[0] + Math.random(), q[1] + Math.random(), q[2] + Math.random()]), [(Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, sim.flat ? 7 + Math.random() * 11 : (Math.random() - 0.5) * 6], c, 1.9, 0.7 + Math.random() * 0.7, 0.13, 1.6);
        }
        this.kick(0.12 + k * 0.4, 0.003 + k * 0.007);
        this.blaze(this.theme.rim, 0.03 + k * 0.1);
        break;
      }
      case 'near':
        actors.pop(up(e.p), PICKUP_COLORS.overclock, 2.2);
        break;
      case 'pickupTake':
        fx.burst(up(e.pickup.p), 46, 14, PICKUP_COLORS[e.pickup.kind], 2.8, 0.8, 0.14);
        actors.pop(up(e.pickup.p), PICKUP_COLORS[e.pickup.kind], 4);
        if (e.pickup.kind === 'freeze') this.blaze(PICKUP_COLORS.freeze, 0.14);
        break;
      case 'wellOut':
        fx.burst(up(e.p), 120, 20, this.theme.rim, 3, 1.1, 0.16);
        actors.pop(up(e.p), this.theme.rim, 9);
        this.kick(0.4, 0.01);
        break;
      case 'split':
        fx.burst(up(e.p), 40, 13, BALL_COLORS.splitter, 2.6, 0.6, 0.13);
        break;
      case 'won':
        this.kick(0.5, 0.014);
        this.blaze(WHITE, 0.3);
        break;
      case 'lost':
        this.kick(0.9, 0.03);
        break;
      default:
    }
  }

  // -------------------------------------------------------------- render

  beforeStep(): void {
    this.actors?.before();
  }

  private drawAim(aim: AimState): void {
    const sim = this.sim!;
    const { lines, sprites } = this;
    const a = aim.normal === 0 ? 1 : 0;
    const [x, y] = aim.cell;
    const z = 0.32;
    const c = [x + 0.5, y + 0.5, z];
    if (aim.ok) {
      // One line per half, reaching exactly as far as the wall will.
      sim.plan(aim.normal, x, y, 0).forEach((h, k) => {
        const last = sim.xyz(h.cells[h.cells.length - 1]!);
        const low = last[a]! < aim.cell[a]!;
        const end = [...c];
        end[a] = last[a]! + (low ? 0 : 1);
        const col = HALF_COLORS[low ? 0 : 1];
        if (!low && k === 0 && last[a] === aim.cell[a]) end[a] = c[a]! + 0.5;
        for (const o of [-0.42, 0.42]) {
          const p = [...c];
          const q = [...end];
          p[aim.normal]! += o;
          q[aim.normal]! += o;
          lines.add(p, q, col, 0.75, 1.3);
        }
        lines.add(c, end, col, 0.55, 2.4, 0.9);
      });
      this.board!.field.glow(c[0]!, c[1]!, WHITE, 0.35, 2.4);
    }
    sprites.add(c[0]!, c[1]!, z, 0.95, aim.ok ? WHITE : DANGER, 1.5, Shape.Cross, 0, 0.6);
  }

  /** The coach's suggestion: a pulsing target on the exact spot, and the wall it would build. */
  private drawMark(m: { normal: Axis; cell: [number, number, number] }): void {
    const [x, y] = m.cell;
    const k = (G.uTime.value * 2.2) % 1;
    const t = 0.5 + 0.5 * Math.sin(G.uTime.value * 22);
    this.sprites.add(x + 0.5, y + 0.5, 0.6, 1.1 + 2.6 * (1 - k), PICKUP_COLORS.overclock, 2.2 * k, Shape.Ring, 0, 0.8);
    this.sprites.add(x + 0.5, y + 0.5, 0.6, 1.25, PICKUP_COLORS.overclock, 2 + t, Shape.Ring, 0, 0.8);
    this.sprites.add(x + 0.5, y + 0.5, 0.6, 3.2, PICKUP_COLORS.overclock, 0.5, Shape.Glow, 0, 0.8);
    this.drawAim({ normal: m.normal, cell: m.cell, ok: true });
  }

  render(dt: number, alpha: number, aim: AimState | null, beat: number, real: number, mark: { normal: Axis; cell: [number, number, number] } | null = null): void {
    const { sim, actors } = this;
    this.shotTime += real;
    G.uTime.value += dt;
    G.uBeat.value = beat;
    this.moveCamera(real);
    this.rise += Math.max(0, this.riseTo - this.rise) > 0 ? real / 1.5 : 0;
    this.rise = Math.min(this.rise, this.riseTo);
    const won = this.shot === 'finish';
    this.lift += ((won ? 1 : 0) - this.lift) * (1 - Math.exp(-real * 1.3));
    this.desat += ((this.shot === 'over' ? 0.75 : 0) - this.desat) * (1 - Math.exp(-real * 2.5));
    const showing = this.shot === 'menu' || won ? 1 : 0;
    this.show += (showing - this.show) * (1 - Math.exp(-real * 1.1));
    this.climb += ((sim?.pct ?? 0) - this.climb) * (1 - Math.exp(-real * 1.6));
    this.backdrop?.update(this.lift + beat * 0.12, this.show, this.climb);

    this.sprites.begin();
    this.lines.begin();
    if (sim && actors) {
      const eye = this.content.worldToLocal(this.camera.position.clone());
      const view = sim.flat ? new Vector3(0, 0, 1) : eye.clone().sub(new Vector3(sim.w / 2, sim.h / 2, sim.d / 2)).normalize();
      actors.update(dt, alpha, won ? 0 : this.rise, this.sprites, this.board, view);
      if (sim.cut && sim.status === 'play') this.sparks(sim, dt);
      if (this.board) {
        if (aim && !sim.cut) this.drawAim(aim);
        if (mark && !sim.cut) this.drawMark(mark);
        this.board.zones(this.rise, this.lines, this.sprites);
        this.board.update(dt, this.rise, this.lift);
      }
      this.volume?.update(dt, this.rise, this.lift, this.lines, this.sprites, eye.toArray(), aim);
    }
    this.sprites.end();
    this.lines.end();
    this.particles.flush();

    const u = this.post.final.uniforms;
    this.flash.multiplyScalar(Math.exp(-real * 7));
    this.aberration *= Math.exp(-real * 4.5);
    this.warp *= Math.exp(-real * 4);
    this.moodLight(real);
    (u.uFlash!.value as Vector3).copy(this.flash);
    u.uAberration!.value = 0.0011 + this.aberration;
    u.uWarp!.value = this.settings.shake > 0 ? this.warp : 0;
    u.uDesat!.value = this.desat;
    u.uScan!.value = this.settings.scan ? 0.8 : 0;
    u.uTime!.value = G.uTime.value % 100;
    u.uBloom!.value = 0.82 + beat * 0.06;
    this.gl.info.reset();
    this.post.render(this.scene, this.camera, true);
  }

  private edge = new Vector3();
  /** Colour the rim of the screen with whatever state matters most right now. */
  private moodLight(dt: number): void {
    const { sim } = this;
    const goal = new Vector3();
    if (sim && this.shot === 'play' && sim.status === 'play') {
      const set = (c: Color, k: number) => goal.set(c.r * k, c.g * k, c.b * k);
      const throb = 0.7 + 0.3 * Math.sin(G.uTime.value * 7);
      if (sim.freeze > 0) set(PICKUP_COLORS.freeze, 0.3);
      else if (sim.overclock > 0) set(PICKUP_COLORS.overclock, 0.22);
      else if (sim.lives === 1 || sim.timeLeft < 10) set(DANGER, 0.34 * throb);
    }
    this.edge.lerp(goal, 1 - Math.exp(-dt * 6));
    (this.post.final.uniforms.uEdge!.value as Vector3).copy(this.edge);
  }

  private sparkClock = 0;
  /** Welding sparks at the leading edge of each growing half. */
  private sparks(sim: Sim, dt: number): void {
    const cut = sim.cut!;
    this.sparkClock += dt * 130;
    const n = Math.floor(this.sparkClock);
    this.sparkClock -= n;
    cut.halves.forEach((h, k) => {
      if (h.state !== 'growing' || !h.grown) return;
      const col = HALF_COLORS[k % 2]!;
      if (sim.flat) {
        const [x0, y0, x1, y1] = Board.liveRect(sim, h, cut.normal, cut.origin, k);
        const tip = this.board!.tip({ x0, y0, x1, y1 }, cut.normal, k);
        // Show what each hunter has locked on to.
        for (const b of sim.balls) {
          if (b.kind !== 'hunter') continue;
          const near = [MathUtils.clamp(b.p[0], x0, x1), MathUtils.clamp(b.p[1], y0, y1), 0.5];
          this.lines.add([b.p[0], b.p[1], 0.5], near, BALL_COLORS.hunter, 0.9, 1.6, 0.7);
        }
        this.sprites.add(tip[0], tip[1], 0.5, 1.7 + Math.random() * 0.5, col, 1.8, Shape.Glow, 0, 0.6);
        this.sprites.add(tip[0], tip[1], 0.5, 0.7, WHITE, 2.2, Shape.Glow, 0, 0.7);
        for (let i = 0; i < n; i++) this.particles.emit([tip[0], tip[1], 0.5], [(Math.random() - 0.5) * 15, (Math.random() - 0.5) * 15, Math.random() * 11], Math.random() < 0.4 ? WHITE : col, 2.4, 0.2 + Math.random() * 0.35, 0.075, 3);
      } else {
        for (let i = 0; i < n * 2; i++) {
          const j = Math.max(0, h.grown - 1 - Math.floor(Math.random() * 14));
          const q = sim.xyz(h.cells[j]!);
          const v = [0, 1, 2].map(() => (Math.random() - 0.5) * 8);
          this.particles.emit([q[0] + 0.5, q[1] + 0.5, q[2] + 0.5], v, HALF_COLORS[0], 2, 0.35, 0.08, 3);
        }
      }
    });
  }
}
