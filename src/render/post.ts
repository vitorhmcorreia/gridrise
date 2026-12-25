import {
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoBlending,
  AdditiveBlending,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  RawShaderMaterial,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type Camera,
  type WebGLRenderer,
} from 'three';

const VERT = /* glsl */ `
in vec3 position; out vec2 vUv;
void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;

const HEAD = /* glsl */ `precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D tSrc; uniform vec2 uPx;`;

/** Dual-filter bloom: five taps down, eight taps up. Far cheaper than wide gaussians. */
const DOWN = /* glsl */ `${HEAD} uniform float uFirst;
vec3 pre(vec3 c){ if(uFirst < .5) return c; c = min(c, vec3(24.)); float b = max(c.r, max(c.g, c.b));
  float k = clamp(b - .62, 0., .9); k = k*k*.55; return c * max(k, b - 1.05) / max(b, 1e-4); }
vec3 tap(vec2 d){ vec3 c = pre(texture(tSrc, vUv + d*uPx).rgb); return c; }
void main(){ vec3 s = tap(vec2(0.))*4.; s += tap(vec2(-1.,-1.)); s += tap(vec2(1.,-1.)); s += tap(vec2(-1.,1.)); s += tap(vec2(1.,1.)); o = vec4(s/8., 1.); }`;

const UP = /* glsl */ `${HEAD} uniform float uGain;
vec3 t(float x, float y){ return texture(tSrc, vUv + vec2(x,y)*uPx).rgb; }
void main(){ vec3 s = t(-2.,0.)+t(2.,0.)+t(0.,2.)+t(0.,-2.) + 2.*(t(-1.,1.)+t(1.,1.)+t(-1.,-1.)+t(1.,-1.)); o = vec4(s/12.*uGain, 1.); }`;

const FINAL = /* glsl */ `${HEAD}
uniform sampler2D tBloom; uniform float uTime, uBloom, uAberration, uScan, uDesat, uWarp, uFade, uGrain; uniform vec3 uFlash, uEdge; uniform vec2 uOut; uniform vec2 uFocus;
float h(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){
  vec2 uv = vUv; vec2 c = uv - .5;
  if(uWarp > .0005){ vec2 f = uv - uFocus; f.x *= uOut.x/uOut.y; float d = length(f); uv += (uv - uFocus) * uWarp * exp(-d*3.) * sin(d*26. - uTime*22.); }
  vec3 col; float ab = uAberration * (0.25 + dot(c,c)*3.);
  if(ab > .0004){ col.r = texture(tSrc, uv + c*ab).r; col.g = texture(tSrc, uv).g; col.b = texture(tSrc, uv - c*ab).b; }
  else col = texture(tSrc, uv).rgb;
  col = max(col, 0.) + max(texture(tBloom, uv).rgb, 0.) * uBloom;
  col += uFlash*mix(.3, 1.3, smoothstep(.08,.45,dot(c,c)*1.4)) + uEdge*smoothstep(.2,.5,dot(c,c));
  // Filmic shoulder on the brightest channel, so that neon keeps its hue, with a little bleed to white.
  float m = max(col.r, max(col.g, col.b));
  float t = 1. - exp(-m*1.18); vec3 hue = col / max(m, 1e-4);
  hue = mix(hue, vec3(1.), smoothstep(1.4, 9., m)*.75);
  col = hue * t;
  float l = dot(col, vec3(.2126,.7152,.0722)); col = mix(col, vec3(l), uDesat);
  // Lift the shadows towards indigo: black never looks dead.
  col += vec3(.006,.003,.013)*(1.-l);
  col *= 1. - dot(c,c)*.72;
  if(uScan > 0.){ float s = sin(vUv.y*uOut.y*3.14159/1.5)*.5+.5; col *= 1. - uScan*(.16*s) ; col *= 1.+uScan*.07; }
  col *= uFade;
  col = mix(col*12.92, 1.055*pow(max(col, vec3(0.)), vec3(1./2.4)) - .055, step(.0031308, col));
  col += (h(gl_FragCoord.xy + fract(uTime)*91.7) - .5) * uGrain;
  o = vec4(col, 1.);
}`;

export class Post {
  private quad: Mesh<PlaneGeometry, RawShaderMaterial>;
  private scene = new Scene();
  private cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private down: RawShaderMaterial;
  private up: RawShaderMaterial;
  final: RawShaderMaterial;
  target!: WebGLRenderTarget;
  private chain: WebGLRenderTarget[] = [];
  private samples = -1;
  levels = 6;

  constructor(private gl: WebGLRenderer) {
    const mat = (fragmentShader: string, uniforms: Record<string, { value: unknown }>) =>
      new RawShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: VERT,
        fragmentShader,
        uniforms: { tSrc: { value: null }, uPx: { value: new Vector2() }, ...uniforms },
        depthTest: false,
        depthWrite: false,
        blending: NoBlending,
      });
    this.down = mat(DOWN, { uFirst: { value: 0 } });
    this.up = mat(UP, { uGain: { value: 1 } });
    this.up.blending = AdditiveBlending;
    this.up.transparent = true;
    this.final = mat(FINAL, {
      tBloom: { value: null },
      uTime: { value: 0 },
      uBloom: { value: 1 },
      uAberration: { value: 0 },
      uScan: { value: 0 },
      uDesat: { value: 0 },
      uWarp: { value: 0 },
      uFade: { value: 1 },
      uGrain: { value: 0.022 },
      uFlash: { value: new Vector3() },
      uEdge: { value: new Vector3() },
      uOut: { value: new Vector2(1, 1) },
      uFocus: { value: new Vector2(0.5, 0.5) },
    });
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.final);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Forget the current targets, so that the next resize makes new ones. */
  reset(): void {
    this.samples = -1;
  }

  resize(w: number, h: number, samples: number): void {
    if (this.target && this.target.width === w && this.target.height === h && this.samples === samples) return;
    this.samples = samples;
    this.target?.dispose();
    this.chain.forEach((t) => t.dispose());
    this.chain = [];
    const opt = { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false } as const;
    this.target = new WebGLRenderTarget(w, h, { ...opt, samples, depthBuffer: true });
    let cw = w;
    let ch = h;
    for (let i = 0; i < this.levels; i++) {
      cw = Math.max(2, cw >> 1);
      ch = Math.max(2, ch >> 1);
      this.chain.push(new WebGLRenderTarget(cw, ch, { ...opt, depthBuffer: false }));
    }
  }

  private blit(mat: RawShaderMaterial, to: WebGLRenderTarget | null): void {
    this.quad.material = mat;
    this.gl.setRenderTarget(to);
    this.gl.render(this.scene, this.cam);
  }

  render(scene: Scene, camera: Camera, bloom: boolean): void {
    const gl = this.gl;
    gl.setRenderTarget(this.target);
    gl.clear();
    gl.render(scene, camera);
    const auto = gl.autoClear;
    gl.autoClear = false;
    if (bloom) {
      let src = this.target;
      this.chain.forEach((t, i) => {
        this.down.uniforms.tSrc!.value = src.texture;
        (this.down.uniforms.uPx!.value as Vector2).set(1 / src.width, 1 / src.height);
        this.down.uniforms.uFirst!.value = i === 0 ? 1 : 0;
        this.blit(this.down, t);
        src = t;
      });
      for (let i = this.chain.length - 1; i > 0; i--) {
        const s = this.chain[i]!;
        this.up.uniforms.tSrc!.value = s.texture;
        (this.up.uniforms.uPx!.value as Vector2).set(0.5 / s.width, 0.5 / s.height);
        this.up.uniforms.uGain!.value = 0.86;
        this.blit(this.up, this.chain[i - 1]!);
      }
    }
    const u = this.final.uniforms;
    u.tSrc!.value = this.target.texture;
    u.tBloom!.value = this.chain[0]!.texture;
    this.blit(this.final, null);
    gl.autoClear = auto;
  }
}
