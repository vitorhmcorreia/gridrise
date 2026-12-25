import { Color, Vector2, Vector4, type IUniform } from 'three';

/** Uniforms shared by reference between every material, updated once per frame. */
export const G = {
  uTime: { value: 0 } as IUniform<number>,
  uBeat: { value: 0 } as IUniform<number>,
  uRes: { value: new Vector2(1, 1) } as IUniform<Vector2>,
  uBalls: { value: Array.from({ length: 16 }, () => new Vector4()) } as IUniform<Vector4[]>,
  uBallColors: { value: Array.from({ length: 16 }, () => new Color()) } as IUniform<Color[]>,
  uBallCount: { value: 0 } as IUniform<number>,
};

export const NOISE = /* glsl */ `
float hash11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash21(i), hash21(i+vec2(1,0)), f.x), mix(hash21(i+vec2(0,1)), hash21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for(int i=0;i<4;i++){ s += a*vnoise(p); p = p*2.03+7.1; a *= .5; } return s; }
/** Anti-aliased line at whole numbers of x; w is the width in the same unit. */
float gridLine(float x, float w){ float fw = fwidth(x); float d = abs(fract(x - .5) - .5);
  float a = 1. - smoothstep(w*.5, w*.5 + fw*1.2, d); return mix(a, min(1., w / max(fw, 1e-5)) , smoothstep(.35, .8, fw)); }
`;
