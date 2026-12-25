import { ClampToEdgeWrapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, type Color } from 'three';
import { Cell } from '../sim/types';

/**
 * A small texture that covers the board: rgb is light cast by the balls, a is the height of a
 * travelling wave. It is computed on the CPU at two texels per cell, so the floor, walls and
 * buildings all get dynamic light and ripples for the price of one texture read.
 */
export class Field {
  readonly tw: number;
  readonly th: number;
  readonly tex: DataTexture;
  private data: Uint16Array;
  private light: Float32Array;
  private z: Float32Array;
  private vz: Float32Array;
  private solid: Uint8Array;

  constructor(readonly w: number, readonly h: number) {
    this.tw = w * 2;
    this.th = h * 2;
    const n = this.tw * this.th;
    this.data = new Uint16Array(n * 4);
    this.light = new Float32Array(n * 3);
    this.z = new Float32Array(n);
    this.vz = new Float32Array(n);
    this.solid = new Uint8Array(n);
    this.tex = new DataTexture(this.data, this.tw, this.th, RGBAFormat, HalfFloatType);
    this.tex.minFilter = this.tex.magFilter = LinearFilter;
    this.tex.wrapS = this.tex.wrapT = ClampToEdgeWrapping;
  }

  setCells(cells: Uint8Array): void {
    for (let y = 0; y < this.th; y++)
      for (let x = 0; x < this.tw; x++) this.solid[y * this.tw + x] = cells[(y >> 1) * this.w + (x >> 1)]! >= Cell.Wall ? 1 : 0;
  }

  poke(x: number, y: number, force: number, radius: number): void {
    const cx = x * 2;
    const cy = y * 2;
    const r = radius * 2;
    for (let j = Math.max(0, Math.floor(cy - r)); j <= Math.min(this.th - 1, cy + r); j++)
      for (let i = Math.max(0, Math.floor(cx - r)); i <= Math.min(this.tw - 1, cx + r); i++) {
        const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cy) / r;
        if (d < 1) this.vz[j * this.tw + i]! += force * (1 - d * d) ** 2;
      }
  }

  glow(x: number, y: number, col: Color, power: number, radius: number): void {
    const cx = x * 2;
    const cy = y * 2;
    const r = radius * 2;
    for (let j = Math.max(0, Math.floor(cy - r)); j <= Math.min(this.th - 1, cy + r); j++)
      for (let i = Math.max(0, Math.floor(cx - r)); i <= Math.min(this.tw - 1, cx + r); i++) {
        const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cy) / r;
        if (d >= 1) continue;
        const f = power * (1 - d) ** 2;
        const k = (j * this.tw + i) * 3;
        this.light[k]! += col.r * f;
        this.light[k + 1]! += col.g * f;
        this.light[k + 2]! += col.b * f;
      }
  }

  update(dt: number): void {
    const { tw, th, z, vz, solid } = this;
    const steps = dt > 0.012 ? 2 : 1;
    const h = Math.min(dt, 1 / 30) / steps;
    for (let s = 0; s < steps; s++) {
      for (let y = 0; y < th; y++)
        for (let x = 0; x < tw; x++) {
          const i = y * tw + x;
          if (solid[i]) continue;
          const c = z[i]!;
          const l = x > 0 && !solid[i - 1] ? z[i - 1]! : c;
          const r = x < tw - 1 && !solid[i + 1] ? z[i + 1]! : c;
          const d = y > 0 && !solid[i - tw] ? z[i - tw]! : c;
          const u = y < th - 1 && !solid[i + tw] ? z[i + tw]! : c;
          vz[i]! += ((l + r + d + u - 4 * c) * 900 - c * 14) * h;
        }
      const damp = Math.exp(-2.6 * h);
      for (let i = 0; i < z.length; i++) {
        vz[i]! *= damp;
        z[i] = solid[i] ? z[i]! * 0.9 : Math.max(-2, Math.min(2, z[i]! + vz[i]! * h));
      }
    }
    const { data, light } = this;
    for (let i = 0, k = 0, q = 0; i < z.length; i++, k += 3, q += 4) {
      data[q] = DataUtils.toHalfFloat(Math.min(8, light[k]!));
      data[q + 1] = DataUtils.toHalfFloat(Math.min(8, light[k + 1]!));
      data[q + 2] = DataUtils.toHalfFloat(Math.min(8, light[k + 2]!));
      data[q + 3] = DataUtils.toHalfFloat(z[i]!);
    }
    light.fill(0);
    this.tex.needsUpdate = true;
  }

  dispose(): void {
    this.tex.dispose();
  }
}
