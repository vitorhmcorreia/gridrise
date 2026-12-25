import { BackSide, BoxGeometry, Color, DoubleSide, AdditiveBlending, Group, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector3 } from 'three';
import type { Sim } from '../sim/sim';
import type { Axis, CutHalf, SimEvent } from '../sim/types';
import type { Lines, Sprites } from './batch';
import { Shape } from './batch';
import { G, NOISE } from './shared';
import { DANGER, HALF_COLORS, type Theme } from './themes';

interface Crystal {
  mesh: Mesh<BoxGeometry, ShaderMaterial>;
  lo: number[];
  hi: number[];
  sheet: boolean;
  at: number;
}

const add = { transparent: true, depthWrite: false, blending: AdditiveBlending } as const;

/** The 3D arena: a glass box, sheets of light that slice it, and crystal where it is captured. */
export class Volume {
  readonly group = new Group();
  private crystals: Crystal[] = [];
  private sheet: Mesh<PlaneGeometry, ShaderMaterial>;
  private ghost: Mesh<PlaneGeometry, ShaderMaterial>;
  private shell: Mesh<BoxGeometry, ShaderMaterial>;
  private broken = { at: -9, lo: [0, 0, 0], hi: [0, 0, 0], normal: 0 as Axis };
  private uRise = { value: 0 };

  constructor(private sim: Sim, private theme: Theme) {
    const { w, h, d } = sim;
    const size = new Vector3(w, h, d);
    this.shell = new Mesh(
      new BoxGeometry(w, h, d),
      new ShaderMaterial({
        side: BackSide,
        uniforms: { ...G, uSize: { value: size }, uGrid: { value: theme.grid }, uFloor: { value: theme.floor }, uRim: { value: theme.rim }, uRise: this.uRise },
        vertexShader: `uniform vec3 uSize; varying vec3 vP, vN; void main(){ vP = position + uSize*.5; vN = normal; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: /* glsl */ `${NOISE}
          uniform vec3 uSize, uGrid, uFloor, uRim; uniform vec4 uBalls[16]; uniform vec3 uBallColors[16]; uniform int uBallCount; uniform float uBeat, uTime, uRise; varying vec3 vP, vN;
          void main(){ vec3 an = abs(vN); vec2 p = an.x > .5 ? vP.zy : an.y > .5 ? vP.xz : vP.xy; vec2 s = an.x > .5 ? uSize.zy : an.y > .5 ? uSize.xz : uSize.xy;
            float line = max(gridLine(p.x, .05), gridLine(p.y, .05)), major = max(gridLine(p.x/3., .02), gridLine(p.y/3., .02));
            vec3 col = uFloor*(an.y > .5 ? 1.5 : .9) + uGrid*(line*.12 + major*(.2+.1*uBeat)); vec2 q = min(p, s-p); col += uRim*exp(-min(q.x,q.y)*1.5)*.16;
            // Each ball throws a marker on every wall it faces: three shadows fix a point in space.
            for(int i=0;i<16;i++){ if(i>=uBallCount) break; vec3 b = uBalls[i].xyz; vec2 bp = an.x > .5 ? b.zy : an.y > .5 ? b.xz : b.xy; float gap = abs(dot(vP-b, vN)); vec2 e = p-bp; float r = length(e);
              float k = uBalls[i].w/(1.+gap*.16); col += uBallColors[i]*k*(exp(-r*r*.42)*.55 + (1.-smoothstep(.03,.11,abs(r-.62)))*.9 + exp(-min(abs(e.x),abs(e.y))*16.)*exp(-r*.32)*.2); }
            float y = vP.y/uSize.y; col *= smoothstep(0.,.15, uRise*1.3 - y); col += uRim*exp(-abs(uRise*1.3-y)*16.)*step(uRise,.99); gl_FragColor = vec4(col, 1.); }`,
      }),
    );
    this.shell.position.set(w / 2, h / 2, d / 2);
    this.group.add(this.shell);

    const sheetMat = (ghost: boolean) =>
      new ShaderMaterial({
        ...add,
        side: DoubleSide,
        depthTest: true,
        uniforms: { ...G, uSpan: { value: new Vector2(1, 1) }, uOrigin: { value: new Vector2() }, uReach: { value: 0 }, uA: { value: HALF_COLORS[0].clone() }, uB: { value: HALF_COLORS[1].clone() }, uGhost: { value: ghost ? 1 : 0 } },
        vertexShader: `uniform vec2 uSpan; varying vec2 vP; void main(){ vP = (position.xy+.5)*uSpan; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: /* glsl */ `${NOISE}
          uniform vec2 uSpan, uOrigin; uniform float uReach, uGhost, uTime; uniform vec3 uA, uB; varying vec2 vP;
          void main(){ vec2 q = min(vP, uSpan-vP); float e = min(q.x,q.y); float rim = exp(-e*7.); float hexl = max(gridLine(vP.x,.06), gridLine(vP.y,.06));
            if(uGhost > .5){ float s = smoothstep(.4,.6,fract((vP.x+vP.y)*.5 - uTime*.8)); gl_FragColor = vec4(uA*(.05 + .06*s + rim*.55 + hexl*.06), 1.); return; }
            vec2 o = abs(vP-uOrigin); float dm = o.x+o.y; if(dm > uReach) discard; float front = exp(-(uReach-dm)*1.6); vec3 c = mix(uA, uB, step(uOrigin.x, vP.x));
            float fl = .85+.15*sin(uTime*50.+dm*4.); gl_FragColor = vec4(c*(.2 + hexl*.3 + front*2.6 + rim*.6)*fl + vec3(1.)*front*front*.9, 1.); }`,
      });
    const quad = new PlaneGeometry(1, 1);
    this.sheet = new Mesh(quad, sheetMat(false));
    this.ghost = new Mesh(quad, sheetMat(true));
    this.sheet.visible = this.ghost.visible = false;
    this.sheet.renderOrder = 12;
    this.ghost.renderOrder = 11;
    this.group.add(this.sheet, this.ghost);
  }

  private bounds(cells: number[]): [number[], number[]] {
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

  private crystal(cells: number[], sheet: boolean, normal: Axis, origin: readonly number[]): void {
    const [lo, hi] = this.bounds(cells);
    const s = new Vector3(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!);
    const dir = new Vector3();
    dir.setComponent(normal, lo[normal]! >= origin[normal]! ? 1 : -1);
    const now = G.uTime.value;
    const mesh = new Mesh(
      new BoxGeometry(s.x, s.y, s.z),
      new ShaderMaterial({
        ...add,
        side: DoubleSide,
        uniforms: { ...G, uS: { value: s }, uCol: { value: sheet ? this.theme.wall : this.theme.rim }, uWin: { value: this.theme.windows }, uAt: { value: now }, uDir: { value: dir }, uSheet: { value: sheet ? 1 : 0 }, uSeed: { value: Math.random() * 90 } },
        vertexShader: `uniform vec3 uS; varying vec3 vP, vN; void main(){ vP = position + uS*.5; vN = normal; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: /* glsl */ `${NOISE}
          uniform vec3 uS, uCol, uDir; uniform vec3 uWin[3]; uniform float uTime, uAt, uSheet, uSeed, uBeat; varying vec3 vP, vN;
          void main(){ float t = uTime-uAt; vec3 an = abs(vN); vec2 p = an.x>.5 ? vP.zy : an.y>.5 ? vP.xz : vP.xy; vec2 s = an.x>.5 ? uS.zy : an.y>.5 ? uS.xz : uS.xy;
            float along = dot(vP, abs(uDir)); if(uDir.x+uDir.y+uDir.z < 0.) along = dot(uS,abs(uDir)) - along; float sweep = t*26. - along; if(sweep < 0.) discard;
            float hot = exp(-sweep*.5) + exp(-t*2.5)*.35; vec2 q = min(p, s-p); float rim = exp(-min(q.x,q.y)*9.);
            if(uSheet > .5){ gl_FragColor = vec4(uCol*(.028 + rim*.12 + hot*.8), 1.); return; }
            vec2 g = p*vec2(1.6,2.2); vec2 id = floor(g), f = fract(g); float h = hash21(id+uSeed+an.xy*31.); float win = step(.62,h)*step(.22,f.x)*step(f.x,.78)*step(.25,f.y)*step(f.y,.72);
            vec3 c = uCol*(.018 + rim*.16) + uWin[int(h*9.)%3]*win*.13*(.7+.3*uBeat) + uCol*hot; gl_FragColor = vec4(c, 1.); }`,
      }),
    );
    mesh.position.set((lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2);
    mesh.renderOrder = 5;
    this.group.add(mesh);
    this.crystals.push({ mesh, lo, hi, sheet, at: now });
  }

  onEvent(e: SimEvent): void {
    if (e.t === 'halfDone') this.crystal(e.cells, true, e.normal, e.origin);
    else if (e.t === 'capture') this.crystal(e.cells, false, e.normal, e.origin);
    else if (e.t === 'halfBroken' && e.cells.length) {
      const [lo, hi] = this.bounds(e.cells);
      this.broken = { at: G.uTime.value, lo, hi, normal: e.normal };
    }
  }

  private place(m: Mesh<PlaneGeometry, ShaderMaterial>, half: CutHalf, normal: Axis, origin: readonly number[]): void {
    const [lo, hi] = this.bounds(half.cells);
    const c = [0, 1, 2].map((a) => (lo[a]! + hi[a]!) / 2);
    const s = [0, 1, 2].map((a) => hi[a]! - lo[a]!);
    m.position.set(c[0]!, c[1]!, c[2]!);
    const span = m.material.uniforms.uSpan!.value as Vector2;
    const o = m.material.uniforms.uOrigin!.value as Vector2;
    if (normal === 0) {
      m.rotation.set(0, Math.PI / 2, 0);
      m.scale.set(s[2]!, s[1]!, 1);
      span.set(s[2]!, s[1]!);
      o.set(hi[2]! - origin[2]! - 0.5, origin[1]! + 0.5 - lo[1]!);
    } else if (normal === 1) {
      m.rotation.set(-Math.PI / 2, 0, 0);
      m.scale.set(s[0]!, s[2]!, 1);
      span.set(s[0]!, s[2]!);
      o.set(origin[0]! + 0.5 - lo[0]!, hi[2]! - origin[2]! - 0.5);
    } else {
      m.rotation.set(0, 0, 0);
      m.scale.set(s[0]!, s[1]!, 1);
      span.set(s[0]!, s[1]!);
      o.set(origin[0]! + 0.5 - lo[0]!, origin[1]! + 0.5 - lo[1]!);
    }
  }

  update(rise: number, lines: Lines, sprites: Sprites, aim: { normal: Axis; cell: [number, number, number]; ok: boolean } | null): void {
    const { sim, theme } = this;
    const now = G.uTime.value;
    this.uRise.value = rise;
    const box = [sim.w, sim.h, sim.d];
    if (rise > 0.6) lines.box([0, 0, 0], box, theme.rim, 1.1 + G.uBeat.value * 0.5, 2.2);
    for (const c of this.crystals) {
      const k = Math.min(1, (now - c.at) * 2);
      if (!c.sheet) lines.box(c.lo.map((v) => v + 0.06), c.hi.map((v) => v - 0.06), theme.wall, 0.34 * k + Math.exp(-(now - c.at) * 3), 1.3);
    }
    const age = now - this.broken.at;
    if (age < 0.5) lines.box(this.broken.lo, this.broken.hi, DANGER, 3 * (1 - age * 2) * (Math.random() > 0.3 ? 1 : 0.2), 3);

    const { cut } = sim;
    this.sheet.visible = !!cut;
    if (cut) {
      const half = cut.halves[0]!;
      this.place(this.sheet, half, cut.normal, cut.origin);
      this.sheet.material.uniforms.uReach!.value = half.reach + 0.5;
    }
    this.ghost.visible = false;
    if (aim && !cut) {
      const half = sim.plan(aim.normal, ...aim.cell)[0]!;
      const [lo, hi] = this.bounds(half.cells);
      this.place(this.ghost, half, aim.normal, aim.cell);
      this.ghost.visible = true;
      const col = aim.ok ? HALF_COLORS[0] : DANGER;
      (this.ghost.material.uniforms.uA!.value as Color).copy(col);
      const a = aim.normal;
      const at = aim.cell[a] + 0.5;
      lo[a] = hi[a] = at;
      lines.box(lo, hi, col, 0.8, 2.2);
      sprites.add(aim.cell[0] + 0.5, aim.cell[1] + 0.5, aim.cell[2] + 0.5, 0.8, col, 1.6, Shape.Cross, 0, 0.5);
      // Tethers: which side of the cut each ball is on, and how far away.
      for (const b of sim.balls) {
        const inside = [0, 1, 2].every((k) => k === a || (b.p[k]! >= lo[k]! && b.p[k]! <= hi[k]!));
        if (!inside) continue;
        const foot = [...b.p];
        foot[a] = at;
        const side = b.p[a] < at ? HALF_COLORS[0] : HALF_COLORS[1];
        lines.add(b.p, foot, side, 0.75, 1.6, 0.8);
        sprites.add(foot[0]!, foot[1]!, foot[2]!, 0.42, side, 1.2, Shape.Ring);
      }
    }
  }

  dispose(): void {
    for (const c of this.crystals) {
      c.mesh.geometry.dispose();
      c.mesh.material.dispose();
    }
    for (const m of [this.shell, this.sheet, this.ghost]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
