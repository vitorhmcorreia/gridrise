import {
  AdditiveBlending,
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three';
import { G, NOISE } from './shared';

function instanced(attrs: Record<string, number>, max: number) {
  const geo = new InstancedBufferGeometry();
  const quad = new PlaneGeometry(1, 1);
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  geo.setAttribute('uv', quad.getAttribute('uv'));
  const out: Record<string, InstancedBufferAttribute> = {};
  for (const [name, size] of Object.entries(attrs)) {
    const a = new InstancedBufferAttribute(new Float32Array(max * size), size);
    a.setUsage(DynamicDrawUsage);
    geo.setAttribute(name, a);
    out[name] = a;
  }
  geo.instanceCount = 0;
  return { geo, attr: out };
}

const additive = { transparent: true, depthWrite: false, blending: AdditiveBlending } as const;

/** Sprite shapes, chosen per instance in the shader. */
export const Shape = { Glow: 0, Ring: 1, Snow: 2, Chevron: 3, Shield: 4, Plus: 5, Diamond: 6, Cross: 7, Timer: 8 } as const;

/** Camera-facing sprites, rebuilt every frame. All shapes are drawn with distance functions. */
export class Sprites {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private a: Record<string, InstancedBufferAttribute>;
  private n = 0;
  constructor(private max = 256) {
    const { geo, attr } = instanced({ iPos: 3, iCol: 3, iInfo: 4 }, max);
    this.a = attr;
    const mat = new ShaderMaterial({
      ...additive,
      depthTest: true,
      vertexShader: /* glsl */ `
        attribute vec3 iPos, iCol; attribute vec4 iInfo; varying vec2 vP; varying vec3 vC; varying vec2 vI;
        void main(){ vP = uv*2.-1.; vC = iCol; vI = iInfo.yz;
          vec4 mv = modelViewMatrix * vec4(iPos, 1.); mv.xy += position.xy * iInfo.x * 2.; mv.z += iInfo.w;
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP; varying vec3 vC; varying vec2 vI;
        float seg(vec2 p, vec2 a, vec2 b){ vec2 q = p-a, d = b-a; return length(q - d*clamp(dot(q,d)/dot(d,d),0.,1.)); }
        float ink(float d, float w){ float f = fwidth(d); return 1. - smoothstep(w, w+f*1.5, d); }
        void main(){ float r = length(vP); float a = 0.; int s = int(vI.x + .5); vec2 p = vP;
          if(s==0){ float g = max(0., 1.-r); a = g*g*g; }
          else if(s==1){ a = ink(abs(r-.82), .035) ; a += .25*smoothstep(.5,.82,r)*step(r,.82); }
          else if(s==2){ float an = atan(p.y,p.x); an = mod(an, 1.0472) - .5236; vec2 q = r*vec2(cos(an), abs(sin(an)));
            vec2 q2 = mat2(.866,.5,-.5,.866)*vec2(r*cos(an), abs(r*sin(an))); a = ink(seg(q2, vec2(0.), vec2(.62,.36)*1.0), .05);
            float an2 = mod(atan(p.y,p.x)+.5236, 1.0472)-.5236; vec2 k = r*vec2(cos(an2), abs(sin(an2)));
            a = max(ink(seg(k, vec2(0.), vec2(.66,0.)), .045), ink(seg(k, vec2(.4,0.), vec2(.56,.15)), .04)); }
          else if(s==3){ vec2 q = vec2(p.x, abs(p.y)); a = max(ink(seg(q, vec2(.05,0.), vec2(-.3,.42)), .07), ink(seg(q, vec2(.5,0.), vec2(.15,.42)), .07)); }
          else if(s==4){ vec2 q = vec2(abs(p.x), p.y); float d = min(seg(q, vec2(0.,.55), vec2(.45,.38)), min(seg(q, vec2(.45,.38), vec2(.4,-.1)), seg(q, vec2(.4,-.1), vec2(0.,-.55)))); a = ink(d, .055); }
          else if(s==5){ vec2 q = abs(p); a = max(ink(max(q.x-.12, q.y-.5), .0), ink(max(q.y-.12, q.x-.5), .0)); }
          else if(s==6){ float d = abs(abs(p.x)+abs(p.y)-.5); a = max(ink(d, .06), ink(abs(p.x)+abs(p.y), .2)); }
          else if(s==7){ vec2 q = abs(p); float arm = min(max(q.x-.03, abs(q.y-.72)-.22), max(q.y-.03, abs(q.x-.72)-.22)); a = ink(arm, .0) + ink(r, .05); }
          else { float an = atan(p.x, p.y)/6.28318; an = an < 0. ? an+1. : an; a = ink(abs(r-.86), .05) * (an < vI.y ? 1. : .16); }
          if(a < .003) discard; gl_FragColor = vec4(vC*a, 1.); }`,
    });
    this.mesh = new Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
  }
  begin(): void {
    this.n = 0;
  }
  /** `lift` moves the sprite towards the camera, so that floors don't cut it in half. */
  add(x: number, y: number, z: number, size: number, col: Color, power: number, shape: number = Shape.Glow, arg = 0, lift = 0): void {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.a.iPos!.setXYZ(i, x, y, z);
    this.a.iCol!.setXYZ(i, col.r * power, col.g * power, col.b * power);
    this.a.iInfo!.setXYZW(i, size, shape, arg, lift);
  }
  end(): void {
    flush(this.mesh.geometry, this.a, this.n);
  }
}

function flush(geo: InstancedBufferGeometry, attrs: Record<string, InstancedBufferAttribute>, n: number): void {
  geo.instanceCount = n;
  for (const a of Object.values(attrs)) {
    a.clearUpdateRanges();
    a.addUpdateRange(0, n * a.itemSize);
    a.needsUpdate = n > 0;
  }
}

/** Screen-space thick lines, rebuilt every frame. */
export class Lines {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private a: Record<string, InstancedBufferAttribute>;
  private n = 0;
  constructor(private max = 512) {
    const { geo, attr } = instanced({ iA: 3, iB: 3, iCol: 4, iW: 2 }, max);
    this.a = attr;
    const mat = new ShaderMaterial({
      ...additive,
      uniforms: { uRes: G.uRes, uTime: G.uTime },
      vertexShader: /* glsl */ `
        attribute vec3 iA, iB; attribute vec4 iCol; attribute vec2 iW; uniform vec2 uRes; varying vec4 vC; varying vec3 vL; varying float vDash;
        void main(){ vec4 a = projectionMatrix*modelViewMatrix*vec4(iA,1.), b = projectionMatrix*modelViewMatrix*vec4(iB,1.);
          vec2 sa = a.xy/a.w*uRes*.5, sb = b.xy/b.w*uRes*.5; vec2 d = sb-sa; float len = max(length(d), 1e-3); d /= len; vec2 n = vec2(-d.y, d.x);
          float w = iW.x * uRes.y/900. + 1.5; float t = position.x+.5; vec4 p = mix(a, b, t);
          p.xy += (n*position.y*w*2. + d*position.x*w)/uRes*2.*p.w; vC = iCol; vL = vec3(position.y*2., t*length(iB-iA), w); vDash = iW.y; gl_Position = p; }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; varying vec4 vC; varying vec3 vL; varying float vDash;
        void main(){ float a = 1.-abs(vL.x); a = smoothstep(0., .9, a); if(vDash > 0.) a *= smoothstep(.42,.5,abs(fract(vL.y/vDash - uTime*1.6)-.5)+.17); gl_FragColor = vec4(vC.rgb*vC.a*a, 1.); }`,
    });
    this.mesh = new Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 15;
  }
  begin(): void {
    this.n = 0;
  }
  add(a: readonly number[], b: readonly number[], col: Color, alpha: number, width = 1.5, dash = 0): void {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.a.iA!.setXYZ(i, a[0]!, a[1]!, a[2]!);
    this.a.iB!.setXYZ(i, b[0]!, b[1]!, b[2]!);
    this.a.iCol!.setXYZW(i, col.r, col.g, col.b, alpha);
    this.a.iW!.setXY(i, width, dash);
  }
  /** Edges of a box. With `eye`, the three that meet at the corner nearest the viewer are faint. */
  box(lo: readonly number[], hi: readonly number[], col: Color, alpha: number, width: number, eye?: readonly number[]): void {
    const p = (k: number) => [k & 1 ? hi[0]! : lo[0]!, k & 2 ? hi[1]! : lo[1]!, k & 4 ? hi[2]! : lo[2]!];
    let near = -1;
    if (eye) near = [0, 1, 2].reduce((n, a) => n | (eye[a]! > (lo[a]! + hi[a]!) / 2 ? 1 << a : 0), 0);
    for (let k = 0; k < 8; k++) for (const b of [1, 2, 4]) if (!(k & b)) this.add(p(k), p(k | b), col, k === near || (k | b) === near ? alpha * 0.22 : alpha, width);
  }
  end(): void {
    flush(this.mesh.geometry, this.a, this.n);
  }
}

/** Fire-and-forget particles. The CPU writes each one once; the GPU moves it from then on. */
export class Particles {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private a: Record<string, InstancedBufferAttribute>;
  private head = 0;
  private dirty: [number, number] | null = null;
  density = 1;
  constructor(private max = 4096) {
    const { geo, attr } = instanced({ iPos: 3, iVel: 3, iCol: 3, iInfo: 4 }, max);
    this.a = attr;
    for (let i = 0; i < max; i++) attr.iInfo!.setXYZW(i, -99, 0.01, 0, 1);
    geo.instanceCount = max;
    const mat = new ShaderMaterial({
      ...additive,
      uniforms: { uTime: G.uTime, uGravity: { value: new Vector3(0, 0, -9) } },
      vertexShader: /* glsl */ `
        attribute vec3 iPos, iVel, iCol; attribute vec4 iInfo; uniform float uTime; uniform vec3 uGravity; varying vec2 vP; varying vec3 vC;
        void main(){ float t = uTime - iInfo.x; float k = t/iInfo.y; vP = uv*2.-1.;
          if(k < 0. || k >= 1.){ gl_Position = vec4(2.,2.,2.,1.); vC = vec3(0.); return; }
          float dr = iInfo.w; float e = (1.-exp(-dr*t))/dr; vec3 p = iPos + iVel*e + uGravity*t*t*.5; vec3 v = iVel*exp(-dr*t) + uGravity*t;
          vec4 mv = modelViewMatrix*vec4(p,1.); vec3 mvV = (modelViewMatrix*vec4(v,0.)).xyz; float sp = length(mvV.xy);
          vec2 d = sp > .01 ? mvV.xy/sp : vec2(1.,0.); vec2 n = vec2(-d.y,d.x); float s = iInfo.z*(1.-k*k);
          mv.xy += d*position.x*(s + min(sp*.045, 1.6)) + n*position.y*s; vC = iCol*(1.-k)*(1.-k*.4); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: /* glsl */ `varying vec2 vP; varying vec3 vC; void main(){ float a = max(0., 1.-length(vP)); gl_FragColor = vec4(vC*a*a*2., 1.); }`,
    });
    this.mesh = new Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 18;
  }
  emit(p: readonly number[], v: readonly number[], col: Color, power: number, life: number, size: number, drag = 2.5): void {
    if (this.density < 1 && Math.random() > this.density) return;
    const i = this.head;
    this.head = (this.head + 1) % this.max;
    this.a.iPos!.setXYZ(i, p[0]!, p[1]!, p[2]!);
    this.a.iVel!.setXYZ(i, v[0]!, v[1]!, v[2]!);
    this.a.iCol!.setXYZ(i, col.r * power, col.g * power, col.b * power);
    this.a.iInfo!.setXYZW(i, G.uTime.value, life, size, drag);
    if (!this.dirty) this.dirty = [i, i];
    else if (i < this.dirty[0]) this.dirty = [0, this.max - 1];
    else this.dirty[1] = i;
  }
  burst(p: readonly number[], n: number, speed: number, col: Color, power: number, life: number, size: number): void {
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const m = speed * (0.25 + Math.random() * 0.9);
      this.emit(p, [s * Math.cos(a) * m, s * Math.sin(a) * m, u * m], col, power * (0.5 + Math.random()), life * (0.4 + Math.random() * 0.8), size * (0.5 + Math.random()));
    }
  }
  flush(): void {
    if (!this.dirty) return;
    const [a, b] = this.dirty;
    for (const at of Object.values(this.a)) {
      at.clearUpdateRanges();
      at.addUpdateRange(a * at.itemSize, (b - a + 1) * at.itemSize);
      at.needsUpdate = true;
    }
    this.dirty = null;
  }
  clear(): void {
    for (let i = 0; i < this.max; i++) this.a.iInfo!.setX(i, -99);
    this.dirty = [0, this.max - 1];
  }
}
export { NOISE };
