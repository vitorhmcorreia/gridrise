import type { ThemeId } from '../sim/levels';
import type { BallKind, PickupKind } from '../sim/types';
import { hz, SONGS, type Song } from './songs';

const LOOKAHEAD = 0.16;

function noiseBuffer(ctx: BaseAudioContext, sec: number): AudioBuffer {
  const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

/** Impulse response made from decaying, darkening noise. `gate` cuts it dead: the 80s snare. */
function impulse(ctx: BaseAudioContext, sec: number, decay: number, gate: boolean): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * sec);
  const b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let lp = 0;
    let energy = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const env = gate ? (t < 0.86 ? 0.75 + 0.25 * (1 - t) : Math.max(0, (1 - t) / 0.14)) : Math.exp(-t * decay);
      const k = gate ? 0.6 : 0.65 * (1 - t) + 0.06;
      lp += (Math.random() * 2 - 1 - lp) * k;
      d[i] = lp * env;
      energy += d[i]! ** 2;
    }
    const g = 1 / Math.sqrt(energy);
    for (let i = 0; i < n; i++) d[i]! *= g;
  }
  return b;
}

function saturate(drive: number): Float32Array<ArrayBuffer> {
  const c = new Float32Array(1025);
  for (let i = 0; i < c.length; i++) c[i] = Math.tanh(((i / 512 - 1) * drive)) / Math.tanh(drive);
  return c;
}

/** Shared mixer and instruments. It works on a live or an offline context, so it can be measured. */
export class Engine {
  readonly master: GainNode;
  readonly music: GainNode;
  /** Dips under important effects. Apart from `music`, which holds the player's volume. */
  private room: GainNode;
  readonly sfx: GainNode;
  private duck: GainNode;
  private tone: BiquadFilterNode;
  private reverb: GainNode;
  private gated: GainNode;
  private echo: GainNode;
  private noise: AudioBuffer;
  private bassBus: WaveShaperNode;
  song: Song = SONGS.sunset;
  private step = 0;
  private bar = 0;
  private nextAt = 0;
  playing = false;
  /** 0 pads and arpeggio, 1 adds kick and bass, 2 adds the full kit, 3 adds the lead. */
  intensity = 0;
  private kicks: number[] = [];

  constructor(readonly ctx: BaseAudioContext) {
    const g = (v: number, to?: AudioNode) => {
      const n = ctx.createGain();
      n.gain.value = v;
      if (to) n.connect(to);
      return n;
    };
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -5;
    limiter.knee.value = 3;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.09;
    const trim = g(0.86, ctx.destination);
    limiter.connect(trim);
    this.master = g(1, limiter);
    this.music = g(0.7, this.master);
    this.sfx = g(0.8, this.master);
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = 19000;
    this.tone.Q.value = 0.6;
    // Carve the low mids and open the top: measured against the spectrum of the finished mix.
    const mud = ctx.createBiquadFilter();
    mud.type = 'peaking';
    mud.frequency.value = 210;
    mud.Q.value = 0.8;
    mud.gain.value = -4.5;
    const air = ctx.createBiquadFilter();
    air.type = 'highshelf';
    air.frequency.value = 2600;
    air.gain.value = 5.5;
    this.room = g(1, this.music);
    this.tone.connect(mud).connect(air).connect(this.room);
    this.duck = g(1, this.tone);

    const send = (buffer: AudioBuffer, level: number, to: AudioNode) => {
      const c = ctx.createConvolver();
      c.normalize = false;
      c.buffer = buffer;
      c.connect(g(level, to));
      return g(1, c);
    };
    this.reverb = send(impulse(ctx, 2.8, 6, false), 0.55, this.master);
    this.gated = send(impulse(ctx, 0.3, 1, true), 0.9, this.tone);

    // Ping-pong echo, a dotted eighth apart.
    this.echo = g(1);
    const dl = ctx.createDelay(1.5);
    const dr = ctx.createDelay(1.5);
    const fb = g(0.42);
    const damp = ctx.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 3400;
    const pl = ctx.createStereoPanner();
    const pr = ctx.createStereoPanner();
    pl.pan.value = -0.75;
    pr.pan.value = 0.75;
    this.echo.connect(dl);
    dl.connect(pl).connect(this.duck);
    dl.connect(dr);
    dr.connect(pr).connect(this.duck);
    dr.connect(damp).connect(fb).connect(dl);
    this.delays = [dl, dr];

    this.bassBus = ctx.createWaveShaper();
    this.bassBus.curve = saturate(1.2);
    this.bassBus.connect(g(0.8, this.duck));
    this.noise = noiseBuffer(ctx, 2);
  }
  private delays: DelayNode[];

  // -------------------------------------------------------------- transport

  setSong(id: ThemeId, at = this.ctx.currentTime): void {
    const next = SONGS[id];
    if (next === this.song && this.playing) return;
    this.song = next;
    this.bassBus.curve = saturate(next.drive);
    const beat = 60 / next.bpm;
    for (const d of this.delays) d.delayTime.setValueAtTime(beat * 0.75, at);
    this.step = 0;
    this.bar = 0;
    this.nextAt = at + 0.08;
    this.kicks = [];
    this.playing = true;
  }

  stop(): void {
    this.playing = false;
  }

  /** Schedule every sixteenth note that starts before `until`. */
  pump(until = this.ctx.currentTime + LOOKAHEAD): void {
    if (!this.playing) return;
    // After a stall (a hidden tab, a slow load) skip ahead instead of playing catch-up.
    if (this.nextAt < this.ctx.currentTime - 0.05) this.nextAt = this.ctx.currentTime + 0.03;
    while (this.nextAt < until) {
      this.tick(this.nextAt);
      const s = 60 / this.song.bpm / 4;
      this.nextAt += s * (1 + (this.step % 2 ? -this.song.swing : this.song.swing));
      this.step++;
      if (this.step === 16) {
        this.step = 0;
        this.bar++;
      }
    }
  }

  /** Decaying pulse that follows the kick drum; it drives the lights. */
  beat(now = this.ctx.currentTime): number {
    while (this.kicks.length > 1 && this.kicks[1]! <= now) this.kicks.shift();
    const k = this.kicks[0];
    return k === undefined || k > now ? 0 : Math.exp(-(now - k) * 7);
  }

  get chordNow(): number[] {
    return this.song.chords[this.bar % this.song.chords.length]!.notes;
  }

  private tick(t: number): void {
    const { song, step, bar, intensity } = this;
    const s16 = 60 / song.bpm / 4;
    const ch = song.chords[bar % song.chords.length]!;
    const section = Math.floor(bar / 8);
    const last = bar % 8 === 7;
    if (step === 0) {
      for (const [i, n] of ch.notes.entries()) this.pad(t, hz(n), s16 * 16, 0.05 * (intensity > 1 ? 0.85 : 1.1), i);
      if (bar % 8 === 0 && intensity >= 2) this.crash(t);
    }
    const a = song.arp[step]!;
    if (a >= 0 && (intensity < 3 || step % 2 === 0 || section % 2 === 0)) {
      const n = ch.notes[a % 3]! + 12 * Math.floor(a / 3) + (intensity >= 3 ? 12 : 0);
      this.pluck(t, hz(n), 0.05 * (step % 4 === 0 ? 1.25 : 0.85), Math.sin(step * 1.3 + bar) * 0.55, 1100 * song.bright + intensity * 600);
    }
    if (intensity >= 1) {
      if (song.kick.includes(step) && !(last && step >= 12 && intensity >= 2)) this.kick(t);
      const b = song.bass[step];
      if (b !== null && b !== undefined) this.bass(t, hz(ch.root + b), s16 * 0.92, step % 4 === 0 ? 1 : 0.8);
    }
    if (intensity >= 2) {
      if (song.snare.includes(step)) this.snare(t, 1);
      const h = song.hat[step];
      if (h === 'x') this.hat(t, 0.045, step % 4 === 2 ? 0.9 : 0.5);
      if (h === 'o') this.hat(t, 0.2, 0.6);
      if (last && step >= 10) this.tom(t, hz(57 - (step - 10) * 2.4), 0.55 + (step - 10) * 0.05);
    }
    // The lead sings in every other 8-bar section, so it stays a hook and not a drone.
    if (intensity >= 3 || (intensity >= 2 && section % 2 === 1)) {
      const at = (bar % 8) * 16 + step;
      const n = song.lead.find((x) => x.step === at);
      if (n) this.lead(t, hz(n.midi), n.len * s16 * 0.95, intensity >= 3 ? 0.12 : 0.095);
    }
  }

  // ------------------------------------------------------------ instruments

  private osc(type: OscillatorType, f: number, t: number, stop: number, to: AudioNode, detune = 0): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.detune.value = detune;
    o.connect(to);
    o.start(t);
    o.stop(stop);
    return o;
  }
  private env(t: number, peak: number, attack: number, decay: number, to: AudioNode): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(to);
    return g;
  }
  private filt(type: BiquadFilterType, f: number, q: number, to: AudioNode): BiquadFilterNode {
    const b = this.ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.connect(to);
    return b;
  }
  private hiss(t: number, dur: number, to: AudioNode): void {
    const n = this.ctx.createBufferSource();
    n.buffer = this.noise;
    n.start(t, Math.random() * 1.5, dur);
    n.connect(to);
  }
  private panned(pan: number, to: AudioNode): StereoPannerNode {
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(to);
    return p;
  }

  private kick(t: number): void {
    const g = this.env(t, 0.95, 0.002, 0.3, this.tone);
    const o = this.osc('sine', 165, t, t + 0.34, g);
    o.frequency.exponentialRampToValueAtTime(47, t + 0.09);
    this.hiss(t, 0.012, this.filt('highpass', 2400, 0.7, this.env(t, 0.28, 0.001, 0.012, this.tone)));
    // Sidechain: everything melodic breathes around the kick.
    const d = this.duck.gain;
    d.setValueAtTime(0.34, t);
    d.linearRampToValueAtTime(1, t + 0.24);
    this.kicks.push(t);
  }
  private snare(t: number, v: number): void {
    const body = this.env(t, 0.34 * v, 0.001, 0.13, this.tone);
    const o = this.osc('triangle', 235, t, t + 0.16, body);
    o.frequency.exponentialRampToValueAtTime(165, t + 0.07);
    const crack = this.env(t, 0.42 * v, 0.001, 0.17, this.tone);
    crack.connect(this.gated);
    this.hiss(t, 0.2, this.filt('highpass', 1100, 0.5, this.filt('peaking', 3800, 0.8, crack)));
  }
  private hat(t: number, dur: number, v: number): void {
    this.hiss(t, dur + 0.02, this.filt('highpass', 7800, 0.8, this.env(t, 0.13 * v, 0.001, dur, this.panned(0.22, this.duck))));
  }
  private crash(t: number): void {
    const g = this.env(t, 0.17, 0.002, 1.6, this.duck);
    g.connect(this.reverb);
    this.hiss(t, 1.4, this.filt('highpass', 5200, 0.4, g));
  }
  private tom(t: number, f: number, v: number): void {
    const g = this.env(t, 0.5 * v, 0.002, 0.24, this.tone);
    g.connect(this.gated);
    const o = this.osc('sine', f * 1.7, t, t + 0.28, g);
    o.frequency.exponentialRampToValueAtTime(f * 0.8, t + 0.12);
  }
  private bass(t: number, f: number, dur: number, v: number): void {
    const g = this.env(t, 0.42 * v, 0.004, dur * 1.25, this.bassBus);
    const lp = this.filt('lowpass', 300, 5, g);
    lp.frequency.setValueAtTime(Math.min(3400, (1050 + this.intensity * 420) * this.song.bright), t);
    lp.frequency.exponentialRampToValueAtTime(170, t + dur);
    const end = t + dur * 1.3;
    this.osc('sawtooth', f * 2, t, end, lp, -7);
    this.osc('sawtooth', f * 2, t, end, lp, 8);
    this.osc('square', f, t, end, lp);
  }
  private pad(t: number, f: number, dur: number, v: number, i: number): void {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.35);
    g.gain.setValueAtTime(v, t + dur - 0.1);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.6);
    const p = this.panned((i % 2 ? 1 : -1) * 0.38, this.duck);
    g.connect(p);
    g.connect(this.reverb);
    const lp = this.filt('lowpass', 700, 0.8, g);
    const top = (1500 + this.intensity * 520) * this.song.bright;
    lp.frequency.setValueAtTime(top * 0.5, t);
    lp.frequency.linearRampToValueAtTime(top, t + dur * 0.6);
    lp.frequency.linearRampToValueAtTime(top * 0.6, t + dur + 0.6);
    for (const d of [-11, 9]) this.osc('sawtooth', f, t, t + dur + 0.65, lp, d + i);
  }
  private pluck(t: number, f: number, v: number, pan: number, bright: number): void {
    const p = this.panned(pan, this.duck);
    const g = this.env(t, v, 0.003, 0.24, p);
    g.connect(this.echo);
    const lp = this.filt('lowpass', 500, 4, g);
    lp.frequency.setValueAtTime(bright * 2.4, t);
    lp.frequency.exponentialRampToValueAtTime(420, t + 0.2);
    this.osc('sawtooth', f, t, t + 0.28, lp, -5);
    this.osc('square', f, t, t + 0.28, lp, 6);
  }
  private lead(t: number, f: number, dur: number, v: number): void {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.018);
    g.gain.setTargetAtTime(v * 0.68, t + 0.05, 0.14);
    g.gain.setTargetAtTime(0, t + dur, 0.07);
    g.connect(this.duck);
    const wet = this.ctx.createGain();
    wet.gain.value = 0.42;
    g.connect(wet);
    wet.connect(this.echo);
    wet.connect(this.reverb);
    const end = t + dur + 0.4;
    if (this.song.leadTone === 'bell') {
      // Two-operator FM: the glassy digital keys of the period.
      const car = this.osc('sine', f, t, end, g);
      const depth = this.ctx.createGain();
      depth.gain.setValueAtTime(f * 3.4, t);
      depth.gain.exponentialRampToValueAtTime(f * 0.3, t + 0.5);
      depth.connect(car.frequency);
      this.osc('sine', f * 3.5, t, end, depth);
      this.osc('triangle', f, t, end, g, 6);
      return;
    }
    const lp = this.filt('lowpass', 3200 * this.song.bright, 2.2, g);
    const type = this.song.leadTone === 'square' ? 'square' : 'sawtooth';
    const list = [this.osc(type, f, t, end, lp, -8), this.osc('sawtooth', f, t, end, lp, 8)];
    const lfo = this.ctx.createGain();
    lfo.gain.setValueAtTime(0, t);
    lfo.gain.linearRampToValueAtTime(13, t + Math.min(0.5, dur));
    this.osc('sine', 5.4, t, end, lfo);
    for (const o of list) {
      o.frequency.setValueAtTime(f * 0.965, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.045);
      lfo.connect(o.detune);
    }
  }

  // ---------------------------------------------------------- sound effects

  private lastBounce = 0;
  /** A ball hits a wall: a pluck on a note of the current chord, so chaos stays in key. */
  bounce(kind: BallKind, pan: number, height: number): void {
    const t = this.ctx.currentTime;
    if (t - this.lastBounce < 0.028) return;
    this.lastBounce = t;
    const notes = this.chordNow;
    const oct = kind === 'heavy' ? -24 : kind === 'surge' ? 24 : 12;
    const n = notes[Math.min(notes.length - 1, Math.floor(height * notes.length))]! + oct;
    const p = this.panned(pan * 0.8, this.sfx);
    const heavy = kind === 'heavy';
    const g = this.env(t, heavy ? 0.5 : 0.36, 0.002, heavy ? 0.28 : 0.15, p);
    // A tick at the front, above the music, so that the ear can place it.
    if (!heavy) this.hiss(t, 0.02, this.filt('bandpass', 4200, 1.4, this.env(t, 0.34, 0.001, 0.016, p)));
    if (!heavy) {
      const wet = this.ctx.createGain();
      wet.gain.value = 0.35;
      g.connect(wet).connect(this.reverb);
    }
    const o = this.osc(heavy ? 'sine' : kind === 'flicker' ? 'sine' : 'triangle', hz(n) * (heavy ? 1.8 : 1), t, t + 0.4, g);
    if (heavy) o.frequency.exponentialRampToValueAtTime(hz(n), t + 0.07);
    if (kind === 'hunter' || kind === 'surge') this.osc('square', hz(n), t, t + 0.09, this.filt('lowpass', 1900, 2, this.env(t, 0.06, 0.001, 0.08, p)));
  }
  clack(pan: number): void {
    const t = this.ctx.currentTime;
    this.osc('triangle', 1900, t, t + 0.06, this.env(t, 0.3, 0.001, 0.05, this.panned(pan, this.sfx)));
    this.hiss(t, 0.02, this.filt('bandpass', 3600, 2, this.env(t, 0.4, 0.001, 0.02, this.panned(pan, this.sfx))));
  }

  private laser: { g: GainNode; f: BiquadFilterNode; o: OscillatorNode[] } | null = null;
  /** The growing wall: a rising beam that climbs until it locks or breaks. */
  cutStart(pan: number, seconds: number): void {
    this.cutStop(0.02);
    const t = this.ctx.currentTime;
    const root = hz(this.chordNow[0]! - 12);
    this.hiss(t, 0.09, this.filt('bandpass', 2600, 1.4, this.env(t, 0.32, 0.001, 0.08, this.panned(pan, this.sfx))));
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.13, t + 0.04);
    g.connect(this.panned(pan * 0.6, this.sfx));
    const f = this.filt('lowpass', 700, 7, g);
    f.frequency.setValueAtTime(420, t);
    f.frequency.exponentialRampToValueAtTime(4200, t + seconds);
    const o = [this.osc('sawtooth', root, t, t + 8, f, -9), this.osc('sawtooth', root, t, t + 8, f, 9), this.osc('square', root * 2, t, t + 8, f)];
    for (const x of o) x.frequency.exponentialRampToValueAtTime(x.frequency.value * 2, t + seconds);
    this.laser = { g, f, o };
  }
  cutStop(release = 0.06): void {
    const l = this.laser;
    if (!l) return;
    this.laser = null;
    const t = this.ctx.currentTime;
    l.g.gain.cancelScheduledValues(t);
    l.g.gain.setTargetAtTime(0, t, release / 3);
    l.o.forEach((o) => o.stop(t + release * 3 + 0.05));
  }
  /** One half locks into place. */
  lock(pan: number): void {
    const t = this.ctx.currentTime;
    const p = this.panned(pan, this.sfx);
    const g = this.env(t, 0.42, 0.001, 0.16, p);
    const o = this.osc('sine', 190, t, t + 0.2, g);
    o.frequency.exponentialRampToValueAtTime(72, t + 0.08);
    this.hiss(t, 0.06, this.filt('bandpass', 1900, 3, this.env(t, 0.3, 0.001, 0.05, p)));
    const n = this.chordNow;
    const r = this.env(t, 0.12, 0.002, 0.3, p);
    r.connect(this.reverb);
    this.osc('square', hz(n[0]! + 12), t, t + 0.32, this.filt('lowpass', 2600, 3, r));
  }
  /** Ground captured: the bigger the area, the bigger the chord. */
  capture(gain: number, mult: number): void {
    const t = this.ctx.currentTime;
    const k = Math.min(1, 0.35 + gain * 2.2);
    const notes = this.chordNow;
    const g = this.env(t, 0.15 * k, 0.012, 0.75 + k * 0.6, this.sfx);
    g.connect(this.reverb);
    const lp = this.filt('lowpass', 900, 2, g);
    lp.frequency.setValueAtTime(700, t);
    lp.frequency.exponentialRampToValueAtTime(2600 + 4000 * k, t + 0.13);
    lp.frequency.exponentialRampToValueAtTime(500, t + 0.9);
    for (const n of notes) for (const d of [-8, 8]) this.osc('sawtooth', hz(n), t, t + 1.5, lp, d);
    const sub = this.env(t, 0.5 * k, 0.004, 0.5, this.sfx);
    const o = this.osc('sine', 118, t, t + 0.6, sub);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.34);
    // The city rises: a run up the chord, longer with a higher multiplier.
    const count = 4 + Math.round(k * 5) + mult;
    for (let i = 0; i < count; i++) {
      const at = t + 0.05 + i * 0.042;
      const e = this.env(at, 0.075, 0.002, 0.17, this.panned(Math.sin(i * 2.1) * 0.6, this.sfx));
      e.connect(this.reverb);
      this.osc('triangle', hz(notes[i % 3]! + 12 + 12 * Math.floor(i / 3)), at, at + 0.2, e);
    }
  }
  isolate(): void {
    const t = this.ctx.currentTime;
    const n = this.chordNow;
    [0, 2, 1].forEach((k, i) => {
      const at = t + i * 0.07;
      const g = this.env(at, 0.2, 0.002, 0.34, this.sfx);
      g.connect(this.echo);
      this.osc('sine', hz(n[k]! + 24), at, at + 0.34, g);
    });
  }
  near(): void {
    const t = this.ctx.currentTime;
    const f = this.filt('bandpass', 900, 5, this.env(t, 2.5, 0.05, 0.24, this.sfx));
    f.frequency.setValueAtTime(700, t);
    f.frequency.exponentialRampToValueAtTime(6500, t + 0.24);
    this.hiss(t, 0.3, f);
  }
  /** A wall breaks: glass, a falling siren, and the music goes under water for a moment. */
  broken(pan: number, shielded: boolean): void {
    this.cutStop(0.01);
    const t = this.ctx.currentTime;
    const p = this.panned(pan * 0.5, this.sfx);
    const v = shielded ? 0.6 : 1;
    const n = this.env(t, 0.46 * v, 0.001, 0.5, p);
    n.connect(this.reverb);
    const f = this.filt('lowpass', 7000, 1, n);
    f.frequency.setValueAtTime(9000, t);
    f.frequency.exponentialRampToValueAtTime(300, t + 0.45);
    this.hiss(t, 0.55, f);
    for (let i = 0; i < 7; i++) {
      const at = t + Math.random() * 0.2;
      this.osc('triangle', 1700 + Math.random() * 3600, at, at + 0.2, this.env(at, 0.09 * v, 0.001, 0.13, this.panned(Math.random() * 2 - 1, this.sfx)));
    }
    const sub = this.osc('sine', shielded ? 160 : 120, t, t + 0.7, this.env(t, 0.6 * v, 0.002, 0.6, this.sfx));
    sub.frequency.exponentialRampToValueAtTime(30, t + 0.5);
    if (shielded) {
      for (const k of [0, 7, 12]) this.osc('sine', hz(this.chordNow[0]! + 12 + k), t, t + 0.8, this.env(t, 0.1, 0.004, 0.7, this.reverb));
      return;
    }
    const s = this.osc('sawtooth', 620, t, t + 0.6, this.filt('lowpass', 2100, 3, this.env(t, 0.17, 0.003, 0.5, p)));
    s.frequency.exponentialRampToValueAtTime(70, t + 0.5);
    this.muffle(340, 0.03, 0.85);
  }
  pickup(kind: PickupKind): void {
    const t = this.ctx.currentTime;
    const root = this.chordNow[0]! + 12;
    const run: Record<PickupKind, number[]> = { freeze: [19, 12, 7, 0], overclock: [0, 7, 12, 19, 24], shield: [0, 5, 12], life: [0, 4, 7, 12, 16], data: [12, 24, 12, 24] };
    run[kind].forEach((s, i) => {
      const at = t + i * 0.055;
      const g = this.env(at, 0.14, 0.002, 0.3, this.sfx);
      g.connect(this.echo);
      g.connect(this.reverb);
      this.osc(kind === 'freeze' || kind === 'shield' ? 'sine' : 'square', hz(root + s), at, at + 0.34, this.filt('lowpass', 3600, 1, g));
    });
    if (kind === 'freeze') this.muffle(900, 0.1, 4.2);
  }
  pickupSpawn(): void {
    const t = this.ctx.currentTime;
    const n = this.chordNow;
    [n[1]! + 24, n[2]! + 24].forEach((m, i) => this.osc('sine', hz(m), t + i * 0.08, t + 0.4, this.env(t + i * 0.08, 0.06, 0.004, 0.25, this.reverb)));
  }
  won(): void {
    const t = this.ctx.currentTime;
    const n = this.chordNow;
    for (let i = 0; i < 14; i++) {
      const at = t + 0.12 + i * 0.062;
      const g = this.env(at, 0.46, 0.002, 0.5, this.panned(Math.sin(i) * 0.7, this.sfx));
      g.connect(this.reverb);
      g.connect(this.echo);
      this.osc('sawtooth', hz(n[i % 3]! + 12 * Math.floor(i / 3)), at, at + 0.42, this.filt('lowpass', 3800, 2, g));
    }
    this.crash(t + 0.02);
    this.dip(0.45, 1.5);
  }

  /** Lower the music for a moment, so that something important can be heard over it. */
  private dip(to: number, seconds: number): void {
    const t = this.ctx.currentTime;
    const g = this.room.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(to, t, 0.03);
    g.setTargetAtTime(1, t + seconds, 0.35);
  }

  /** A firewall switching: a rising buzz when it lights, a falling one when it dies. */
  gate(lit: boolean): void {
    const t = this.ctx.currentTime;
    const o = this.osc('sawtooth', lit ? 90 : 180, t, t + 0.3, this.filt('lowpass', 1500, 5, this.env(t, 0.13, 0.01, 0.24, this.sfx)));
    o.frequency.exponentialRampToValueAtTime(lit ? 210 : 70, t + 0.2);
  }
  lost(): void {
    this.cutStop(0.01);
    const t = this.ctx.currentTime;
    // Tape stop.
    for (const n of this.chordNow) {
      const o = this.osc('sawtooth', hz(n), t, t + 1.8, this.filt('lowpass', 1500, 1, this.env(t, 0.13, 0.01, 1.6, this.sfx)));
      o.frequency.exponentialRampToValueAtTime(hz(n - 26), t + 1.5);
    }
    this.muffle(260, 0.25, 2.2);
  }
  deny(): void {
    const t = this.ctx.currentTime;
    for (const k of [0, 0.075]) this.osc('square', 128, t + k, t + k + 0.05, this.filt('lowpass', 900, 1, this.env(t + k, 0.24, 0.002, 0.05, this.sfx)));
  }
  warn(): void {
    const t = this.ctx.currentTime;
    this.osc('square', 880, t, t + 0.09, this.filt('lowpass', 2400, 1, this.env(t, 0.07, 0.002, 0.08, this.sfx)));
  }
  tally(i: number): void {
    const t = this.ctx.currentTime;
    this.osc('triangle', hz(this.chordNow[0]! + 12 + (i % 8) * 2), t, t + 0.07, this.env(t, 0.1, 0.001, 0.05, this.sfx));
  }
  medal(i: number): void {
    const t = this.ctx.currentTime;
    const g = this.env(t, 0.2, 0.002, 0.7, this.sfx);
    g.connect(this.reverb);
    for (const k of [0, 7, 12]) this.osc('triangle', hz(this.chordNow[0]! + 12 + k + i * 5), t, t + 0.8, g);
    this.lock(0);
  }
  ui(kind: 'move' | 'ok' | 'back'): void {
    const t = this.ctx.currentTime;
    const f = kind === 'move' ? 1250 : kind === 'ok' ? 660 : 440;
    const o = this.osc('square', f, t, t + 0.12, this.filt('lowpass', 3000, 1, this.env(t, kind === 'move' ? 0.06 : 0.17, 0.001, kind === 'move' ? 0.03 : 0.1, this.sfx)));
    if (kind !== 'move') o.frequency.setValueAtTime(kind === 'ok' ? f * 1.5 : f * 0.67, t + 0.045);
  }

  /** Close the music's low-pass filter, then open it again. */
  muffle(freq: number, attack: number, hold: number): void {
    const t = this.ctx.currentTime;
    const f = this.tone.frequency;
    f.cancelScheduledValues(t);
    f.setValueAtTime(Math.max(freq, f.value), t);
    f.exponentialRampToValueAtTime(freq, t + attack);
    f.setValueAtTime(freq, t + attack + hold * 0.5);
    f.exponentialRampToValueAtTime(19000, t + attack + hold);
  }
  setMuffled(on: boolean): void {
    const t = this.ctx.currentTime;
    const f = this.tone.frequency;
    f.cancelScheduledValues(t);
    f.setValueAtTime(Math.max(60, f.value), t);
    f.exponentialRampToValueAtTime(on ? 520 : 19000, t + 0.25);
  }
}

/** Owns the live context. Browsers only allow sound after a click or key press. */
export class Audio {
  engine: Engine | null = null;
  private ctx: AudioContext | null = null;
  private vol = { music: 0.7, sfx: 0.8 };
  private pending: ThemeId = 'sunset';

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume();
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.engine = new Engine(this.ctx);
    this.setVolumes(this.vol.music, this.vol.sfx);
    this.engine.setSong(this.pending);
    window.setInterval(() => this.engine?.pump(), 30);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.ctx?.suspend();
      else void this.ctx?.resume();
    });
  }
  setVolumes(music: number, sfx: number): void {
    this.vol = { music, sfx };
    if (!this.engine) return;
    const t = this.engine.ctx.currentTime;
    this.engine.music.gain.setTargetAtTime(music ** 1.6, t, 0.03);
    this.engine.sfx.gain.setTargetAtTime(sfx ** 1.6, t, 0.03);
  }
  song(id: ThemeId): void {
    this.pending = id;
    this.engine?.setSong(id);
  }
  set intensity(v: number) {
    if (this.engine) this.engine.intensity = v;
  }
  get beat(): number {
    return this.engine && this.ctx?.state === 'running' ? this.engine.beat() : 0;
  }
}
