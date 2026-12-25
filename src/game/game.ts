import { Audio } from '../audio/engine';
import { Input } from '../input/input';
import type { AimState, View } from '../render/view';
import { Bot, PERFECT } from '../sim/bot';
import { dailyLevel, endlessLevel, levelById, LEVELS, SECTORS, sectorOf, today, type LevelDef, type ThemeId } from '../sim/levels';
import { Sim, STEP } from '../sim/sim';
import type { Axis } from '../sim/types';
import { Ui } from '../ui/ui';
import { Coach } from './coach';
import { cue } from './cues';
import { fresh, MEDAL, type RunKind, type Save, type SavedRun, type Settings } from './save';

type Phase = 'attract' | 'intro' | 'play' | 'paused' | 'ending' | 'result';
interface Run extends SavedRun {
  kind: 'level' | RunKind;
}
const THEME_ORDER: ThemeId[] = ['sunset', 'harbor', 'mainframe', 'horizon'];
/** A click made while a wall is still growing counts if the wall finishes within this many seconds. */
const BUFFER = 0.14;

/** Ties simulation, view, sound and interface together. It holds the only game state machine. */
export class Game {
  static readonly Bot = Bot;
  phase: Phase = 'attract';
  sim!: Sim;
  level!: LevelDef;
  private run: Run = { kind: 'level', n: 1, seed: 1, score: 0 };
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
  /** Seconds the level card stays up. */
  private card = 0;
  private wasPct = 0;
  private coach: Coach | null = null;
  private queued: { aim: AimState; left: number } | null = null;
  private armed = 0;

  constructor(readonly view: View, readonly save: Save, root: HTMLElement, readonly audio = new Audio()) {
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
      glide: (dx, dy) => {
        const { innerWidth: w, innerHeight: h } = window;
        const [x, y] = this.pointer ?? [w / 2, h / 2];
        const k = Math.max(w, h) * 0.75;
        this.pointer = [Math.max(0, Math.min(w, x + dx * k)), Math.max(0, Math.min(h, y + dy * k))];
        this.keyAim = false;
      },
      pause: () => {
        if (this.ui.escape()) return;
        if (this.phase === 'play') this.pause();
        else if (this.phase === 'intro') this.toTitle();
      },
      restart: () => this.askRestart(),
      mute: () => {
        this.settings({ muted: !save.data.settings.muted });
        if (this.phase !== 'attract') this.ui.banner(save.data.settings.muted ? 'Sound off' : 'Sound on');
      },
    });
    this.ui.touch = this.input.touch;
    const wake = () => this.audio.unlock();
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    const leave = () => {
      this.away = true;
      this.pause();
    };
    document.addEventListener('visibilitychange', () => document.hidden && leave());
    window.addEventListener('blur', leave);
    window.addEventListener('focus', () => (this.away = false));
    this.settings({});
  }

  /** The window lost focus: a level that is about to begin waits for its player. */
  private away = false;
  /** The graphics card is gone for the moment, so nothing may start. */
  frozen = false;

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
    this.sim = new Sim({ ...levelById('1-2')!, balls: ['ion', 'ion', 'surge', 'flicker'], lives: 99, time: 999, seed: (Math.random() * 1e9) | 0 });
    this.bot = new Bot((Math.random() * 1e9) | 0, { ...PERFECT, tries: 5, greed: 0.09 });
    this.phase = 'attract';
    this.phaseTime = 0;
    this.input.enabled = false;
    this.coach = null;
    // Play ahead, so that the title already has a city rising on it.
    for (let i = 0; i < 4000 && this.sim.pct < 0.3; i++) {
      if (i % 24 === 0 && !this.sim.cut) {
        const a = this.bot.choose(this.sim);
        if (a && a.value > 0.05 && this.sim.pct + a.value < 0.6) this.sim.startCut(a.normal, a.x, a.y, a.z);
      }
      this.sim.step();
    }
    const past = this.sim.drain().filter((e) => e.t === 'halfDone' || e.t === 'capture');
    this.view.load(this.sim, id);
    for (const e of past) this.view.replay(e);
    this.view.setShot('menu', first);
    this.audio.song(id);
    this.audio.intensity = 0;
  }

  /** Continue a run of this kind where it was left, or begin a new one. */
  startRun(kind: RunKind, anew = false): void {
    const old = this.save.data.runs[kind];
    if (old && !anew && (kind !== 'daily' || old.seed === today())) this.begun(kind, old);
    else {
      if (kind === 'daily') this.save.tryDaily(today());
      this.begun(kind, { n: 1, seed: kind === 'daily' ? today() : (Math.random() * 2 ** 31) | 0, score: 0 });
    }
  }
  private begun(kind: RunKind, r: SavedRun, quick = false): void {
    const { n, seed, score, mid } = r;
    const level = kind === 'daily' ? dailyLevel(n, seed) : endlessLevel(n, kind === 'volume', seed);
    let sim = mid && Sim.replay(level, mid.log, mid.ticks);
    // After an update of the game the same cuts may lead elsewhere. Then the level starts over.
    if (sim && (sim.captured !== mid!.captured || sim.status !== 'play')) sim = undefined;
    if (n > 1 || sim) this.save.data.runs[kind] = { n, seed, score, ...(sim && mid ? { mid } : {}) };
    else delete this.save.data.runs[kind];
    this.save.write();
    this.start({ kind, n, seed, score }, level, quick, sim);
  }

  /** Store a run in progress, down to this very moment. */
  private keep(): void {
    const { run, sim } = this;
    if (run.kind === 'level' || sim.status !== 'play' || (run.n === 1 && !sim.cuts)) return;
    this.save.data.runs[run.kind] = { n: run.n, seed: run.seed, score: run.score, mid: { ticks: sim.ticks, log: [...sim.log], captured: sim.captured } };
    this.save.write();
  }

  /** `quick` is for trying again: no card, and control almost at once. `sim` is a level already under way. */
  start(run: Run, level: LevelDef, quick = false, sim?: Sim): void {
    this.run = run;
    this.level = level;
    this.bot = null;
    const theme = run.kind === 'level' ? sectorOf(level.id).theme : THEME_ORDER[(Math.floor((run.n - 1) / 3) + (run.kind === 'daily' ? run.seed : 0)) % 4]!;
    this.sim = sim ?? new Sim(level);
    const past = sim?.drain().filter((e) => e.t === 'halfDone' || e.t === 'capture') ?? [];
    this.view.load(this.sim, theme, quick);
    for (const e of past) this.view.replay(e);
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
    this.wasPct = this.sim.pct;
    this.armed = 0;
    this.queued = null;
    this.input.enabled = false;
    const hint = [level.hint].find((k) => k && !this.save.data.hints.includes(k)) ?? null;
    this.wait = !!hint && !quick;
    this.card = quick ? 0.32 : 1.9;
    this.ui.touch = this.input.touch;
    this.coach = level.id === '1-1' && !this.save.data.hints.includes('coach') ? new Coach(this.input.touch) : null;
    this.ui.startHud(level, this.sim, run.score);
    if (quick) {
      this.ui.hide();
      this.ui.setHud(true);
    } else this.ui.intro(level, { hint, endless: run.kind === 'level' ? false : run.kind, wait: this.wait });
    this.fit();
  }

  /** Keep the arena clear of the HUD, whatever shape the window has. */
  fit(): void {
    const safe = this.ui.safe();
    if (safe) this.view.setSafe(safe);
  }

  private learn(key: string): boolean {
    if (this.save.data.hints.includes(key)) return false;
    this.save.data.hints.push(key);
    this.save.write();
    return true;
  }

  private begin(): void {
    if (this.phase !== 'intro' || this.phaseTime < 0.25) return;
    if (this.level.hint && this.wait) this.learn(this.level.hint);
    this.ui.hide();
    this.phase = 'play';
    this.phaseTime = 0;
    this.input.enabled = true;
    this.audio.intensity = 1;
    if (this.sim.ticks) this.slow = { scale: 0.04, hold: 0.45 };
    if (this.away) this.pause();
  }

  pause(): void {
    if (this.phase !== 'play') return;
    this.phase = 'paused';
    this.input.enabled = false;
    this.queued = null;
    this.audio.engine?.cutStop();
    this.audio.engine?.setMuffled(true);
    this.keep();
    this.ui.pause(this.run.kind !== 'level');
  }
  private resume(): void {
    if (this.phase !== 'paused' || this.frozen) return;
    this.phase = 'play';
    this.input.enabled = true;
    this.audio.engine?.setMuffled(false);
    this.ui.hide();
    this.ui.setHud(true);
    this.fit();
    // Ease back in: nobody should have to be ready the instant a menu closes.
    this.slow = { scale: 0.04, hold: 0.45 };
    const { cut } = this.sim;
    if (cut) {
      const left = Math.max(...cut.halves.map((x) => (x.state === 'growing' ? x.maxDist - x.reach : 0)));
      this.audio.engine?.cutStart(this.view.pan(cut.origin), left / this.level.build + 0.8);
    }
  }

  /** A stray key should not end a long run, so there it has to be pressed twice. */
  private askRestart(): void {
    // In menus there are buttons for this, and only a level may be retried without asking.
    const menu = (this.phase === 'paused' && this.ui.current === 'pause') || (this.phase === 'result' && !this.ending.won);
    if (this.phase !== 'play' && !(menu && this.run.kind === 'level')) return;
    if (this.run.kind !== 'level' && this.run.score + this.sim.score > 0 && this.armed <= 0) {
      this.armed = 2.5;
      this.ui.banner('Press R again to end this run', 'win');
      return;
    }
    this.restart();
  }
  private restart(): void {
    if (this.phase === 'attract') return;
    if (this.run.kind === 'level') return this.start(this.run, this.level, true);
    // Points already made still count.
    if (this.phase !== 'result') this.save.finishRun(this.run.kind, { score: this.run.score + this.sim.score, level: this.run.n, day: this.run.kind === 'daily' ? this.run.seed : today() });
    this.startRun(this.run.kind, true);
  }
  private next(): void {
    const { kind, n, seed, score } = this.run;
    if (kind !== 'level') return this.begun(kind, { n: n + 1, seed, score });
    const up = LEVELS[LEVELS.findIndex((l) => l.id === this.level.id) + 1];
    if (up) this.start(this.run, up);
    else this.toTitle();
  }

  settings(s: Partial<Settings>): void {
    Object.assign(this.save.data.settings, s);
    this.save.write();
    const d = this.save.data.settings;
    this.audio.setVolumes(d.muted ? 0 : d.music, d.muted ? 0 : d.sfx);
    this.view.applySettings({ quality: d.quality, shake: d.shake, flash: d.flash, scan: d.scan });
  }

  // --------------------------------------------------------------- playing

  private rotate(): void {
    if (this.phase !== 'play') return;
    const n = this.sim.flat ? 2 : 3;
    this.normal = ((this.normal + 1) % n) as Axis;
    this.coach?.turned();
    // A cell chosen for the old direction may not suit the new one.
    if (this.keyAim && this.cell) this.cell = this.sim.nearestStart(this.normal, this.cell);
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
      dx = dx && dx * this.view.facing(n);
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
    if (this.sim.cut) this.queued = { aim: a, left: BUFFER };
    else this.cut(a);
  }
  private cut(a: AimState): void {
    if (this.sim.startCut(a.normal, ...a.cell)) this.audio.engine?.deny();
  }

  private slowmo(scale: number, hold: number): void {
    if (scale < this.slow.scale || this.slow.hold <= 0) this.slow = { scale, hold };
  }

  /**
   * React to everything that happened in this frame. An event describes the past: the simulation has
   * already moved on, so nothing here may assume that, say, the cut that just started still exists.
   */
  private react(): void {
    const events = this.sim.drain();
    const last = events.some((e) => e.t === 'won' || e.t === 'lost');
    for (const e of events) {
      this.view.onEvent(e);
      if (this.phase === 'attract') continue;
      this.coach?.onEvent(e);
      cue(e, { view: this.view, ui: this.ui, sfx: this.audio.engine, sim: this.sim, last });
      if (e.t === 'halfBroken') {
        this.slowmo(e.shielded ? 0.45 : 0.16, e.shielded ? 0.2 : 0.38);
        if (this.input.touch) navigator.vibrate?.(e.shielded ? 25 : 70);
        this.keep();
        if (!e.shielded && this.sim.lives > 0 && this.learn('broke')) {
          const text = 'A ball hit your wall before it locked. That costs a life.';
          if (this.coach) this.coach.tell(text, 5);
          else this.ui.coach(text, 5);
        }
      } else if (e.t === 'capture' && e.gain > 0.25) this.slowmo(0.35, 0.16);
      else if (e.t === 'won') this.end(true);
      else if (e.t === 'lost') this.end(false, e.reason);
    }
    if (events.length) this.setIntensity();
  }

  /** The arrangement follows the level: more city means more music, and danger brings the lead in. */
  private setIntensity(): void {
    const { sim } = this;
    if (this.phase !== 'play') return;
    const p = sim.pct / sim.cfg.target;
    this.audio.intensity = p > 0.62 || sim.lives === 1 || sim.timeLeft < 15 ? 3 : p > 0.14 || this.phaseTime > 14 ? 2 : 1;
  }

  private ending: { won: boolean; reason?: 'lives' | 'time'; best?: boolean } = { won: false };
  private end(won: boolean, reason?: 'lives' | 'time'): void {
    this.phase = 'ending';
    this.phaseTime = 0;
    this.ending = reason ? { won, reason } : { won };
    this.input.enabled = false;
    this.slow = { scale: won ? 0.3 : 0.1, hold: won ? 0.5 : 0.8 };
    const sfx = this.audio.engine;
    sfx?.cutStop();
    if (won) {
      if (this.coach) this.learn('coach');
      sfx?.won();
      this.ui.banner(this.sim.pct >= this.sim.overload + 0.05 ? 'Blinding' : this.sim.pct >= this.sim.overload ? 'Overload' : 'Sector online', 'win');
      this.audio.intensity = 3;
    } else {
      // Settle a lost run now, not when the result shows: closing the page in between must not bring it back.
      const { run, sim } = this;
      if (run.kind !== 'level') this.ending.best = this.save.finishRun(run.kind, { score: run.score + sim.score, level: run.n, day: run.kind === 'daily' ? run.seed : today() });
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
    const medals = won ? MEDAL.clear | (sim.hits === 0 ? MEDAL.flawless : 0) | (pct >= sim.overload ? MEDAL.overload : 0) : 0;
    let best = false;
    let gained = 0;
    let opened: string | null = null;
    if (run.kind === 'level') {
      const next = SECTORS[SECTORS.indexOf(sectorOf(level.id)) + 1];
      const first = won && !this.save.data.levels[level.id];
      if (won) ({ best, gained } = this.save.record(level.id, { score, pct, medals }));
      if (first && next && next.levels[0]!.id === LEVELS[LEVELS.indexOf(level) + 1]?.id) opened = next.name;
    } else {
      run.score = score;
      if (won) this.save.data.runs[run.kind] = { n: run.n + 1, seed: run.seed, score };
      else best = this.ending.best ?? false;
      this.save.write();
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
        best,
        target: sim.cfg.target,
        overload: sim.overload,
        top: !won && (run.kind === 'flat' || run.kind === 'volume') ? this.save.data.top[run.kind] : [],
        endless: run.kind === 'level' ? false : run.kind,
        opened,
        n: run.n,
        day: run.kind === 'daily' ? run.seed : 0,
        tries: this.save.data.daily.tries,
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
    this.input.poll(dt);
    this.armed -= dt;
    if (this.queued && (this.queued.left -= dt) <= 0) this.queued = null;
    const pace = this.phase !== 'play' ? 1 : this.run.kind === 'daily' ? 1 : this.save.data.settings.speed * (this.coach?.pace ?? 1);
    const scaled = this.phase === 'paused' ? 0 : dt * this.slow.scale * pace;

    if (this.phase === 'intro' && !this.wait && this.phaseTime > this.card) this.begin();
    if (this.phase === 'ending' && this.phaseTime > (this.ending.won ? 1.15 : 1)) this.finish();

    if (running) {
      this.acc += scaled;
      while (this.acc >= STEP) {
        this.acc -= STEP;
        this.view.beforeStep();
        this.sim.step();
        if (this.queued && !this.sim.cut && this.phase === 'play') {
          this.cut(this.queued.aim);
          this.queued = null;
        }
      }
      if (this.phase === 'attract') this.demo(dt);
      this.react();
      if (this.phase === 'play') {
        this.teach(dt);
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
    this.view.render(scaled, this.acc / STEP, aim, this.beat(), dt, this.phase === 'play' ? (this.coach?.mark ?? null) : null);
  }

  private teach(dt: number): void {
    const { coach } = this;
    if (!coach) return;
    coach.update(dt, this.sim, this.normal);
    this.ui.coach(coach.text);
    if (coach.step === 'done' || (coach.step === 'turn' && !coach.text)) {
      this.learn('coach');
      this.coach = null;
      this.ui.coach('');
    }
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
