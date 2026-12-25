import { AdditiveBlending, BackSide, BoxGeometry, Color, DoubleSide, FrontSide, Group, Mesh, NormalBlending, PlaneGeometry, ShaderMaterial, Vector2, Vector3 } from 'three';
import type { Sim } from '../sim/sim';
import type { Axis, CutHalf, SimEvent } from '../sim/types';
import type { Lines, Sprites } from './batch';
import { Shape } from './batch';
import { G, NOISE } from './shared';
import { DANGER, HALF_COLORS, type Theme } from './themes';

type BoxMesh = Mesh<BoxGeometry, ShaderMaterial>;
type Values = Record<string, unknown>;
interface Room {
  mesh: BoxMesh;
  own: { uLo: Vector3; uHi: Vector3; uHot: number };
  /** Current bounds, easing towards the target ones: captured walls slam shut. */
  lo: Vector3;
  hi: Vector3;
  toLo: Vector3;
  toHi: Vector3;
  at: number;
}
interface Crystal {
  mesh: BoxMesh;
  lo: number[];
  hi: number[];
  at: number;
}
const glow = { transparent: true, depthWrite: false, blending: AdditiveBlending } as const;
const UNIT = new BoxGeometry(1, 1, 1);

/**
 * A mesh that shares its material and brings its own uniform values. A material of its own would
 * cost the renderer up to 40 ms on first use, right at the capture the player is waiting for.
 */
function sharing(material: ShaderMaterial, own: Values): BoxMesh {
  const mesh = new Mesh(UNIT, material);
  mesh.onBeforeRender = () => {
    for (const k in own) material.uniforms[k]!.value = own[k];
    material.uniformsNeedUpdate = true;
  };
  return mesh;
}

/**
 * The 3D arena. The space the balls can still reach is a bright room with a solid grid on its
 * far walls. Everything captured turns into dark crystal, so what is left to cut is always the
 * brightest thing on screen.
 */
export class Volume {
  readonly group = new Group();
  private rooms: Room[] = [];
  private crystals: Crystal[] = [];
  private sheet: Mesh<PlaneGeometry, ShaderMaterial>;
  private ghost: Mesh<PlaneGeometry, ShaderMaterial>;
  private broken = { at: -9, lo: [0, 0, 0], hi: [0, 0, 0] };
  private uRise = { value: 0 };
  private quad = new PlaneGeometry(1, 1);
  private uLift = { value: 0 };
  private roomMat: ShaderMaterial;
  private crystalMat: ShaderMaterial;

  constructor(private sim: Sim, private theme: Theme) {
    const sheetMat = (ghost: boolean) =>
      new ShaderMaterial({
        ...glow,
        side: DoubleSide,
        uniforms: { ...G, uSpan: { value: new Vector2(1, 1) }, uOrigin: { value: new Vector2() }, uReach: { value: 0 }, uA: { value: HALF_COLORS[0].clone() }, uB: { value: HALF_COLORS[0].clone() }, uGhost: { value: ghost ? 1 : 0 } },
        vertexShader: `uniform vec2 uSpan; varying vec2 vP; void main(){ vP = (position.xy+.5)*uSpan; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: /* glsl */ `${NOISE}
          uniform vec2 uSpan, uOrigin; uniform float uReach, uGhost, uTime; uniform vec3 uA, uB; varying vec2 vP;
          void main(){ vec2 q = min(vP, uSpan-vP); float e = max(min(q.x,q.y), 0.); float rim = exp(-e*7.); float mesh = max(gridLine(vP.x,.06), gridLine(vP.y,.06));
            if(uGhost > .5){ float s = smoothstep(.4,.6,fract((vP.x+vP.y)*.5 - uTime*.8)); gl_FragColor = vec4(uA*(.07 + .07*s + rim*.55 + mesh*.08), 1.); return; }
            vec2 o = abs(vP-uOrigin); float dm = o.x+o.y; if(dm > uReach) discard; float front = exp(-(uReach-dm)*1.6); vec3 c = mix(uA, uB, step(uOrigin.x, vP.x));
            float fl = .85+.15*sin(uTime*50.+dm*4.); gl_FragColor = vec4(c*(.2 + mesh*.3 + front*2.6 + rim*.6)*fl + vec3(1.)*front*front*.9, 1.); }`,
      });
    this.sheet = new Mesh(this.quad, sheetMat(false));
    this.ghost = new Mesh(this.quad, sheetMat(true));
    this.sheet.visible = this.ghost.visible = false;
    this.sheet.renderOrder = 12;
    this.ghost.renderOrder = 11;
    this.group.add(this.sheet, this.ghost);
    this.roomMat = this.roomMaterial();
    this.crystalMat = this.crystalMaterial();
    this.syncRooms(true);
    // A speck whose every pixel is thrown away: it sets up the crystal shader while loading, not at
    // the first capture. It has to be drawn for that, so hiding it would not do.
    const warm = sharing(this.crystalMat, { uS: new Vector3(1, 1, 1), uDir: new Vector3(1, 0, 0), uAt: 1e9, uSeed: 0 });
    warm.scale.setScalar(0.001);
    warm.frustumCulled = false;
    this.group.add(warm);
  }

  private bounds(cells: Iterable<number>): [number[], number[]] {
    const lo = [99, 99, 99];
    const hi = [0, 0, 0];
    for (const i of cells) {
      const c = this.sim.xyz(i);
      for (let a = 0; a < 3; a++) {
        lo[a] = Math.min(lo[a]!, c[a]!);
        hi[a] = Math.max(hi[a]!, c[a]! + 1);
      }
    }
    return [lo, hi];
  }

  /** One bright room for each region that still holds a ball. */
  private syncRooms(instant = false): void {
    const { sim } = this;
    const lo = sim.rooms().map((r) => new Vector3(...r.lo));
    const hi = sim.rooms().map((r) => new Vector3(...r.hi));
    const old = this.rooms;
    this.rooms = lo.map((l, k) => {
      const h = hi[k]!;
      const mid = l.clone().add(h).multiplyScalar(0.5);
      // Start from the room this one was cut out of, so the wall can be seen to close in.
      const from = old.find((o) => ['x', 'y', 'z'].every((a) => mid[a as 'x'] > o.toLo[a as 'x'] && mid[a as 'x'] < o.toHi[a as 'x']));
      const own = { uLo: new Vector3(), uHi: new Vector3(), uHot: 0 };
      const mesh = sharing(this.roomMat, own);
      mesh.renderOrder = 1;
      this.group.add(mesh);
      return { mesh, own, lo: (from && !instant ? from.lo : l).clone(), hi: (from && !instant ? from.hi : h).clone(), toLo: l, toHi: h, at: instant ? -9 : G.uTime.value };
    });
    for (const o of old) this.group.remove(o.mesh);
  }

  private roomMaterial(): ShaderMaterial {
    const { sim, theme } = this;
    return new ShaderMaterial({
        side: BackSide,
        uniforms: { ...G, uLo: { value: new Vector3() }, uHi: { value: new Vector3() }, uFull: { value: new Vector3(sim.w, sim.h, sim.d) }, uGrid: { value: theme.grid }, uFloor: { value: theme.floor }, uRim: { value: theme.rim }, uRise: this.uRise, uHot: { value: 0 } },
        vertexShader: `uniform vec3 uLo, uHi; varying vec3 vP, vN; void main(){ vP = mix(uLo, uHi, position+.5); vN = normal; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: /* glsl */ `${NOISE}
          uniform vec3 uLo, uHi, uFull, uGrid, uFloor, uRim; uniform vec4 uBalls[16]; uniform vec3 uBallColors[16]; uniform int uBallCount; uniform float uBeat, uTime, uRise, uHot; varying vec3 vP, vN;
          void main(){ vec3 an = abs(vN); vec2 p = an.x > .5 ? vP.zy : an.y > .5 ? vP.xz : vP.xy; vec2 lo = an.x > .5 ? uLo.zy : an.y > .5 ? uLo.xz : uLo.xy; vec2 hi = an.x > .5 ? uHi.zy : an.y > .5 ? uHi.xz : uHi.xy;
            float line = max(gridLine(p.x, .05), gridLine(p.y, .05)), major = max(gridLine(p.x/3., .025), gridLine(p.y/3., .025));
            vec3 col = uFloor*(an.y > .5 ? 1.5 : .9) + uGrid*(line*.2 + major*(.34+.14*uBeat)); vec2 q = min(p-lo, hi-p); float e = max(min(q.x,q.y), 0.); col += uRim*(exp(-e*1.3)*.22 + uHot*.5*exp(-e*.35));
            // Each ball throws a marker on every wall it faces: three shadows fix a point in space.
            for(int i=0;i<16;i++){ if(i>=uBallCount) break; vec3 b = uBalls[i].xyz; if(any(lessThan(b,uLo)) || any(greaterThan(b,uHi))) continue; vec2 bp = an.x > .5 ? b.zy : an.y > .5 ? b.xz : b.xy; float gap = abs(dot(vP-b, vN)); vec2 d = p-bp; float r = length(d);
              float k = uBalls[i].w/(1.+gap*.13); col += uBallColors[i]*k*(exp(-r*r*.42)*.6 + (1.-smoothstep(.04,.13,abs(r-.62)))*1.1 + exp(-min(abs(d.x),abs(d.y))*16.)*exp(-r*.28)*.3); }
            float y = vP.y/uFull.y; col *= smoothstep(0.,.15, uRise*1.3 - y); col += uRim*exp(-abs(uRise*1.3-y)*16.)*step(uRise,.99); gl_FragColor = vec4(col, 1.); }`,
    });
  }

  private crystalMaterial(): ShaderMaterial {
    return new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: NormalBlending,
        premultipliedAlpha: true,
        side: FrontSide,
        uniforms: { ...G, uS: { value: new Vector3(1, 1, 1) }, uCol: { value: this.theme.rim }, uBase: { value: this.theme.building }, uWin: { value: this.theme.windows }, uAt: { value: 0 }, uDir: { value: new Vector3(1, 0, 0) }, uSeed: { value: 0 }, uLift: this.uLift },
        vertexShader: `uniform vec3 uS; varying vec3 vP, vN; void main(){ vP = (position+.5)*uS; vN = normal; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: /* glsl */ `${NOISE}
          uniform vec3 uS, uCol, uDir, uBase; uniform vec3 uWin[3]; uniform float uTime, uAt, uSeed, uBeat, uLift; varying vec3 vP, vN;
          void main(){ float t = uTime-uAt; vec3 an = abs(vN); vec2 p = an.x>.5 ? vP.zy : an.y>.5 ? vP.xz : vP.xy; vec2 s = an.x>.5 ? uS.zy : an.y>.5 ? uS.xz : uS.xy;
            float along = dot(vP, abs(uDir)); if(uDir.x+uDir.y+uDir.z < 0.) along = dot(uS,abs(uDir)) - along; float sweep = t*30. - along; if(sweep < 0.) discard;
            float hot = exp(-sweep*.6)*exp(-t*1.2) + exp(-t*3.)*.3; vec2 q = min(p, s-p); float e = max(min(q.x,q.y), 0.);
            vec2 g = p*vec2(1.7,1.7); vec2 id = floor(g), f = fract(g); float h = hash21(id+uSeed+an.xy*31.); float win = step(.58,h)*step(.2,f.x)*step(f.x,.8)*step(.3,f.y)*step(f.y,.7); win = mix(win, .1, smoothstep(.4,1.,fwidth(g.x)+fwidth(g.y)));
            float top = step(.5, an.y); float storey = (1.-top)*(1.-smoothstep(.03,.09,abs(fract(vP.y/2.)-.5)*2.)); float far = 1.-smoothstep(.4,1.,fwidth(g.x)+fwidth(g.y));
            vec3 c = uBase*(.3+.2*top) + uWin[int(h*9.)%3]*win*(1.-top)*(.5+.2*uBeat+uLift*.6) + uCol*(exp(-e*6.)*.3 + hot*.9 + storey*.16);
            c += uWin[int(hash21(floor(p*.8)+uSeed)*3.)%3]*top*far*step(.72,hash21(floor(p*1.6)+uSeed))*.22; gl_FragColor = vec4(c, .5 + .1*top + uLift*.25); }`,
      });
  }

  private crystal(lo: number[], hi: number[], normal: Axis, origin: readonly number[]): void {
    const s = new Vector3(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!);
    const dir = new Vector3();
    dir.setComponent(normal, lo[normal]! >= origin[normal]! ? 1 : -1);
    const now = G.uTime.value;
    const mesh = sharing(this.crystalMat, { uS: s, uDir: dir, uAt: now, uSeed: (now * 7.3) % 90 });
    mesh.position.set((lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2);
    mesh.scale.copy(s).multiplyScalar(0.996);
    mesh.renderOrder = 13;
    this.group.add(mesh);
    this.crystals.push({ mesh, lo, hi, at: now });
  }

  onEvent(e: SimEvent): void {
    if (e.t === 'halfDone') this.syncRooms();
    else if (e.t === 'capture') this.crystal(...this.bounds(e.cells), e.normal, e.origin);
    else if (e.t === 'won') {
      // The rooms that are left fill up too: a finished core is one lit block.
      for (const r of this.rooms) {
        this.crystal(r.toLo.toArray(), r.toHi.toArray(), 1, [0, 0, 0]);
        r.mesh.visible = false;
      }
    }
    else if (e.t === 'halfBroken' && e.cells.length) {
      const [lo, hi] = this.bounds(e.cells);
      this.broken = { at: G.uTime.value, lo, hi };
    }
  }

  private place(m: Mesh<PlaneGeometry, ShaderMaterial>, half: CutHalf, normal: Axis, origin: readonly number[]): void {
    const [lo, hi] = this.bounds(half.cells);
    const s = [0, 1, 2].map((a) => hi[a]! - lo[a]!);
    m.position.set((lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2);
    const span = m.material.uniforms.uSpan!.value as Vector2;
    const o = m.material.uniforms.uOrigin!.value as Vector2;
    if (normal === 0) {
      m.rotation.set(0, Math.PI / 2, 0);
      span.set(s[2]!, s[1]!);
      o.set(hi[2]! - origin[2]! - 0.5, origin[1]! + 0.5 - lo[1]!);
    } else if (normal === 1) {
      m.rotation.set(-Math.PI / 2, 0, 0);
      span.set(s[0]!, s[2]!);
      o.set(origin[0]! + 0.5 - lo[0]!, hi[2]! - origin[2]! - 0.5);
    } else {
      m.rotation.set(0, 0, 0);
      span.set(s[0]!, s[1]!);
      o.set(origin[0]! + 0.5 - lo[0]!, origin[1]! + 0.5 - lo[1]!);
    }
    m.scale.set(span.x, span.y, 1);
  }

  update(dt: number, rise: number, lift: number, lines: Lines, sprites: Sprites, eye: readonly number[], aim: { normal: Axis; cell: [number, number, number]; ok: boolean } | null): void {
    const { sim, theme } = this;
    const now = G.uTime.value;
    this.uRise.value = rise;
    this.uLift.value = lift;
    const beat = G.uBeat.value;
    if (rise > 0.6) lines.box([0, 0, 0], [sim.w, sim.h, sim.d], theme.grid, 0.5 + lift, 1.6);
    const k = 1 - Math.exp(-dt * 11);
    // With several rooms, the one being aimed at stands out.
    const held = (r: Room) => !aim || this.rooms.length < 2 || [0, 1, 2].every((i) => aim.cell[i]! >= r.toLo.getComponent(i) && aim.cell[i]! < r.toHi.getComponent(i));
    for (const r of this.rooms) {
      r.lo.lerp(r.toLo, k);
      r.hi.lerp(r.toHi, k);
      r.mesh.position.copy(r.lo).add(r.hi).multiplyScalar(0.5);
      r.mesh.scale.copy(r.hi).sub(r.lo);
      r.own.uLo.copy(r.lo);
      r.own.uHi.copy(r.hi);
      r.own.uHot = Math.exp(-(now - r.at) * 3.5);
      if (rise > 0.6 && r.mesh.visible) lines.box(r.lo.toArray(), r.hi.toArray(), theme.rim, (1.35 + beat * 0.6) * (held(r) ? 1 : 0.4) + r.own.uHot * 2, 2.8, eye);
    }
    for (const c of this.crystals) lines.box(c.lo.map((v) => v + 0.08), c.hi.map((v) => v - 0.08), theme.rim, 0.12 + lift * 0.8 + 1.6 * Math.exp(-(now - c.at) * 3), 1.2);
    const age = now - this.broken.at;
    if (age < 0.5) lines.box(this.broken.lo, this.broken.hi, DANGER, 3 * (1 - age * 2) * (Math.sin(now * 90) > -0.3 ? 1 : 0.2), 3);

    const { cut } = sim;
    this.sheet.visible = !!cut;
    if (cut) {
      const half = cut.halves[0]!;
      this.place(this.sheet, half, cut.normal, cut.origin);
      this.sheet.material.uniforms.uReach!.value = half.reach + 0.5;
    }
    sim.cfg.wells?.forEach((p, k) => {
      if (!sim.pulling[k]) return;
      for (let i = 0; i < 4; i++) {
        const f = (now * 0.45 + i / 4) % 1;
        sprites.add(p[0], p[1], p[2], 4.6 * (1 - f) + 0.7, theme.rim, 1.1 * Math.sin(f * Math.PI), Shape.Ring);
      }
      sprites.add(p[0], p[1], p[2], 2.6, theme.rim, 0.8 + beat * 0.3, Shape.Glow);
    });
    this.ghost.visible = false;
    if (!aim || cut) return;
    const half = sim.plan(aim.normal, ...aim.cell)[0]!;
    const [lo, hi] = this.bounds(half.cells);
    this.place(this.ghost, half, aim.normal, aim.cell);
    this.ghost.visible = true;
    const col = aim.ok ? HALF_COLORS[0] : DANGER;
    (this.ghost.material.uniforms.uA!.value as Color).copy(col);
    const a = aim.normal;
    const at = aim.cell[a] + 0.5;
    lo[a] = hi[a] = at;
    lines.box(lo, hi, col, 0.8, 2.4);
    sprites.add(aim.cell[0] + 0.5, aim.cell[1] + 0.5, aim.cell[2] + 0.5, 0.8, col, 1.6, Shape.Cross, 0, 0.5);
    // Tethers: which side of the cut each ball is on, and how far away.
    for (const b of sim.balls) {
      if (![0, 1, 2].every((i) => i === a || (b.p[i]! >= lo[i]! && b.p[i]! <= hi[i]!))) continue;
      const foot = [...b.p];
      foot[a] = at;
      const side = b.p[a] < at ? HALF_COLORS[0] : HALF_COLORS[1];
      lines.add(b.p, foot, side, 0.9, 1.8, 0.8);
      sprites.add(foot[0]!, foot[1]!, foot[2]!, 0.42, side, 1.4, Shape.Ring);
    }
  }

  dispose(): void {
    this.roomMat.dispose();
    this.crystalMat.dispose();
    this.sheet.material.dispose();
    this.ghost.material.dispose();
    this.quad.dispose();
  }
}
