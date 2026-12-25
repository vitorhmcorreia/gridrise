import { Audio } from '../audio/engine';
import { Input } from '../input/input';
import type { AimState, View } from '../render/view';
import { Bot, PERFECT } from '../sim/bot';
import { dailyLevel, endlessLevel, levelById, LEVELS, SECTORS, sectorOf, today, type LevelDef, type ThemeId } from '../sim/levels';
import { Sim, STEP } from '../sim/sim';
import type { Axis, SimEvent } from '../sim/types';
import { PICKUP_INFO } from '../ui/text';
import { fmt } from '../ui/dom';
import { Ui } from '../ui/ui';
import { fresh, MEDAL, type Save, type Settings } from './save';

type Phase = 'attract' | 'intro' | 'play' | 'paused' | 'ending' | 'result';
interface Run {
  kind: 'level' | 'flat' | 'volume' | 'daily';
  n: number;
  /** For a daily run, the day. */
  seed: number;
  /** Score brought in from earlier endless levels. */
  score: number;
}
type RunKind = Exclude<Run['kind'], 'level'>;
const THEME_ORDER: ThemeId[] = ['sunset', 'harbor', 'mainframe', 'horizon'];

/** Ties simulation, view, sound and interface together. It holds the only game state machine. */
export class Game {
  static readonly Bot = Bot;
  phase: Phase = 'attract';
  sim!: Sim;
  level!: LevelDef;
  private run: Run = { kind: 'level', n: 1, seed: 1, score: 0 };
  readonly audio = new Audio();
  readonly ui: Ui;
  readonly input: Input;
  private acc = 0;
  private slow = { scale: 1, hold: 0 };
  private phaseTime = 0;
  private normal: Axis = 0;
  private pointer: [number, number] | null = null;
  private cell: [number, number, number] | null = null;
  private keyAim = false;
  private bot: Bot | null = null;
  private botClock = 0;
  private lowTick = 99;
  private wait = false;
  private wasPct = 0;

  constructor(readonly view: View, readonly save: Save, root: HTMLElement) {
    this.ui = new Ui(root, save, {
      play: (id) => this.start({ kind: 'level', n: 1, seed: 1, score: 0 }, levelById(id)!),
      endless: (kind) => this.startRun(kind),
      resume: () => this.resume(),
      restart: () => this.restart(),
      quit: () => this.toTitle(),
      next: () => this.next(),
      begin: () => this.begin(),
      rotate: () => this.rotate(),
      yaw: (d) => this.yaw(d),
      pause: () => this.pause(),
      settings: (s) => this.settings(s),
      sound: (k) => {
        this.audio.unlock();
        this.audio.engine?.ui(k);
      },
      resetSave: () => {
        const s = save.data.settings;
        save.data = { ...fresh(), settings: s };
        save.write();
      },
    });
    this.input = new Input(view.gl.domElement, {
      aim: (x, y) => {
        this.pointer = [x, y];
        this.keyAim = false;
        view.setPointer(x, y);
      },
      leave: () => {
        this.pointer = null;
        if (!this.keyAim) this.cell = null;
      },
      fire: () => this.fire(),
      rotate: () => this.rotate(),
      yaw: (d) => this.yaw(d),
      nudge: (dx, dy) => this.nudge(dx, dy),
      pause: () => {
        if (this.ui.escape()) return;
        if (this.phase === 'play') this.pause();
        else if (this.phase === 'intro') this.toTitle();
      },
      restart: () => this.restart(),
      mute: () => this.settings({ music: save.data.settings.music || save.data.settings.sfx ? 0 : 0.7, sfx: save.data.settings.music || save.data.settings.sfx ? 0 : 0.8 }),
    });
    this.ui.touch = this.input.touch;
    const wake = () => this.audio.unlock();
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.phase === 'play') this.pause();
    });
    window.addEventListener('blur', () => {
      if (this.phase === 'play') this.pause();
    });
    this.settings({});
  }

  // ------------------------------------------------------------ navigation

  toTitle(): void {
    this.audio.engine?.setMuffled(false);
    this.attract();
    this.ui.title();
  }

  private attract(): void {
    const theme = THEME_ORDER[Math.floor(Math.random() * 4)]!;
    const cleared = LEVELS.filter((l) => this.save.data.levels[l.id]);
    const first = this.phase === 'attract' && !this.sim;
    const id = first || !cleared.length ? 'sunset' : theme;
    this.sim = new Sim({ ...levelById('1-3')!, balls: ['ion', 'ion', 'surge', 'flicker'], lives: 99, time: 999, pickups: [], seed: (Math.random() * 1e9) | 0 });
    this.bot = new Bot((Math.random() * 1e9) | 0, { ...PERFECT, tries: 5, greed: 0.09 });
    this.phase = 'attract';
    this.phaseTime = 0;
    this.input.enabled = false;
    this.view.load(this.sim, id);
    this.view.setShot('menu', first);
    this.audio.song(id);
    this.audio.intensity = 0;
  }

  startRun(kind: RunKind): void {
    this.begun(kind, 1, kind === 'daily' ? today() : (Math.random() * 2 ** 31) | 0, 0);
  }
  private begun(kind: RunKind, n: number, seed: number, score: number): void {
    this.start({ kind, n, seed, score }, kind === 'daily' ? dailyLevel(n, seed) : endlessLevel(n, kind === 'volume', seed));
  }

  start(run: Run, level: LevelDef): void {
    this.run = run;
    this.level = level;
    this.bot = null;
    const theme = run.kind === 'level' ? sectorOf(level.id).theme : THEME_ORDER[(Math.floor((run.n - 1) / 3) + (run.kind === 'daily' ? run.seed : 0)) % 4]!;
    this.sim = new Sim(level);
    this.view.load(this.sim, theme);
    this.view.setShot('play');
    this.audio.engine?.setMuffled(false);
    this.audio.song(theme);
    this.audio.intensity = 0;
    this.phase = 'intro';
    this.phaseTime = 0;
    this.acc = 0;
    this.slow = { scale: 1, hold: 0 };
    this.cell = null;
    this.normal = 0;
    this.lowTick = 99;
    this.wasPct = 0;
    this.input.enabled = false;
    const key = level.hint;
    const hint = key && !this.save.data.hints.includes(key) ? key : null;
    this.wait = !!hint;
    this.ui.touch = this.input.touch;
    this.ui.startHud(level, this.sim, run.score);
    this.ui.intro(level, { hint, endless: run.kind === 'level' ? false : run.kind, wait: this.wait });
  }

  private begin(): void {
    if (this.phase !== 'intro' || this.phaseTime < 0.25) return;
    if (this.level.hint && this.wait) {
      this.save.data.hints.push(this.level.hint);
      this.save.write();
    }
    this.ui.hide();
    this.phase = 'play';
    this.phaseTime = 0;
    this.input.enabled = true;
    this.audio.intensity = 1;
  }

  pause(): void {
    if (this.phase !== 'play') return;
    this.phase = 'paused';
    this.input.enabled = false;
    this.audio.engine?.cutStop();
    this.audio.engine?.setMuffled(true);
    this.ui.pause();
  }
  private resume(): void {
    if (this.phase !== 'paused') return;
    this.phase = 'play';
    this.input.enabled = true;
    this.audio.engine?.setMuffled(false);
    this.ui.hide();
  }
  private restart(): void {
    if (this.phase === 'attract') return;
    if (this.run.kind === 'level') this.start(this.run, this.level);
    else this.startRun(this.run.kind);
  }
  private next(): void {
    if (this.run.kind !== 'level') {
      this.begun(this.run.kind, this.run.n + 1, this.run.seed, this.run.score);
      return;
    }
    const i = LEVELS.findIndex((l) => l.id === this.level.id);
    const n = LEVELS[i + 1];
    if (n) this.start(this.run, n);
    else this.toTitle();
  }

  settings(s: Partial<Settings>): void {
    Object.assign(this.save.data.settings, s);
    this.save.write();
    const d = this.save.data.settings;
    this.audio.setVolumes(d.music, d.sfx);
    this.view.applySettings({ quality: d.quality, shake: d.shake, flash: d.flash, scan: d.scan });
  }

  // --------------------------------------------------------------- playing

  private rotate(): void {
    if (this.phase !== 'play') return;
    const n = this.sim.flat ? 2 : 3;
    this.normal = ((this.normal + 1) % n) as Axis;
    this.audio.engine?.ui('move');
  }
  private yaw(d: number): void {
    if (this.phase === 'play' && !this.sim.flat) this.view.yawTo += d;
  }
  private nudge(dx: number, dy: number): void {
    const { sim } = this;
    if (this.view.turned) [dx, dy] = [dy, -dx];
    const c = this.cell ?? [sim.w >> 1, sim.h >> 1, sim.d >> 1];
    this.keyAim = true;
    const max = [sim.w - 1, sim.h - 1, sim.d - 1];
    const q: [number, number, number] = [...c];
    if (sim.flat) {
      q[0] += dx;
      q[1] += dy;
    } else {
      // Left and right slide the cut. Up and down move to the next room when there is one.
      const rooms = sim.rooms();
      const n = this.normal;
      const now = rooms.findIndex((r) => c.every((v, i) => v >= r.lo[i]! && v < r.hi[i]!));
      const room = rooms[dy && rooms.length > 1 ? (now + dy + rooms.length) % rooms.length : Math.max(0, now)]!;
      const mid = room.lo.map((v, i) => (v + room.hi[i]!) >> 1) as [number, number, number];
      const from = now >= 0 && (!dy || rooms.length < 2) ? c[n] + (dx || dy) : mid[n];
      mid[n] = Math.max(room.lo[n], Math.min(room.hi[n] - 1, from));
      this.cell = sim.nearestStart(n, mid);
      return;
    }
    this.cell = q.map((v, i) => Math.max(0, Math.min(max[i]!, v))) as [number, number, number];
  }

  private aim(): AimState | null {
    if (this.phase !== 'play') return null;
    if (!this.keyAim) this.cell = this.pointer ? this.view.pick(this.pointer[0], this.pointer[1], this.normal) : null;
    if (!this.cell) return null;
    const no = this.sim.canCut(...this.cell);
    return { normal: this.normal, cell: this.cell, ok: no === null || no === 'busy' };
  }

  private fire(): void {
    if (this.phase !== 'play') return;
    const a = this.aim();
    if (!a) return;
    const no = this.sim.startCut(a.normal, ...a.cell);
    if (no === 'busy') return;
    if (no) this.audio.engine?.deny();
  }

  private slowmo(scale: number, hold: number): void {
    if (scale < this.slow.scale || this.slow.hold <= 0) this.slow = { scale, hold };
  }

  private handle(e: SimEvent): void {
    const { view, ui, sim } = this;
    view.onEvent(e);
    if (this.phase === 'attract') return;
    const sfx = this.audio.engine;
    const popAt = (p: readonly number[], text: string, cls = '') => ui.pop(...view.project(p), text, cls);
    switch (e.t) {
      case 'bounce':
        sfx?.bounce(e.kind, view.pan(e.p), e.p[1] / sim.h);
        break;
      case 'clack':
        sfx?.clack(view.pan(e.p));
        break;
      case 'cutStart': {
        const far = Math.max(...sim.cut!.halves.map((x) => x.maxDist));
        sfx?.cutStart(view.pan(e.p), far / (this.level.build * (sim.overclock > 0 ? 2 : 1)));
        break;
      }
      case 'halfDone':
        if (!sim.cut) sfx?.cutStop();
        sfx?.lock(view.pan(sim.xyz(e.cells[e.cells.length - 1]!)));
        break;
      case 'halfBroken':
        sfx?.broken(view.pan(e.p), e.shielded);
        this.slowmo(e.shielded ? 0.45 : 0.16, e.shielded ? 0.2 : 0.38);
        popAt(e.p, e.shielded ? 'Shield held' : 'Broken', e.shielded ? 'good' : 'bad');
        if (navigator.vibrate && this.input.touch) navigator.vibrate(e.shielded ? 25 : 70);
        break;
      case 'capture': {
        sfx?.cutStop();
        sfx?.capture(e.gain, e.mult);
        const c = [0, 0, 0];
        for (const i of e.cells) sim.xyz(i).forEach((v, k) => (c[k]! += (v + 0.5) / e.cells.length));
        popAt(c, `+${fmt(e.points)}`, e.gain > 0.2 ? 'huge' : e.gain > 0.08 ? 'mid' : '');
        if (e.gain > 0.25) {
          this.slowmo(0.35, 0.16);
          if (sim.status === 'play') ui.banner(`${Math.round(e.gain * 100)}% in one cut`);
        }
        break;
      }
      case 'isolate':
        sfx?.isolate();
        ui.banner(`Isolated +${fmt(e.points)}`, 'cool');
        break;
      case 'near':
        sfx?.near();
        popAt(e.p, `Close call +${fmt(e.points)}`, 'gold');
        break;
      case 'pickupSpawn':
        sfx?.pickupSpawn();
        break;
      case 'pickupTake':
        sfx?.pickup(e.pickup.kind);
        popAt(e.pickup.p, PICKUP_INFO[e.pickup.kind][0], 'good');
        break;
      case 'split':
        popAt(e.p, 'Split', 'bad');
        break;
      case 'won':
        this.end(true);
        break;
      case 'lost':
        this.end(false, e.reason);
        break;
      default:
    }
    this.setIntensity();
  }

  /** The arrangement follows the level: more city means more music, and danger brings the lead in. */
  private setIntensity(): void {
    const { sim } = this;
    if (this.phase !== 'play') return;
    const p = sim.pct / sim.cfg.target;
    this.audio.intensity = p > 0.62 || sim.lives === 1 || sim.timeLeft < 15 ? 3 : p > 0.14 || this.phaseTime > 14 ? 2 : 1;
  }

  private ending: { won: boolean; reason?: 'lives' | 'time' } = { won: false };
  private end(won: boolean, reason?: 'lives' | 'time'): void {
    this.phase = 'ending';
    this.phaseTime = 0;
    this.ending = reason ? { won, reason } : { won };
    this.input.enabled = false;
    this.slow = { scale: won ? 0.3 : 0.1, hold: won ? 0.5 : 0.8 };
    const sfx = this.audio.engine;
    sfx?.cutStop();
    if (won) {
      sfx?.won();
      this.ui.banner(this.sim.pct >= 0.9 ? 'Total blackout' : this.sim.pct >= 0.85 ? 'Overload' : 'Sector online', 'win');
      this.audio.intensity = 3;
    } else {
      sfx?.lost();
      this.view.setShot('over');
      this.audio.intensity = 0;
    }
  }

  private finish(): void {
    const { sim, run, level } = this;
    const { won, reason } = this.ending;
    this.phase = 'result';
    const bonus = won ? sim.bonus() : undefined;
    const earned = sim.score + (bonus?.total ?? 0);
    const score = run.score + earned;
    const pct = sim.pct;
    const medals = won ? MEDAL.clear | (sim.hits === 0 ? MEDAL.flawless : 0) | (pct >= 0.85 ? MEDAL.overload : 0) : 0;
    let best = false;
    let gained = 0;
    let opened: string | null = null;
    if (run.kind === 'level') {
      const next = SECTORS[SECTORS.indexOf(sectorOf(level.id)) + 1];
      const first = won && !this.save.data.levels[level.id];
      if (won) ({ best, gained } = this.save.record(level.id, { score, pct, medals }));
      if (first && next && next.levels[0]!.id === LEVELS[LEVELS.indexOf(level) + 1]?.id) opened = next.name;
    } else if (run.kind === 'daily') {
      const old = this.save.data.daily;
      const was = old.day === run.seed ? old : { score: 0, level: 0 };
      best = score > was.score;
      this.save.data.daily = { day: run.seed, score: Math.max(score, was.score), level: Math.max(was.level, run.n) };
      this.save.write();
      run.score = score;
    } else {
      const b = this.save.data.best;
      const key = run.kind;
      best = score > b[key];
      b[key] = Math.max(b[key], score);
      b[`${key}Level`] = Math.max(b[`${key}Level`], run.n);
      this.save.write();
      run.score = score;
    }
    if (won) this.view.setShot('finish');
    this.ui.result(
      {
        won,
        level,
        ...(reason ? { reason } : {}),
        ...(bonus ? { bonus } : {}),
        score,
        base: sim.score,
        pct,
        medals,
        gained,
        best: best && (!won || run.kind === 'level'),
        endless: run.kind === 'level' ? false : run.kind,
        opened,
        n: run.n,
        day: run.kind === 'daily' ? run.seed : 0,
        hasNext: run.kind !== 'level' || level.id !== LEVELS[LEVELS.length - 1]!.id,
      },
      (i) => this.audio.engine?.tally(i),
      (i) => this.audio.engine?.medal(i),
    );
  }

  // ------------------------------------------------------------------ loop

  frame(real: number): void {
    const dt = Math.min(real, 0.05);
    this.phaseTime += dt;
    if (this.slow.hold > 0) this.slow.hold -= dt;
    else this.slow.scale += (1 - this.slow.scale) * (1 - Math.exp(-dt * 6));
    const running = this.phase === 'play' || this.phase === 'attract' || this.phase === 'ending';
    const scaled = this.phase === 'paused' ? 0 : dt * this.slow.scale;

    if (this.phase === 'intro' && !this.wait && this.phaseTime > 1.9) this.begin();
    if (this.phase === 'ending' && this.phaseTime > (this.ending.won ? 1.15 : 1.5)) this.finish();

    if (running) {
      this.acc += scaled;
      while (this.acc >= STEP) {
        this.acc -= STEP;
        this.view.beforeStep();
        this.sim.step();
      }
      if (this.phase === 'attract') this.demo(dt);
      for (const e of this.sim.drain()) this.handle(e);
      if (this.phase === 'play') {
        const s = Math.ceil(this.sim.timeLeft);
        if (s <= 10 && s < this.lowTick) {
          this.audio.engine?.warn();
          this.lowTick = s;
        }
        if (s === 14 && this.lowTick === 99) this.setIntensity();
      }
    }
    if (this.phase === 'play' || this.phase === 'intro' || this.phase === 'ending' || this.phase === 'paused') this.ui.updateHud(this.sim, this.run.score + this.sim.score, this.view.turned ? 1 - this.normal : this.normal, dt);
    const aim = this.aim();
    this.view.render(scaled, this.acc / STEP, aim, this.beat(), dt);
  }

  private beat(): number {
    if (this.audio.engine) return this.audio.beat;
    const s = (performance.now() / 1000) % (60 / 104);
    return Math.exp(-s * 7) * 0.6;
  }

  private demo(dt: number): void {
    this.botClock += dt;
    if (this.sim.status !== 'play') {
      if (this.wasPct === 0) this.wasPct = this.phaseTime;
      if (this.phaseTime - this.wasPct > 5) {
        this.wasPct = 0;
        this.attract();
      }
      return;
    }
    if (this.botClock < 0.3) return;
    this.botClock = 0;
    const a = this.phaseTime > 1.6 ? this.bot?.think(this.sim, 0.3) : null;
    if (a) this.sim.startCut(a.normal, a.x, a.y, a.z);
  }
}
