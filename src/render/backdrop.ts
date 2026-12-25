import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type BufferAttribute,
} from 'three';
import { Rng } from '../core/rng';
import { G, NOISE } from './shared';
import type { Theme } from './themes';

const INDEX = { sunset: 0, harbor: 1, mainframe: 2, horizon: 3 } as const;
const GROUND = -24;

/**
 * Where the sun, moon, core or black hole sits, as azimuth, elevation and radius in degrees.
 * During play it peeks over the far edge of the board and climbs as the city grows. In the menu
 * and after a win it is in full view.
 */
const FOCAL = {
  sunset: { full: new Vector3(4, 9, 11.5), low: new Vector3(0, -5.5, 12.5) },
  harbor: { full: new Vector3(-13, 17, 6), low: new Vector3(-9, 5.2, 2.3) },
  mainframe: { full: new Vector3(3, 12, 11), low: new Vector3(0, -3.6, 11.5) },
  horizon: { full: new Vector3(5, 13, 10.5), low: new Vector3(0, 1.4, 8.6) },
};

const SKY = [
  /* sunset: a banded sun, thin clouds, stars above */ `
    vec2 s = (ang - uFocal.xy)/uFocal.z; float r = length(s); float y = s.y;
    col = mix(uLow*.72, uMid*1.15, smoothstep(-1., 8.5, el)); col = mix(col, uTop, smoothstep(6., 30., el));
    float cl = fbm(vec2(ang.x*.035, el*.32) + uTime*.006); col += uLow*smoothstep(.55,.85,cl)*exp(-abs(el-8.)*.16)*.3;
    float cut = smoothstep(0., .06, abs(fract(y*5.2 - uTime*.05) - .5) - mix(.42, .02, clamp(.55 - y*.95, 0., 1.))*.5 + .0); float slice = y > .42 ? 1. : 1.-smoothstep(-.02,.02,(clamp(.42-y,0.,1.4)*.34) - abs(fract(y*5.2 - uTime*.04) - .5));
    float disc = 1.-smoothstep(.985, 1.005, r); vec3 sun = mix(uCool, uHot, smoothstep(-.55,.7,y)); sun = mix(sun, vec3(1.,.42,.16), (1.-abs(smoothstep(-.55,.7,y)*2.-1.))*.45); col = mix(col, sun*mix(.95, 1.3, smoothstep(-.4,.8,y)), disc*slice);
    col += mix(uCool,uLow,.4)*exp(-max(r-1.,0.)*3.4)*.38*(1.-disc); col += stars(ang)*smoothstep(12., 30., el);`,
  /* harbor: a drowned moon behind rain cloud, searchlights, far lightning */ `
    col = mix(uLow, uMid, smoothstep(-3., 13., el)); col = mix(col, uTop, smoothstep(9., 36., el)); vec2 s = (ang - uFocal.xy)/uFocal.z; float r = length(s);
    float cl = fbm(vec2(ang.x*.05 + uTime*.012, el*.12)); float moon = (1.-smoothstep(.97,1.01,r))*(.55+.45*fbm(s*2.3+4.)); col += uHot*moon*1.1*(1.-smoothstep(.45,.75,cl)*.75); col += uCool*exp(-r*.75)*.4;
    col += uLow*smoothstep(.42,.8,cl)*.5*exp(-max(el-4.,0.)*.05);
    for(int i=0;i<3;i++){ float fi = float(i); float bx = mix(-40.,38.,fi*.5) + sin(uTime*.16+fi*2.1)*13.; float a = (ang.x - bx - (el+5.)*sin(uTime*.21+fi*1.7)*.75); col += mix(uCool, uWin2, fi*.4)*exp(-abs(a)*(.95-.012*el))*exp(-max(el,0.)*.05)*.35; }
    float ft = floor(uTime*.21); float bolt = step(.62, hash11(ft))*exp(-fract(uTime*.21)*16.)*(.6+.4*sin(uTime*90.)); col += uHot*bolt*smoothstep(.35,.8,cl)*.8*exp(-abs(ang.x-(hash11(ft+3.)-.5)*90.)*.04);`,
  /* mainframe: a watching core of rings, and code falling down the dome */ `
    col = mix(uLow*.55, uMid, smoothstep(-3., 12., el)); col = mix(col, uTop, smoothstep(8., 34., el)); vec2 s = (ang - uFocal.xy)/uFocal.z; float r = length(s); float an = atan(s.y, s.x)/6.28318;
    float cx = floor(ang.x*.9); float sp = .35+hash11(cx)*.8; float fy = el*.9 + uTime*sp*5. + hash11(cx+9.)*40.; float glyph = step(.45, hash21(vec2(cx, floor(fy)) + floor(uTime*3.*hash11(cx+2.))))*step(.18,fract(ang.x*.9))*step(.2,fract(fy)); float tail = pow(fract(-fy*.045 + hash11(cx+5.)), 5.); col += uCool*glyph*tail*.75*smoothstep(1.05,1.4,r);
    for(int i=0;i<5;i++){ float fi = float(i); float rr = .3+fi*.165; float d = abs(r-rr); float seg = step(.24+.09*fi, fract(an*(3.+fi*2.) + uTime*(.03+.014*fi)*(mod(fi,2.)*2.-1.))); float w = .008+.012*hash11(fi); col += mix(uCool,uHot,.35)*(1.-smoothstep(w,w+.014,d))*seg*(1.1+.4*uBeat); col += uCool*exp(-d*22.)*.09; }
    col += uHot*exp(-r*r*46.)*2.2*(1.+.35*uBeat); float lid = abs(s.y)*2.2 + abs(s.x)*.7; col += uCool*(1.-smoothstep(.16,.19,abs(lid-.34)))*.0; col += uCool*exp(-r*2.)*.24;`,
  /* horizon: a black hole with a lensed accretion disc */ `
    vec2 s = (ang - uFocal.xy)/uFocal.z; s = mat2(.978,-.208,.208,.978)*s; float r = length(s); vec2 bend = ang + normalize(s+1e-4)*7./max(r*r,.3); col = mix(uLow*.5, uMid, smoothstep(-6., 14., el)); col = mix(col, uTop, smoothstep(6., 34., el));
    float neb = fbm(bend*.045+3.); col += mix(uLow, uCool, .25)*smoothstep(.45,.9,neb)*.5; col += stars(bend)*1.4;
    float an = atan(s.y, s.x); float dop = 1. + .55*cos(an-3.14159);
    float ring = smoothstep(.5,.56,r)*exp(-(r-.54)*6.5); float swirl = .65+.35*fbm(vec2(an*2.2 - uTime*.22, r*9.)); vec3 hot = mix(uCool, uHot, exp(-(r-.5)*4.)); col += uCool*exp(-r*1.5)*.2; col *= smoothstep(.49,.52,r); col += hot*ring*swirl*1.9*dop; col += uHot*exp(-abs(r-.545)*70.)*1.5;
    vec2 e = vec2(s.x, (s.y+.035)*6.6); float er = length(e); float ea = atan(e.y,e.x); float band = smoothstep(.62,.9,er)*exp(-(er-.8)*1.15); float front = s.y < .02 || r > .53 ? 1. : 0.; float tex = .55+.6*fbm(vec2(ea*3. - uTime*.5/max(er,.4), er*7.)); col += mix(uCool,uHot,exp(-(er-.8)*1.4))*band*tex*front*1.7*dop;`,
];

const GROUNDS = [
  `vec2 g = vec2(vP.x, vP.y + uTime*7.)/9.; float l = max(gridLine(g.x,.045), gridLine(g.y,.045)); col = uFloor*.6 + uGrid*l*(1.2+.8*uBeat)*exp(-dist*.0055) + uCool*exp(-abs(vP.x)*.022)*(.16+.12*sin(vP.y*.5+uTime*2.))*smoothstep(0.,300.,dist);`,
  `float n = fbm(vec2(vP.x*.045, vP.y*.35 - uTime*1.1)); float n2 = smoothstep(.3,.62,vnoise(vec2(vP.x*.05, vP.y*.012))); float streak = smoothstep(.36,.8,n); col = uFloor*.7 + mix(uWin2, uGrid, n2)*streak*(.12+.7*pow(vnoise(vec2(vP.x*.055+3.,2.)),2.))*smoothstep(20.,240.,dist) + uHot*exp(-abs(vP.x+62.+dist*.03)*.05)*streak*.35;`,
  `vec2 g = vP/7.; vec2 id = floor(g); vec2 f = fract(g)-.5; float h = hash21(id); float d = h<.4 ? abs(f.x) : h<.8 ? abs(f.y) : abs(abs(f.x)+abs(f.y)-.5); float w = fwidth(g.x)+fwidth(g.y); float l = (1.-smoothstep(.02,.02+w,d))/(1.+w*7.); float pad = 1.-smoothstep(.12,.12+w,length(f)); float pulse = pow(fract((id.x*.7+id.y)*.09 - uTime*.35 + h*.2), 12.); col = uFloor*.6 + uGrid*l*(.4+4.*pulse)*exp(-dist*.004) + uCool*pad*step(.86,h)*(.4+uBeat*.8)*exp(-dist*.004);`,
  `vec2 c = vP - vec2(0.,-330.); float r = length(c); vec2 g = vec2(atan(c.x,c.y)*14., log(max(r,1.))*7. + uTime*.35); float l = max(gridLine(g.x,.05), gridLine(g.y,.05)); col = uFloor*.45 + mix(uCool,uGrid,smoothstep(40.,260.,r))*l*(.75+.4*uBeat)*exp(-dist*.0035);`,
];

/** Everything behind the board. One sky shader is compiled per theme, so unused looks cost nothing. */
export class Backdrop {
  readonly group = new Group();
  private items: Mesh[] = [];
  private uSwell = { value: 0 };
  private uFocal = { value: new Vector3() };
  private focal: { full: Vector3; low: Vector3 };

  constructor(readonly theme: Theme) {
    const k = INDEX[theme.id];
    this.focal = FOCAL[theme.id];
    this.uFocal.value.copy(this.focal.full);
    const uniforms = {
      ...G,
      uTop: { value: theme.skyTop },
      uMid: { value: theme.skyMid },
      uLow: { value: theme.skyLow },
      uHot: { value: theme.sunHot },
      uCool: { value: theme.sunCool },
      uGrid: { value: theme.grid },
      uFloor: { value: theme.floor },
      uFog: { value: theme.fog },
      uBase: { value: theme.building },
      uRim: { value: theme.rim },
      uWin: { value: theme.windows },
      uWin2: { value: theme.windows[2] },
      uSwell: this.uSwell,
      uFocal: this.uFocal,
    };
    const U = `uniform float uTime, uBeat, uSwell; uniform vec3 uFocal; uniform vec3 uTop, uMid, uLow, uHot, uCool, uGrid, uFloor, uFog, uBase, uRim, uWin2; uniform vec3 uWin[3];`;

    this.add(
      new Mesh(
        new SphereGeometry(900, 32, 24),
        new ShaderMaterial({
          side: BackSide,
          depthWrite: false,
          uniforms,
          // Drawn last, at the far plane, so the board hides most of it before it is shaded.
          vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position = p.xyww; }`,
          fragmentShader: /* glsl */ `${NOISE} ${U} varying vec3 vD;
            vec3 stars(vec2 a){ vec2 g = a*1.7; vec2 id = floor(g); vec2 h = hash22(id); float d = length(fract(g)-.2-h*.6); float b = pow(hash21(id+7.), 14.); return vec3(.85,.9,1.)*b*(1.-smoothstep(.0,.09,d))*(1.2+.8*sin(uTime*(1.+h.x*4.)+h.y*40.)); }
            void main(){ vec3 d = normalize(vD); float el = degrees(asin(clamp(d.y,-1.,1.))); vec2 ang = vec2(degrees(atan(d.x, -d.z)), el); vec3 col = vec3(0.); ${SKY[k]} col *= 1. + uSwell*.35; gl_FragColor = vec4(max(col, vec3(0.)), 1.); }`,
        }),
      ),
      6,
    );

    const ground = new Mesh(
      new PlaneGeometry(1500, 1000),
      new ShaderMaterial({
        uniforms,
        vertexShader: `varying vec2 vP; varying vec3 vM; void main(){ vP = position.xy; vec4 mv = modelViewMatrix*vec4(position,1.); vM = mv.xyz; gl_Position = projectionMatrix*mv; }`,
        fragmentShader: /* glsl */ `${NOISE} ${U} varying vec2 vP; varying vec3 vM; void main(){ float dist = length(vM); vec3 col; ${GROUNDS[k]!.replace('vP.y + uTime', '-vP.y - uTime')} col = mix(col, mix(uLow,uFog,.6)*.5, smoothstep(170., 640., dist)*.8); gl_FragColor = vec4(col,1.); }`,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, GROUND, -380);
    this.add(ground, 5);

    if (theme.id === 'sunset' || theme.id === 'horizon') this.mountains(U, uniforms);
    this.skyline(U, uniforms);
    this.motes(uniforms);
  }

  private add(m: Mesh, order: number): void {
    m.frustumCulled = false;
    m.renderOrder = order;
    this.items.push(m);
    this.group.add(m);
  }

  private mountains(U: string, uniforms: Record<string, { value: unknown }>): void {
    const rng = new Rng(this.theme.id === 'sunset' ? 4 : 21);
    const geo = new PlaneGeometry(900, 210, 80, 18);
    const p = geo.getAttribute('position') as BufferAttribute;
    const amp = this.theme.id === 'sunset' ? 62 : 44;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const valley = Math.min(1, Math.max(0, (Math.abs(x) - 62) / 170));
      const ridge = Math.sin(((y + 105) / 210) * Math.PI) ** 0.7;
      const n = Math.abs(Math.sin(x * 0.031 + 1) * Math.cos(y * 0.043)) * 0.6 + rng.next() * 0.55;
      p.setZ(i, Math.max(0, ridge * valley * n * amp));
    }
    const m = new Mesh(
      geo,
      new ShaderMaterial({
        uniforms,
        vertexShader: `varying vec2 vU; varying float vH, vDi; void main(){ vU = uv*vec2(80.,18.); vH = position.z; vec4 mv = modelViewMatrix*vec4(position,1.); vDi = length(mv.xyz); gl_Position = projectionMatrix*mv; }`,
        fragmentShader: /* glsl */ `${NOISE} ${U} varying vec2 vU; varying float vH, vDi; void main(){ float l = max(max(gridLine(vU.x,.05), gridLine(vU.y,.05)), gridLine(vU.x-vU.y,.035)*.6); vec3 c = uFloor*.45 + mix(uGrid,uRim,clamp(vH/50.,0.,1.))*l*(.42+vH*.012)*(1.+uBeat*.35); c = mix(c, uFog*.55, smoothstep(180.,560.,vDi)*.6); gl_FragColor = vec4(c,1.); }`,
      }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.set(0, GROUND - 0.5, -330);
    this.add(m, 4);
  }

  private skyline(U: string, uniforms: Record<string, { value: unknown }>): void {
    const rng = new Rng(77 + INDEX[this.theme.id]);
    const id = this.theme.id;
    const count = { sunset: 90, harbor: 230, mainframe: 130, horizon: 70 }[id];
    const box = new BoxGeometry(1, 1, 1);
    const geo = new InstancedBufferGeometry();
    geo.index = box.index;
    for (const k of ['position', 'normal']) geo.setAttribute(k, box.getAttribute(k));
    const pos = new Float32Array(count * 4);
    const size = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const side = rng.sign();
      let x = 0;
      let z = 0;
      let w = 0;
      let h = 0;
      let y = GROUND;
      if (id === 'sunset') {
        x = side * rng.range(70, 330);
        z = -rng.range(150, 230);
        w = rng.range(7, 17);
        h = rng.range(8, 42) * (1 - Math.abs(x) / 620);
      } else if (id === 'harbor') {
        const near = i % 3 === 0;
        x = side * (near ? rng.range(58, 150) : rng.range(6, 330));
        z = near ? -rng.range(40, 130) : -rng.range(190, 330);
        w = rng.range(9, 21);
        h = near ? rng.range(18, 58) : rng.range(16, 74) * (0.55 + 0.45 * Math.min(1, Math.abs(x) / 90));
      } else if (id === 'mainframe') {
        x = side * rng.range(50, 300);
        z = -rng.range(40, 330);
        w = rng.range(8, 14);
        h = rng.range(14, 60) + Math.max(0, Math.abs(x) - 120) * 0.12;
      } else {
        x = side * rng.range(50, 260);
        z = -rng.range(60, 330);
        y = rng.range(-14, 74);
        w = rng.range(1.2, 6.5);
        h = w * rng.range(0.8, 2.6);
      }
      pos.set([x, y, z, rng.next()], i * 4);
      size.set([w, h, w * rng.range(0.7, 1.4), rng.next()], i * 4);
    }
    geo.setAttribute('iPos', new InstancedBufferAttribute(pos, 4));
    geo.setAttribute('iSize', new InstancedBufferAttribute(size, 4));
    geo.instanceCount = count;
    const drift = id === 'horizon';
    const look = id === 'mainframe'
      ? `float cx = floor(u/1.6); float run = pow(fract(v*.02 - uTime*(.12+.3*hash11(cx+vS.w*40.)) + hash11(cx*3.+vS.w*9.)), 9.); float ln = step(.4,hash11(cx*7.+vS.w*77.))*step(.34,fract(u/1.6))*step(fract(u/1.6),.66); col += mix(uRim,uWin[1],step(.8,hash11(cx+vS.w)))*ln*(.1+run*2.3);`
      : drift
        ? `float e = min(min(u, vS.x-u), min(v, vS.y-v)); col += uCool*(1.-smoothstep(.0,.35,e))*.5; col += uHot*max(0., -n.z)*.0 + uCool*max(0.,n.y)*.18;`
        : `vec2 g = vec2(u/1.5, v/2.1); vec2 q = floor(g), f = fract(g); float h = hash21(q+vS.w*93.); float win = step(.24,f.x)*step(f.x,.8)*step(.3,f.y)*step(f.y,.75); float far = smoothstep(.35,1.1,fwidth(g.x)+fwidth(g.y)); float lit = mix(win*step(.55,h)*(.4+h), .28, far); vec3 wc = uWin[int(hash21(vec2(vS.w*51.,floor(q.y/5.)))*2.99)]; col += wc*lit*shade*(${id === 'harbor' ? '.5' : '.55'}); float sign = step(.8,hash11(vS.w*17.))*step(abs(u-vS.x*.5),vS.x*.13)*step(.3,v/vS.y)*step(v/vS.y,.85); float gl = step(.38,hash21(floor(vec2(u*2.2,v*.9))+vS.w*7.)); col += uWin[2]*sign*gl*${id === 'harbor' ? '1.0*(.8+.2*sin(uTime*9.+vS.w*60.))' : '0.'}; col += uRim*smoothstep(1.1,.0,vS.y-v)*.55;`;
    this.add(
      new Mesh(
        geo,
        new ShaderMaterial({
          uniforms,
          vertexShader: `attribute vec4 iPos, iSize; uniform float uTime; varying vec3 vL, vN; varying vec4 vS; varying float vDi;
            void main(){ vec3 p = position*iSize.xyz; vec3 nn = normal; ${drift ? 'float a = uTime*(.05+.12*iPos.w)+iSize.w*20.; mat2 r = mat2(cos(a),-sin(a),sin(a),cos(a)); p.xy = r*p.xy; nn.xy = r*nn.xy; a *= .7; r = mat2(cos(a),-sin(a),sin(a),cos(a)); p.xz = r*p.xz; nn.xz = r*nn.xz;' : 'p.y += iSize.y*.5;'}
            vL = (position+.5)*iSize.xyz; vN = normal; vS = vec4(iSize.xyz, iPos.w); vec4 mv = modelViewMatrix*vec4(p+iPos.xyz,1.); vDi = length(mv.xyz); gl_Position = projectionMatrix*mv; }`,
          fragmentShader: /* glsl */ `${NOISE} ${U} varying vec3 vL, vN; varying vec4 vS; varying float vDi;
            void main(){ vec3 n = vN; float u = abs(n.x) > .5 ? vL.z : vL.x; float v = vL.y; vec3 col = uBase*(.38+.25*vS.w)*(abs(n.x)>.5 ? .55 : 1.); float shade = abs(n.x)>.5 ? .55 : 1.; if(abs(n.y) < .5 || ${drift ? 'true' : 'false'}){ ${look} } col = mix(col, mix(uLow,uFog,.6)*.5, smoothstep(90., 470., vDi)*${drift ? '.35' : '.72'}); gl_FragColor = vec4(col, 1.); }`,
        }),
      ),
      3,
    );
  }

  /** Small moving lights: air traffic, rain, data packets or dust, depending on the theme. */
  private motes(uniforms: Record<string, { value: unknown }>): void {
    const id = this.theme.id;
    const rng = new Rng(5);
    const quad = new PlaneGeometry(1, 1);
    const geo = new InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.getAttribute('position'));
    geo.setAttribute('uv', quad.getAttribute('uv'));
    const rain = id === 'harbor' ? 420 : 0;
    const traffic = { sunset: 70, harbor: 90, mainframe: 150, horizon: 160 }[id];
    const n = rain + traffic;
    const a = new Float32Array(n * 3);
    const b = new Float32Array(n * 3);
    const c = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      if (i < rain) {
        a.set([rng.range(-75, 75), 62, rng.range(-95, 24)], i * 3);
        b.set([-7, -100, 0], i * 3);
        c.set([rng.range(0.75, 1.15), rng.next(), 0.055, 3], i * 4);
      } else if (id === 'horizon') {
        a.set([rng.range(-150, 150), rng.range(-24, 70), rng.range(-240, 10)], i * 3);
        b.set([rng.range(-20, 20), rng.range(-6, 14), rng.range(-40, 10)], i * 3);
        c.set([rng.range(0.02, 0.06), rng.next(), rng.range(0.12, 0.5), i % 3], i * 4);
      } else if (id === 'mainframe') {
        const up = rng.next() < 0.5;
        a.set([rng.sign() * rng.range(42, 190), GROUND, rng.range(-260, -20)], i * 3);
        b.set(up ? [0, rng.range(60, 120), 0] : [rng.sign() * 120, 0.2, 0], i * 3);
        c.set([rng.range(0.08, 0.22), rng.next(), rng.range(0.3, 0.7), i % 3], i * 4);
      } else {
        const lane = i % 5;
        const s = lane % 2 ? 1 : -1;
        a.set([-s * 230, -13 + lane * 5.5 + rng.range(-0.4, 0.4), -108 - lane * 24], i * 3);
        b.set([s * 460, 0, 0], i * 3);
        c.set([rng.range(0.035, 0.05), rng.next(), rng.range(0.32, 0.55), lane % 2 ? 0 : 1], i * 4);
      }
    }
    geo.setAttribute('iA', new InstancedBufferAttribute(a, 3));
    geo.setAttribute('iB', new InstancedBufferAttribute(b, 3));
    geo.setAttribute('iC', new InstancedBufferAttribute(c, 4));
    geo.instanceCount = n;
    this.add(
      new Mesh(
        geo,
        new ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: AdditiveBlending,
          uniforms,
          vertexShader: `attribute vec3 iA, iB; attribute vec4 iC; uniform float uTime; uniform vec3 uWin[3]; uniform vec3 uCool; varying vec2 vP; varying vec3 vC;
            void main(){ float t = fract(uTime*iC.x + iC.y); vec4 mv = modelViewMatrix*vec4(iA + iB*t, 1.); vec3 d3 = (modelViewMatrix*vec4(normalize(iB),0.)).xyz; vec2 d = length(d3.xy) > .01 ? normalize(d3.xy) : vec2(1.,0.); vec2 n = vec2(-d.y,d.x); vP = uv*2.-1.;
              float len = iC.w > 2.5 ? 2.2 : iC.z*5.; mv.xy += d*position.x*len + n*position.y*iC.z*2.; vC = iC.w > 2.5 ? uCool*.3 : uWin[int(iC.w+.5)]*1.7*smoothstep(0.,.06,t)*smoothstep(1.,.94,t); gl_Position = projectionMatrix*mv; }`,
          fragmentShader: `varying vec2 vP; varying vec3 vC; void main(){ float a = max(0.,1.-length(vP)); gl_FragColor = vec4(vC*a, 1.); }`,
        }),
      ),
      7,
    );
  }

  /** `show` goes from 0 (play) to 1 (full view); `rise` lifts the low position a little. */
  update(swell: number, show: number, rise: number): void {
    this.uSwell.value = swell;
    this.uFocal.value.copy(this.focal.low);
    this.uFocal.value.y += rise * 3.2;
    this.uFocal.value.lerp(this.focal.full, show);
  }

  dispose(): void {
    for (const m of this.items) {
      m.geometry.dispose();
      (m.material as ShaderMaterial).dispose();
    }
  }
}
