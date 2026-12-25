import {
  BoxGeometry,
  Color,
  DataTexture,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NearestFilter,
  PlaneGeometry,
  RGBAFormat,
  ShaderMaterial,
  UnsignedByteType,
  Vector3,
  Vector4,
  type IUniform,
} from 'three';
import type { Sim } from '../sim/sim';
import { Cell, type CutHalf, type SimEvent } from '../sim/types';
import { Rng } from '../core/rng';
import { Shape, type Lines, type Sprites } from './batch';
import { Field } from './field';
import { G, NOISE } from './shared';
import { DANGER, HALF_COLORS, type Theme } from './themes';

/** Firewalls keep one colour in every sector, apart from anything a player builds. */
const GATE = new Color('#ff7a1a');
const MAX_LOTS = 800;
const MAX_BEAMS = 200;

interface Lot {
  x: number;
  y: number;
  w: number;
  h: number;
  seed: number;
  from: number;
  to: number;
  at: number;
}
interface Beam {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  col: Color;
  mode: number;
  at: number;
}
/** Beam looks, decided in the shader. */
const Mode = { Wall: 0, Growing: 1, Broken: 2, Block: 3, Frame: 4 } as const;

function boxInstances(attrs: Record<string, number>, max: number) {
  const box = new BoxGeometry(1, 1, 1);
  const geo = new InstancedBufferGeometry();
  geo.index = box.index;
  for (const k of ['position', 'normal', 'uv']) geo.setAttribute(k, box.getAttribute(k));
  const attr: Record<string, InstancedBufferAttribute> = {};
  for (const [name, size] of Object.entries(attrs)) {
    const a = new InstancedBufferAttribute(new Float32Array(max * size), size);
    a.setUsage(DynamicDrawUsage);
    geo.setAttribute(name, a);
    attr[name] = a;
  }
  geo.instanceCount = 0;
  return { geo, attr };
}

/** The flat arena: a rippling light floor, walls of light, and the city that captures raise. */
export class Board {
  readonly group = new Group();
  readonly field: Field;
  private cellTex: DataTexture;
  private cellData: Uint8Array;
  private lots: Lot[] = [];
  private beams: Beam[] = [];
  private live = new Map<number, Beam>();
  private lotGeo: ReturnType<typeof boxInstances>;
  private beamGeo: ReturnType<typeof boxInstances>;
  private rng = new Rng(99);
  private theme: Theme;
  private disposables: { dispose(): void }[] = [];
  /** Brightness of up to four firewalls: 1 is lit, and it flickers just before it lights. */
  private gates = new Vector4();
  /** Up to three gravity wells: position, and how strongly each still pulls. */
  private wells = [new Vector3(), new Vector3(), new Vector3()];
  private uRise: IUniform<number> = { value: 0 };
  private uLift: IUniform<number> = { value: 0 };

  constructor(private sim: Sim, theme: Theme) {
    const { w, h } = sim;
    this.theme = theme;
    this.field = new Field(w, h);
    this.cellData = new Uint8Array(w * h * 4);
    this.cellTex = new DataTexture(this.cellData, w, h, RGBAFormat, UnsignedByteType);
    for (const [x, y, rw, rh] of sim.cfg.slick ?? []) for (let j = y; j < y + rh; j++) for (let i = x; i < x + rw; i++) this.cellData[(j * w + i) * 4 + 1] = 255;
    sim.cfg.gates?.forEach(({ r: [x, y, rw, rh] }, k) => {
      for (let j = y; j < y + rh; j++) for (let i = x; i < x + rw; i++) this.cellData[(j * w + i) * 4 + 2] = (k + 1) * 50;
    });
    this.cellTex.minFilter = this.cellTex.magFilter = NearestFilter;

    const uniforms = {
      ...G,
      uField: { value: this.field.tex },
      uCells: { value: this.cellTex },
      uSize: { value: [w, h] },
      uGrid: { value: theme.grid },
      uFloor: { value: theme.floor },
      uRim: { value: theme.rim },
      uWall: { value: theme.wall },
      uBase: { value: theme.building },
      uFog: { value: theme.fog },
      uWin: { value: theme.windows },
      uRise: this.uRise,
      uGates: { value: this.gates },
      uWells: { value: this.wells },
      uLift: this.uLift,
    };

    // Floor ------------------------------------------------------------
    const floor = new Mesh(
      new PlaneGeometry(w, h, w * 2, h * 2),
      new ShaderMaterial({
        uniforms,
        vertexShader: /* glsl */ `
          uniform sampler2D uField; uniform vec2 uSize; varying vec2 vP; varying float vZ;
          void main(){ vP = position.xy + uSize*.5; vec4 f = texture2D(uField, vP/uSize); vZ = f.a; vec3 p = vec3(vP, f.a*.55 - .02); gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
        fragmentShader: /* glsl */ `${NOISE}
          uniform sampler2D uField, uCells; uniform vec2 uSize; uniform vec3 uGrid, uFloor, uRim; uniform float uTime, uBeat, uRise; uniform vec4 uGates; uniform vec3 uWells[3]; varying vec2 vP; varying float vZ;
          void main(){ vec2 uv = vP/uSize; vec4 f = texture2D(uField, uv); vec4 cell = texture2D(uCells, uv);
            vec2 e = vec2(.5)/uSize; vec2 g = vec2(texture2D(uField, uv+vec2(e.x,0.)).a - texture2D(uField, uv-vec2(e.x,0.)).a, texture2D(uField, uv+vec2(0.,e.y)).a - texture2D(uField, uv-vec2(0.,e.y)).a);
            vec2 p = vP + g*.5; float hole = 0., swirl = 0.;
            // A well drags the grid lines towards it, so its reach can be seen on the floor.
            for(int i=0;i<3;i++){ if(uWells[i].z <= .001) continue; vec2 d = vP-uWells[i].xy; float r = length(d); p += d/max(r,.3)*uWells[i].z*1.7*exp(-r*.42); hole = max(hole, uWells[i].z*(1.-smoothstep(.75,1.15,r)));
              float an = atan(d.y,d.x); swirl += uWells[i].z*exp(-r*.34)*smoothstep(.8,1.4,r)*pow(.5+.5*sin(an*3. + r*2.2 + uTime*4.5), 3.); swirl += uWells[i].z*exp(-abs(r-1.15)*9.)*2.2; }
            float open = 1. - step(.3, cell.r);
            float line = max(gridLine(p.x, .055), gridLine(p.y, .055)); float major = max(gridLine(p.x/4., .02), gridLine(p.y/4., .02));
            float energy = clamp(abs(vZ)*1.5 + length(g)*2.6, 0., 1.6);
            vec3 col = uFloor*(1.+.35*vnoise(p*.35+uTime*.05));
            col += uGrid*(line*(.2+.1*uBeat) + major*.24);
            col += mix(uGrid, uRim, clamp(energy,0.,1.))*energy*(line*1.6+.08);
            col += f.rgb*(.16 + line*1.25);
            float wet = cell.g; if(wet > .5){ float s = vnoise(vec2(vP.x*1.6, vP.y*.35 - uTime*3.2))*vnoise(vec2(vP.x*4.1+9., vP.y*.6 - uTime*5.5)); col += uGrid*(.12 + s*s*2.) + vec3(.35,.8,1.)*smoothstep(.34,.6,s)*.26; }
            int gate = int(cell.b*255./50. + .5); if(gate > 0){ float k = gate == 1 ? uGates.x : gate == 2 ? uGates.y : gate == 3 ? uGates.z : uGates.w; float s = step(.5, fract((vP.x+vP.y)*.7 - uTime*.9*step(.9,k))); col += vec3(1.,.42,.08)*(k*(.34+.5*s+.15*uBeat) + .05 + .06*s); }
            col = col*(1.-hole) + uRim*swirl*.75;
            // Soft inner glow along the outer edge, so the arena reads as one lit object.
            vec2 q = min(vP, uSize-vP); float edge = exp(-max(min(q.x,q.y),0.)*1.1); col += uRim*edge*.12;
            float sweep = exp(-abs((vP.x+vP.y) - uRise*(uSize.x+uSize.y+12.) + 6.)*.7); col *= smoothstep(-1.,1., uRise*(uSize.x+uSize.y+12.) - (vP.x+vP.y)); col += uRim*sweep*(line*2.+.3)*step(uRise,.999);
            col *= mix(.25, 1., open); gl_FragColor = vec4(col, 1.); }`,
      }),
    );
    floor.frustumCulled = false;
    this.group.add(floor);
    this.disposables.push(floor.geometry, floor.material);

    // City ---------------------------------------------------------------
    this.lotGeo = boxInstances({ iLot: 4, iH: 4 }, MAX_LOTS);
    const city = new Mesh(
      this.lotGeo.geo,
      new ShaderMaterial({
        uniforms,
        vertexShader: /* glsl */ `
          attribute vec4 iLot, iH; uniform float uTime, uLift; varying vec3 vL, vN; varying vec2 vB; varying vec3 vS; varying float vT;
          float back(float t){ t = clamp(t,0.,1.); float s = 1.3; t -= 1.; return t*t*((s+1.)*t+s)+1.; }
          void main(){ float t = back((uTime-iH.z)/.75); float h = max(.04, mix(iH.x, iH.y, t)) * (1. + uLift*(.4+fract(iH.w*7.3)*1.1)); vec2 s = iLot.zw - .14;
            vec3 p = vec3(iLot.xy + iLot.zw*.5 + position.xy*s, (position.z+.5)*h); vN = normal; vS = vec3(s, h);
            vL = vec3((position.xy+.5)*s, p.z); vB = vec2(iH.w, fract(iH.w*13.7)); vT = uTime-iH.z; vP2 = p.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.); }`.replace('varying float vT;', 'varying float vT; varying vec2 vP2;'),
        fragmentShader: /* glsl */ `${NOISE}
          uniform sampler2D uField; uniform vec2 uSize; uniform vec3 uBase, uRim, uFog; uniform vec3 uWin[3]; uniform float uTime, uBeat, uLift; varying vec3 vL, vN, vS; varying vec2 vB, vP2; varying float vT;
          void main(){ vec3 col; vec3 light = texture2D(uField, vP2/uSize).rgb; float fresh = exp(-max(vT,0.)*3.2);
            if(vN.z > .5){ vec2 q = min(vL.xy, vS.xy-vL.xy); float e = min(q.x,q.y); float w = fwidth(e); float rim = 1.-smoothstep(.035, .035+w*1.3, abs(e-.05));
              col = uBase*(.55 + .5*vB.y + vS.z*.12); vec3 tint = mix(uRim, uWin[int(vB.x*2.99)], .7); vec2 c = vL.xy - vS.xy*.5; float small = min(vS.x,vS.y); float kind = fract(vB.y*9.7); col *= .75;
              vec2 m = abs(c) - (vS.xy*.5 - .26); float deck = step(max(m.x,m.y), 0.);
              if(kind < .2 && small > 1.5){ float r = length(c); float w2 = fwidth(r); col += tint*(1.-smoothstep(.04,.04+w2,abs(r-.58)))*1.1; vec2 q2 = abs(c); float H = max(step(q2.y,.28)*step(abs(q2.x-.17),.045), step(q2.y,.045)*step(q2.x,.17)); col += tint*H*1.1; }
              else if(kind < .48){ vec2 g = (vL.xy-.26)/vec2(.42,.2); vec2 f = fract(g); float on = step(.35, hash21(floor(g)+vB.x*61.)); col += tint*deck*on*step(.16,f.x)*step(f.x,.84)*step(.25,f.y)*step(f.y,.75)*.62; }
              else if(kind < .66){ float s = fract((vS.x > vS.y ? vL.x : vL.y)*1.7 - uTime*.35); col += tint*deck*smoothstep(.0,.9,s)*step(s,.92)*.32; }
              else { vec2 r = (vL.xy-.26)*2.6; vec2 f = fract(r); float vent = deck*step(.55, hash21(floor(r)+vB.x*50.))*step(.18,min(f.x,f.y))*step(max(f.x,f.y),.86); col += uBase*vent*(1.6-1.2*step(.6,f.y)); }
              col += tint*rim*(.2+.34*vB.y*vB.y+.22*uBeat*step(.7,vB.y)+fresh*2.2);
              float mast = step(2.1, vS.z)*(1.-smoothstep(.05,.1,length(vL.xy-vec2(.2)))); col += vec3(1.,.12,.1)*mast*4.*step(.55, fract(uTime*.6+vB.x)); }
            else { float u = abs(vN.x) > .5 ? vL.y : vL.x; float len = abs(vN.x) > .5 ? vS.y : vS.x; vec2 n = vec2(max(1.,floor(len/.24)), 1.); vec2 g = vec2(u/len*n.x, vL.z/.26);
              vec2 id = floor(g); vec2 f = fract(g); float win = step(.2,f.x)*step(f.x,.8)*step(.25,f.y)*step(f.y,.78)*step(g.y, floor(vS.z/.26));
              float hsh = hash21(id + vB.x*91. + vN.xy*17.); float lit = step(.42, hsh); float blink = step(.03, fract(hsh*31. + uTime*.03*hsh));
              vec3 wc = uWin[int(hash21(vec2(vB.x*37., floor(id.y/3.)))*2.99)];
              col = uBase*(.32+.3*(vL.z/max(vS.z,.1))) * (abs(vN.x)>.5 ? .55 : 1.1);
              col += wc*win*lit*blink*(abs(vN.x)>.5 ? .6 : 1.)*(.6+.6*hsh)*(1.+uLift*.7);
              float te = vS.z - vL.z; col += uRim*smoothstep(.09,.0,te)*.5*(1.+fresh*3.);
              col += uFog*exp(-max(vL.z,0.)*1.8)*.35; }
            col += light*(.32 + .3*step(vN.z,.5)); col += uRim*fresh*.35; gl_FragColor = vec4(col, 1.); }`,
      }),
    );
    city.frustumCulled = false;
    city.renderOrder = -2;
    this.group.add(city);
    this.disposables.push(this.lotGeo.geo, city.material);

    // Beams ----------------------------------------------------------------
    this.beamGeo = boxInstances({ iRect: 4, iCol: 3, iInfo: 2 }, MAX_BEAMS);
    const beams = new Mesh(
      this.beamGeo.geo,
      new ShaderMaterial({
        uniforms,
        vertexShader: /* glsl */ `
          attribute vec4 iRect; attribute vec3 iCol; attribute vec2 iInfo; uniform float uTime, uRise; varying vec3 vL, vN, vC, vS; varying vec2 vI, vP;
          void main(){ vec2 s = iRect.zw - iRect.xy; float h = iInfo.x == 3. ? .9 : iInfo.x == 4. ? .5 : .46; float t = uTime - iInfo.y;
            if(iInfo.x == 0.) h *= 1. + .9*exp(-t*5.)*cos(t*16.); if(iInfo.x == 2.) h *= max(0., 1.-t*2.6); h *= iInfo.x >= 3. ? smoothstep(0.,.35,uRise) : 1.;
            float inset = iInfo.x == 4. ? 0. : .05; vec2 lo = iRect.xy + inset, hi = iRect.zw - inset; vP = mix(lo, hi, position.xy+.5);
            vL = vec3((position.xy+.5)*(hi-lo), (position.z+.5)*h); vS = vec3(hi-lo, h); vN = normal; vC = iCol; vI = vec2(iInfo.x, t); gl_Position = projectionMatrix*modelViewMatrix*vec4(vP, vL.z + (iInfo.x==4. ? -.12 : 0.), 1.); }`,
        fragmentShader: /* glsl */ `${NOISE}
          uniform sampler2D uField; uniform vec2 uSize; uniform vec3 uWall, uBase, uRim; uniform float uTime, uBeat; varying vec3 vL, vN, vC, vS; varying vec2 vI, vP;
          void main(){ bool alongX = vS.x > vS.y; float across = alongX ? vL.y : vL.x; float along = alongX ? vL.x : vL.y; float wid = alongX ? vS.y : vS.x; float a = abs(across/wid - .5)*2.;
            vec3 light = texture2D(uField, clamp(vP/uSize,0.,1.)).rgb; float top = step(.5, vN.z); vec3 col = uBase*.5; int m = int(vI.x+.5);
            if(m == 1){ float fl = .8+.2*sin(uTime*60.+along*9.); float core = exp(-a*a*7.); col = vC*(core*3.4+.55)*fl; col += vec3(1.)*exp(-a*a*40.)*1.6; if(top<.5) col = vC*1.1*fl; }
            else if(m == 2){ float n = hash21(floor(vP*6.)+floor(uTime*30.)); col = vC*2.5*step(.45,n)*max(0.,1.-vI.y*2.6); }
            else if(m == 3){ vec2 q = min(vL.xy, vS.xy-vL.xy); float e = min(q.x,q.y); float h = step(.5, fract((vP.x+vP.y)*.8)); col = uBase*(.5+.45*h); float w = fwidth(e); col += uRim*(1.-smoothstep(.05,.05+w*1.5,abs(e-.07)))*.95*top; if(top<.5) col = uBase*.6 + uRim*smoothstep(.12,.0,vS.z-vL.z)*.7; }
            else if(m == 4){ col = uRim*(top > .5 ? (1.-smoothstep(.35,.6,a))*(1.5+uBeat*.8)+.12 : .32); }
            else { vec3 wc = mix(uRim, vC, .4); float core = 1.-smoothstep(.06,.3,a); float edge = smoothstep(.76,.92,a); float pulse = exp(-fract((along - uTime*7.)*.06)*9.);
              float hot = exp(-vI.y*3.2); col = uBase*.5 + wc*(core*(1.25+pulse*2.2+uBeat*.35) + exp(-a*3.)*.22 + edge*.3) + vec3(1.)*exp(-a*a*90.)*(.12+pulse*.6); if(top<.5) col = uBase*.4 + wc*(.1+.45*smoothstep(.15,.0,vS.z-vL.z)); col += (vC*2.4+.6)*hot; }
            col += light*.45; gl_FragColor = vec4(col, 1.); }`,
      }),
    );
    beams.frustumCulled = false;
    beams.renderOrder = -1;
    this.group.add(beams);
    this.disposables.push(this.beamGeo.geo, beams.material);

    // Slab below the board, so it has weight. It has no top face: ripples dip below that level.
    const slab = new Mesh(
      new BoxGeometry(w + 1.1, h + 1.1, 0.7),
      new ShaderMaterial({
        uniforms,
        vertexShader: `varying vec3 vN; varying vec3 vP; void main(){ vN = normal; vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: `uniform vec3 uBase, uRim, uFloor; varying vec3 vN, vP; void main(){ if(vN.z > .5) discard; vec3 c = uBase*.5 + uRim*smoothstep(.12,.0,abs(vP.z+.12))*.8; gl_FragColor = vec4(c,1.); }`,
      }),
    );
    slab.position.set(w / 2, h / 2, -0.48);
    this.group.add(slab);
    this.disposables.push(slab.geometry, slab.material);

    this.frame();
    this.syncCells();
  }

  private frame(): void {
    const { w, h } = this.sim;
    const t = 0.34;
    const c = this.theme.rim;
    const add = (x0: number, y0: number, x1: number, y1: number, mode: number) => this.beams.push({ x0, y0, x1, y1, col: c, mode, at: -10 });
    add(-t, -t, w + t, 0, Mode.Frame);
    add(-t, h, w + t, h + t, Mode.Frame);
    add(-t, 0, 0, h, Mode.Frame);
    add(w, 0, w + t, h, Mode.Frame);
    for (const [x, y, bw, bh] of this.sim.cfg.blocks ?? []) add(x, y, x + bw, y + bh, Mode.Block);
  }

  /** Attract mode and level loads can start from a board that is already partly captured. */
  syncCells(): void {
    const { cells } = this.sim;
    for (let i = 0; i < cells.length; i++) this.cellData[i * 4] = cells[i]! >= Cell.Wall ? 255 : 0;
    this.cellTex.needsUpdate = true;
    this.field.setCells(cells);
  }

  private static rect(sim: Sim, cells: number[], n: number): [number, number, number, number] {
    let x0 = 99;
    let y0 = 99;
    let x1 = -1;
    let y1 = -1;
    for (let i = 0; i < n; i++) {
      const [x, y] = sim.xyz(cells[i]!);
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + 1);
      y1 = Math.max(y1, y + 1);
    }
    return [x0, y0, x1, y1];
  }

  /** Rectangle covered by a growing half, at sub-cell precision. */
  static liveRect(sim: Sim, half: CutHalf, normal: number, origin: readonly number[], index: number): [number, number, number, number] {
    const r = Board.rect(sim, half.cells, half.cells.length);
    const a = normal === 0 ? 1 : 0;
    const o = origin[a]! + 0.5;
    const reach = half.reach + 0.5;
    const isLow = index === 0 && sim.xyz(half.cells[0]!)[a]! < origin[a]!;
    if (isLow) {
      r[a + 2] = Math.min(r[a + 2]!, o);
      r[a] = Math.max(r[a]!, o - reach);
    } else {
      r[a] = Math.max(r[a]!, o - 0.5);
      r[a + 2] = Math.min(r[a + 2]!, o + reach);
    }
    return r;
  }

  onEvent(e: SimEvent): void {
    const { sim } = this;
    const now = G.uTime.value;
    if (e.t === 'bounce') {
      this.field.poke(e.p[0], e.p[1], e.kind === 'heavy' ? -13 : -5, e.kind === 'heavy' ? 2.6 : 1.5);
    } else if (e.t === 'clack') this.field.poke(e.p[0], e.p[1], -7, 1.6);
    else if (e.t === 'cutStart') this.field.poke(e.p[0], e.p[1], 9, 1.8);
    else if (e.t === 'halfDone') {
      const [x0, y0, x1, y1] = Board.rect(sim, e.cells, e.cells.length);
      this.beams.push({ x0, y0, x1, y1, col: HALF_COLORS[e.half % 2]!, mode: Mode.Wall, at: now });
      const end = e.normal === 0 ? [(x0 + x1) / 2, y0 < e.origin[1] ? y0 : y1] : [x0 < e.origin[0] ? x0 : x1, (y0 + y1) / 2];
      this.field.poke(end[0]!, end[1]!, 12, 2.4);
      this.syncCells();
    } else if (e.t === 'halfBroken') {
      if (e.cells.length) {
        const [x0, y0, x1, y1] = Board.rect(sim, e.cells, e.cells.length);
        this.beams.push({ x0, y0, x1, y1, col: DANGER, mode: Mode.Broken, at: now });
      }
      this.field.poke(e.p[0], e.p[1], -46, 3.6);
    } else if (e.t === 'capture') {
      this.build(e.cells, e.origin, e.normal, now);
      this.syncCells();
    }
  }

  /** Divide newly captured ground into building lots, then let everything grow. */
  private build(cells: number[], origin: readonly number[], normal: number, now: number): void {
    const { w } = this.sim;
    const free = new Set(cells.filter((i) => this.sim.cells[i] === Cell.Fill));
    for (const i of [...free].sort((a, b) => a - b)) {
      if (!free.has(i)) continue;
      const x = i % w;
      const y = Math.floor(i / w);
      const wantW = 1 + this.rng.int(3);
      const wantH = 1 + this.rng.int(3);
      let lw = 1;
      while (lw < wantW && x + lw < w && free.has(i + lw)) lw++;
      let lh = 1;
      grow: while (lh < wantH) {
        for (let k = 0; k < lw; k++) if (!free.has(i + lh * w + k)) break grow;
        lh++;
      }
      for (let b = 0; b < lh; b++) for (let a = 0; a < lw; a++) free.delete(i + b * w + a);
      if (this.lots.length >= MAX_LOTS) break;
      const d = Math.abs((normal === 0 ? x : y) - origin[normal]!);
      this.lots.push({ x, y, w: lw, h: lh, seed: this.rng.next(), from: 0, to: 0, at: now + d * 0.028 });
    }
    this.regrade(now);
  }

  /**
   * Set each building's height. A tower rises towards the camera, so on screen it leans over
   * whatever lies behind it. Heights are capped by the captured ground behind and outside each
   * lot, which means the city can never hide a ball or the spot where the player is aiming.
   */
  private regrade(now: number): void {
    const { w, h, cells } = this.sim;
    const { turned } = this;
    // Work in screen terms: u runs right, v runs up. A turned board swaps the two.
    const uw = turned ? h : w;
    const vh = turned ? w : h;
    const taken = (u: number, v: number) => cells[turned ? (h - 1 - u) * w + v : v * w + u]! >= Cell.Wall;
    for (const l of this.lots) {
      const u0 = turned ? h - l.y - l.h : l.x;
      const v0 = turned ? l.x : l.y;
      const lw = turned ? l.h : l.w;
      const lh = turned ? l.w : l.h;
      let behind = 99;
      for (let u = u0; u < u0 + lw; u++) {
        let v = v0 + lh;
        while (v < vh && taken(u, v)) v++;
        if (v < vh) behind = Math.min(behind, v - v0 - lh);
      }
      const right = u0 + lw / 2 > uw / 2;
      let outside = 99;
      for (let v = v0; v < v0 + lh; v++) {
        let n = 0;
        let u = right ? u0 + lw : u0 - 1;
        while (u >= 0 && u < uw && taken(u, v)) {
          u += right ? 1 : -1;
          n++;
        }
        if (u >= 0 && u < uw) outside = Math.min(outside, n);
      }
      const lean = Math.abs(u0 + lw / 2 - uw / 2) / 34 + 0.02;
      const cap = Math.min(5.2, 0.32 + behind * 1.05, 0.32 + outside / lean);
      const area = l.w * l.h;
      const want = (0.7 + l.seed * 2.4) * (area >= 4 ? 1.35 : area === 1 ? 0.75 : 1) + (l.seed > 0.86 ? 1.6 : 0);
      const to = Math.max(0.22, Math.min(cap, want));
      if (Math.abs(to - l.to) < 0.02) continue;
      const settled = now - l.at > 0.75;
      l.from = settled ? l.to : l.from;
      l.to = to;
      if (settled) l.at = now + l.seed * 0.25;
    }
    this.uploadLots();
  }

  /** The board lies on its side in tall windows, so "behind" a building means something else. */
  setTurned(on: boolean): void {
    if (this.turned === on) return;
    this.turned = on;
    this.regrade(G.uTime.value);
  }
  private turned = false;

  private uploadLots(): void {
    const { attr, geo } = this.lotGeo;
    this.lots.forEach((l, i) => {
      attr.iLot!.setXYZW(i, l.x, l.y, l.w, l.h);
      attr.iH!.setXYZW(i, l.from, l.to, l.at, l.seed);
    });
    geo.instanceCount = this.lots.length;
    attr.iLot!.needsUpdate = attr.iH!.needsUpdate = true;
  }

  update(dt: number, rise: number, lift: number): void {
    const now = G.uTime.value;
    this.uRise.value = rise;
    this.uLift.value = lift;
    this.beams = this.beams.filter((b) => b.mode !== Mode.Broken || now - b.at < 0.4);
    const list = this.beams.slice(-MAX_BEAMS + 2);
    const { cut } = this.sim;
    this.live.clear();
    cut?.halves.forEach((half, k) => {
      if (half.state !== 'growing') return;
      const [x0, y0, x1, y1] = Board.liveRect(this.sim, half, cut.normal, cut.origin, k);
      const beam: Beam = { x0, y0, x1, y1, col: HALF_COLORS[k % 2]!, mode: Mode.Growing, at: now };
      list.push(beam);
      const tip = this.tip(beam, cut.normal, k);
      this.field.glow(tip[0], tip[1], beam.col, 2.6, 3.2);
    });
    const { attr, geo } = this.beamGeo;
    list.forEach((b, i) => {
      attr.iRect!.setXYZW(i, b.x0, b.y0, b.x1, b.y1);
      attr.iCol!.setXYZ(i, b.col.r, b.col.g, b.col.b);
      attr.iInfo!.setXY(i, b.mode, b.at);
    });
    geo.instanceCount = list.length;
    for (const a of Object.values(attr)) a.needsUpdate = true;
    this.field.update(dt);
  }

  /** Firewalls and wells, which change while the level runs. */
  zones(rise: number, lines: Lines, sprites: Sprites): void {
    const { sim } = this;
    const now = G.uTime.value;
    const show = Math.max(0, Math.min(1, rise * 2 - 1));
    sim.cfg.gates?.forEach((g, k) => {
      const lit = !!sim.lit[k];
      const t = (sim.elapsed + (g.shift ?? 0)) % (g.on + g.off);
      const soon = !lit && g.on + g.off - t < 0.8;
      const goal = lit ? 1 : soon ? (Math.sin(now * 40) > 0 ? 0.5 : 0.1) : 0;
      const v = this.gates.getComponent(k);
      this.gates.setComponent(k, v + (goal - v) * 0.35);
      const [x, y, w, h] = g.r;
      const z = 0.3;
      const c = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([a, b]) => [a!, b!, z]);
      const power = (lit ? 1.5 : 0.35) * show;
      // What is left of the current phase, shown by how far the outline reaches.
      const left = lit ? 1 - t / g.on : 1;
      for (let i = 0; i < 4; i++) {
        const a = c[i]!;
        const b = c[(i + 1) % 4]!;
        const long = i % 2 === (w > h ? 0 : 1);
        const mid = a.map((q, j) => q + (b[j]! - q) * (long ? left : 1));
        lines.add(a, mid, GATE, power, lit ? 3 : 1.4, lit ? 0 : 0.8);
      }
    });
    sim.cfg.wells?.forEach((p, k) => {
      const w = this.wells[k]!;
      w.set(p[0], p[1], w.z + ((sim.pulling[k] ? show : 0) - w.z) * 0.08);
      if (w.z < 0.02) return;
      const f = (now * 0.5) % 1;
      sprites.add(p[0], p[1], 0.3, 3.4 * (1 - f) + 1.1, this.theme.rim, 1.3 * Math.sin(f * Math.PI) * w.z, Shape.Ring);
      this.field.glow(p[0], p[1], this.theme.rim, 1.1 * w.z, 4.5);
    });
  }

  /** Leading edge of a growing beam. */
  tip(b: { x0: number; y0: number; x1: number; y1: number }, normal: number, half: number): [number, number] {
    const low = half === 0;
    if (normal === 0) return [(b.x0 + b.x1) / 2, low ? b.y0 : b.y1];
    return [low ? b.x0 : b.x1, (b.y0 + b.y1) / 2];
  }

  /** Raise the ground that was never captured, for the end-of-level fly-over. */
  finish(): void {
    const { sim } = this;
    const rest: number[] = [];
    for (let i = 0; i < sim.cells.length; i++) if (sim.cells[i] === Cell.Open) rest.push(i);
    const open = new Set(rest);
    for (const i of open) sim.cells[i] = Cell.Fill;
    this.build(rest, [sim.w / 2, sim.h / 2, 0], 0, G.uTime.value + 0.25);
    this.syncCells();
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.field.dispose();
    this.cellTex.dispose();
  }
}
