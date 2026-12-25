import { Color, SRGBColorSpace } from 'three';
import { MEDAL, medalCount, type RunRecord, type Save, type Settings } from '../game/save';
import { BALL_COLORS, PICKUP_COLORS, THEMES } from '../render/themes';
import { SECTORS, type LevelDef, today } from '../sim/levels';
import type { Sim } from '../sim/sim';
import type { BallKind, LevelBonus, PickupKind } from '../sim/types';
import { clock, fmt, h } from './dom';
import { BALL_INFO, HINTS, PICKUP_INFO } from './text';

export interface UiActions {
  play(id: string): void;
  endless(kind: 'flat' | 'volume' | 'daily'): void;
  resume(): void;
  restart(): void;
  quit(): void;
  next(): void;
  begin(): void;
  rotate(): void;
  yaw(dir: number): void;
  pause(): void;
  settings(s: Partial<Settings>): void;
  sound(kind: 'move' | 'ok' | 'back'): void;
  resetSave(): void;
}

export interface ResultInfo {
  won: boolean;
  level: LevelDef;
  reason?: 'lives' | 'time';
  bonus?: LevelBonus;
  score: number;
  base: number;
  pct: number;
  medals: number;
  gained: number;
  best: boolean;
  endless: false | 'flat' | 'volume' | 'daily';
  /** Name of the sector this win has just opened. */
  opened: string | null;
  /** Level reached in a run, and the day of a daily one. */
  n: number;
  day: number;
  /** Which attempt at this day's run it was. */
  tries: number;
  hasNext: boolean;
  target: number;
  overload: number;
  /** Best runs of this mode, when a run has just ended. */
  top: RunRecord[];
}

const css = (c: Color) => `#${c.getHexString(SRGBColorSpace)}`;
const BALL_ICON: Record<BallKind, string> = {
  ion: '<circle cx="12" cy="12" r="6.500"/><ellipse cx="12" cy="12" rx="10" ry="3.500" fill="none" stroke="currentColor" stroke-width="1.500"/>',
  surge: '<path d="M12 1l3 8 8 3-8 3-3 8-3-8-8-3 8-3z"/>',
  flicker: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2.500" stroke-dasharray="7 4"/><circle cx="12" cy="12" r="2.800"/>',
  heavy: '<path d="M12 1.500l8.500 4.500 2 8.500-5.500 7.500H7L1.500 14.500 3.500 6z"/>',
  hunter: '<path d="M12 1l8.500 21L12 17.500 3.500 22z"/>',
  splitter: '<path d="M3 10.500a9 9 0 0118 0zM3 13.500a9 9 0 0018 0z"/>',
};
const PICKUP_ICON: Record<PickupKind, string> = {
  freeze: '<path d="M12 2v20M3.300 7l17.400 10M20.700 7L3.300 17" stroke="currentColor" stroke-width="2.200" fill="none"/>',
  overclock: '<path d="M4 4l8 8-8 8M12 4l8 8-8 8" stroke="currentColor" stroke-width="2.600" fill="none"/>',
  shield: '<path d="M12 2l8.500 3v7c0 5-4 8.500-8.500 10-4.500-1.500-8.500-5-8.500-10V5z" stroke="currentColor" stroke-width="2.200" fill="none"/>',
  life: '<path d="M9.500 3h5v6.500H21v5h-6.500V21h-5v-6.500H3v-5h6.500z"/>',
  data: '<path d="M12 1.500L22.500 12 12 22.500 1.500 12z" stroke="currentColor" stroke-width="2" fill="none"/><path d="M12 7.500l4.500 4.500-4.500 4.500L7.500 12z"/>',
};
const icon = (body: string, color: string) => h('span', { class: 'ico', style: `color:${color}`, html: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${body}</svg>` });
export const ballIcon = (k: BallKind) => icon(BALL_ICON[k], css(BALL_COLORS[k]));
export const pickupIcon = (k: PickupKind) => icon(PICKUP_ICON[k], css(PICKUP_COLORS[k]));

const LOGO = () =>
  h('h1', { class: 'logo', 'aria-label': 'GRIDRISE' }, h('span', { class: 'cut a', 'aria-hidden': 'true' }, 'GRIDRISE'), h('span', { class: 'cut b', 'aria-hidden': 'true' }, 'GRIDRISE'), h('i', { class: 'beam' }));

type ScreenName = 'title' | 'select' | 'how' | 'settings' | 'intro' | 'pause' | 'result';

export class Ui {
  private root: HTMLElement;
  private screen = h('div', { class: 'screen' });
  private hud: HTMLElement;
  private pops = h('div', { class: 'pops', 'aria-hidden': 'true' });
  private live = h('div', { class: 'sr', 'aria-live': 'polite' });
  private el: Record<string, HTMLElement> = {};
  current: ScreenName | null = null;
  private back: (() => void) | null = null;
  private shown = { score: 0, pct: 0 };
  private last: Record<string, string> = {};
  touch = false;

  constructor(root: HTMLElement, private save: Save, private act: UiActions) {
    this.root = root;
    this.hud = this.buildHud();
    this.root.append(this.hud, this.pops, this.screen, this.live);
    this.screen.addEventListener('pointerover', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b && !(e.relatedTarget instanceof Node && b.contains(e.relatedTarget)) && !b.hasAttribute('disabled')) act.sound('move');
    });
    window.addEventListener('keydown', (e) => this.keys(e));
  }

  // ----------------------------------------------------------------- shell

  private show(name: ScreenName, back: (() => void) | null, ...kids: (Node | false)[]): void {
    this.current = name;
    this.back = back;
    this.screen.className = `screen on s-${name}`;
    this.screen.replaceChildren(...kids.filter((k): k is Node => !!k));
    const first = this.screen.querySelector<HTMLElement>('[data-first]') ?? this.screen.querySelector<HTMLElement>('button:not([disabled])');
    first?.focus({ preventScroll: true });
  }
  hide(): void {
    this.current = null;
    this.back = null;
    this.screen.className = 'screen';
    this.screen.replaceChildren();
    (document.activeElement as HTMLElement | null)?.blur();
  }
  /** Escape was pressed. Returns true if a menu used it. */
  escape(): boolean {
    if (!this.back) return false;
    this.act.sound('back');
    this.back();
    return true;
  }

  private btn(label: string, fn: () => void, cls = '', extra: Record<string, unknown> = {}): HTMLButtonElement {
    return h('button', { class: `btn ${cls}`, onclick: () => (this.act.sound(cls.includes('back') ? 'back' : 'ok'), fn()), ...extra }, h('span', {}, label));
  }

  /** A button for something that can't be undone: it asks once more before doing it. */
  private sure(label: string, ask: string, fn: () => void, cls = ''): HTMLButtonElement {
    let armed = false;
    const b = this.btn(label, () => {
      if (armed) return fn();
      armed = true;
      b.firstElementChild!.textContent = ask;
    }, cls);
    return b;
  }

  /** Arrow keys move through menus by screen position, so every layout works without a mouse. */
  private keys(e: KeyboardEvent): void {
    if (!this.current) return;
    // A key held down from the game must not press buttons by itself.
    if (e.repeat && (e.code === 'Enter' || e.code === 'Space')) return e.preventDefault();
    if (!e.code.startsWith('Arrow')) return;
    const at = document.activeElement as HTMLElement | null;
    if (at instanceof HTMLInputElement && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
      // The browser moves a slider for real keys only, not for those the gamepad stands in for.
      if (!e.isTrusted) {
        at[e.code === 'ArrowLeft' ? 'stepDown' : 'stepUp']();
        at.dispatchEvent(new Event('input'));
      }
      return;
    }
    const all = [...this.screen.querySelectorAll<HTMLElement>('button:not([disabled]), input')];
    if (!all.length) return;
    e.preventDefault();
    if (!at || !all.includes(at)) return all[0]!.focus();
    const r = at.getBoundingClientRect();
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.code] as [number, number];
    let best: HTMLElement | null = null;
    let score = Infinity;
    for (const el of all) {
      if (el === at) continue;
      const q = el.getBoundingClientRect();
      const x = q.left + q.width / 2 - r.left - r.width / 2;
      const y = q.top + q.height / 2 - r.top - r.height / 2;
      const along = x * dx + y * dy;
      if (along < 4) continue;
      const s = along + Math.abs(x * dy) * 2 + Math.abs(y * dx) * 3;
      if (s < score) {
        score = s;
        best = el;
      }
    }
    if (best) {
      best.focus();
      best.scrollIntoView({ block: 'nearest' });
      this.act.sound('move');
    }
  }

  // --------------------------------------------------------------- screens

  title(): void {
    this.setHud(false);
    const { levels, top, daily, runs } = this.save.data;
    const note = (kind: 'flat' | 'volume' | 'daily', best: number, or: string) => {
      const r = runs[kind];
      if (r && (kind !== 'daily' || r.seed === today())) return `Continue at level ${r.n}`;
      return best ? `Best ${fmt(best)}` : or;
    };
    const started = Object.keys(levels).length > 0;
    const medals = Object.values(levels).reduce((a, l) => a + medalCount(l.medals), 0);
    this.show(
      'title',
      null,
      h(
        'div',
        { class: 'title' },
        LOGO(),
        h('p', { class: 'tag' }, 'Cut the grid. Raise the city.'),
        h(
          'nav',
          { class: 'menu' },
          this.btn(started ? 'Continue' : 'Play', () => this.act.play(this.save.next()), 'big', { 'data-first': true }),
          this.btn('Sectors', () => this.select()),
          this.btn('Daily run', () => this.act.endless('daily'), '', { 'data-note': note('daily', daily.day === today() ? daily.score : 0, 'New every day') }),
          this.btn('Endless', () => this.act.endless('flat'), '', { 'data-note': note('flat', top.flat[0]?.score ?? 0, 'The 1992 rules') }),
          this.btn('Endless core', () => this.act.endless('volume'), '', { 'data-note': note('volume', top.volume[0]?.score ?? 0, 'In three dimensions') }),
          this.btn('How to play', () => this.how(() => this.title())),
          this.btn('Settings', () => this.settings(() => this.title())),
        ),
        h('p', { class: 'foot' }, started ? `${medals} of 72 medals` : 'Sound on. Headphones if you have them.'),
      ),
    );
    this.screen.querySelectorAll<HTMLElement>('[data-note]').forEach((b) => b.append(h('small', { class: b.dataset.note!.startsWith('Continue') ? 'keep' : '' }, b.dataset.note)));
  }

  select(): void {
    this.setHud(false);
    const next = this.save.next();
    this.show(
      'select',
      () => this.title(),
      h('header', { class: 'bar' }, this.btn('Back', () => this.title(), 'back'), h('h2', {}, 'Sectors')),
      h(
        'div',
        { class: 'sectors' },
        ...SECTORS.map((s) => {
          const t = THEMES[s.theme];
          const open = this.save.unlocked(s.levels[0]!.id);
          const got = s.levels.reduce((a, l) => a + medalCount(this.save.data.levels[l.id]?.medals ?? 0), 0);
          return h(
            'section',
            { class: `sector ${open ? '' : 'locked'}`, style: `--hot:${css(t.sunHot)};--cool:${css(t.sunCool)};--rim:${css(t.rim)};--mid:${css(t.skyMid)};--top:${css(t.skyTop)}` },
            h('img', { class: 'art', src: `./sector-${s.theme}.jpg`, alt: '', loading: 'lazy' }),
            h('h3', {}, s.name),
            h('p', {}, s.blurb),
            h(
              'div',
              { class: 'levels' },
              ...s.levels.map((l) => {
                const r = this.save.data.levels[l.id];
                const ok = this.save.unlocked(l.id);
                return h(
                  'button',
                  { class: `level ${l.d > 1 ? 'core' : ''} ${r ? 'done' : ''}`, disabled: !ok, 'data-first': l.id === next, 'aria-label': `${l.name}${ok ? '' : ', locked'}`, onclick: () => (this.act.sound('ok'), this.act.play(l.id)) },
                  h('b', {}, l.d > 1 ? 'Core' : l.id.split('-')[1]!),
                  h('span', { class: 'lname' }, l.d > 1 ? l.name.replace('Core Breach: ', '') : l.name),
                  r ? h('small', { class: 'num' }, fmt(r.score)) : '',
                  this.pips(r?.medals ?? 0),
                );
              }),
            ),
            h('small', { class: 'got' }, open ? `${got} of 18 medals` : 'Clear the sector before this one'),
          );
        }),
      ),
    );
  }

  private pips(m: number): HTMLElement {
    return h('span', { class: 'pips' }, ...[MEDAL.clear, MEDAL.flawless, MEDAL.overload].map((b) => h('i', { class: m & b ? 'on' : '' })));
  }

  how(back: () => void): void {
    const t = this.touch;
    const row = (ico: HTMLElement, [name, text]: [string, string]) => h('li', {}, ico, h('div', {}, h('b', {}, name), h('span', {}, text)));
    const key = (k: string, d: string) => h('li', {}, h('kbd', {}, k), h('span', {}, d));
    this.show(
      'how',
      back,
      h('header', { class: 'bar' }, this.btn('Back', back, 'back', { 'data-first': true }), h('h2', {}, 'How to play')),
      h(
        'div',
        { class: 'cols' },
        h(
          'section',
          {},
          h('h3', {}, 'The idea'),
          h('p', {}, 'Build walls to fence the balls in. Ground with no ball on it turns into city. Raise enough of it, usually 75%, before the clock or your lives run out.'),
          h('p', {}, 'A wall is two halves. If a ball touches a half before it locks, that half breaks and you lose a life. The other half can still make it.'),
          h('p', {}, 'A capture of 6% or more raises your multiplier, up to ×5, and big ones raise it faster. A broken wall resets it. The level ends when you reach the goal, so save your biggest cut for last.'),
          h('h3', {}, 'Controls'),
          h(
            'ul',
            { class: 'keys' },
            ...(t
              ? [key('Tap', 'build right there'), key('Drag', 'aim, then let go to build'), key('Second finger', 'turn the wall'), key('Off the board', 'let go there to cancel')]
              : [key('Click', 'build a wall'), key('Right-click', 'or Space: turn the wall'), key('Scroll', 'or A and D: look around a core'), key('Arrows', 'and Enter: play without a mouse'), key('Esc', 'pause'), key('R', 'try again'), key('M', 'mute'), key('Gamepad', 'stick, A to build, B to turn')]),
          ),
          h('h3', {}, 'Medals'),
          h('ul', { class: 'keys' }, key('Clear', 'finish the level'), key('Flawless', 'no broken walls'), key('Overload', 'finish well above the goal')),
        ),
        h('section', {}, h('h3', {}, 'Balls'), h('ul', { class: 'info' }, ...(Object.keys(BALL_INFO) as BallKind[]).map((k) => row(ballIcon(k), BALL_INFO[k])))),
        h(
          'section',
          {},
          h('h3', {}, 'Pickups'),
          h('ul', { class: 'info' }, ...(Object.keys(PICKUP_INFO) as PickupKind[]).map((k) => row(pickupIcon(k), PICKUP_INFO[k]))),
          h('h3', {}, 'The board'),
          h('ul', { class: 'info' }, ...['slick', 'gate', 'well'].map((k) => h('li', {}, h('i', { class: `tile t-${k}` }), h('div', {}, ...((([name, text]) => [h('b', {}, name), h('span', {}, text)])(HINTS[k]!(t))))))),
        ),
      ),
    );
  }

  settings(back: () => void): void {
    const s = this.save.data.settings;
    const set = (p: Partial<Settings>) => this.act.settings(p);
    const slider = (label: string, key: 'music' | 'sfx' | 'shake', first = false) =>
      h('label', { class: 'row' }, h('span', {}, label), h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: s[key], 'data-first': first, oninput: (e: Event) => set({ [key]: Number((e.target as HTMLInputElement).value) }) }));
    const toggle = (label: string, note: string, key: 'flash' | 'scan' | 'openAll' | 'muted') => {
      const b = h('button', { class: 'row toggle', role: 'switch', 'aria-checked': String(s[key]), onclick: () => (set({ [key]: !s[key] }), b.setAttribute('aria-checked', String(s[key])), this.act.sound('ok')) }, h('span', {}, label, h('small', {}, note)), h('i'));
      return b;
    };
    const q = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Graphics quality' });
    for (const k of ['auto', 'low', 'medium', 'high', 'ultra'] as const)
      q.append(
        h('button', { role: 'radio', 'aria-checked': String(s.quality === k), onclick: (e: MouseEvent) => (set({ quality: k }), q.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === e.currentTarget))), this.act.sound('ok')) }, k),
      );
    const pace = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Game speed' });
    for (const [v, name] of [[0.7, 'Slow'], [0.85, 'Relaxed'], [1, 'Normal']] as const)
      pace.append(
        h('button', { role: 'radio', 'aria-checked': String(s.speed === v), onclick: (e: MouseEvent) => (set({ speed: v }), pace.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === e.currentTarget))), this.act.sound('ok')) }, name),
      );
    const wipe = this.sure('Erase progress', 'Erase everything? Press again', () => {
      this.act.resetSave();
      this.settings(back);
    }, 'danger');
    this.show(
      'settings',
      back,
      h('header', { class: 'bar' }, this.btn('Back', back, 'back'), h('h2', {}, 'Settings')),
      h(
        'div',
        { class: 'panel form' },
        slider('Music', 'music', true),
        slider('Effects', 'sfx'),
        toggle('Mute', 'Silences everything. Also the M key', 'muted'),
        slider('Screen shake', 'shake'),
        h('div', { class: 'row' }, h('span', {}, 'Graphics', h('small', {}, 'Auto aims for 60 frames per second')), q),
        h('div', { class: 'row' }, h('span', {}, 'Game speed', h('small', {}, 'The daily run always plays at normal speed')), pace),
        toggle('Flashes', 'Bright full-screen flashes on hits and captures', 'flash'),
        toggle('Scanlines', 'A light CRT texture', 'scan'),
        toggle('Open all levels', 'Play any level in any order', 'openAll'),
        wipe,
      ),
    );
  }

  intro(level: LevelDef, opts: { hint: string | null; endless: ResultInfo['endless']; wait: boolean }): void {
    this.setHud(true);
    const kinds = [...new Set(level.balls)];
    const hint = opts.hint ? HINTS[opts.hint]?.(this.touch) : null;
    this.show(
      'intro',
      null,
      h(
        'div',
        { class: 'card', onclick: () => this.act.begin() },
        h('small', {}, opts.endless ? { flat: 'Endless', volume: 'Endless core', daily: 'Daily run' }[opts.endless] : `Sector ${level.id.replace('-', '.')}`),
        h('h2', {}, level.name),
        h('div', { class: 'roster' }, ...kinds.map((k) => h('span', {}, ballIcon(k), `${level.balls.filter((b) => b === k).length} ${BALL_INFO[k][0]}`))),
        !!hint && h('div', { class: 'hint' }, h('b', {}, hint[0]), h('p', {}, hint[1])),
        opts.wait && this.btn(this.touch ? 'Tap to start' : 'Start', () => this.act.begin(), 'big', { 'data-first': true }),
      ),
    );
  }

  pause(run = false): void {
    this.setHud(false);
    this.show(
      'pause',
      () => this.act.resume(),
      h(
        'div',
        { class: 'panel' },
        h('h2', {}, 'Paused'),
        h(
          'nav',
          { class: 'menu' },
          this.btn('Resume', () => this.act.resume(), 'big', { 'data-first': true }),
          run ? this.sure('New run', 'End this run? Press again', () => this.act.restart()) : this.btn('Try again', () => this.act.restart()),
          this.btn('How to play', () => this.how(() => this.pause(run))),
          this.btn('Settings', () => this.settings(() => this.pause(run))),
          this.btn(run ? 'Save and quit' : 'Quit to title', () => this.act.quit()),
        ),
        run && h('p', { class: 'note' }, 'A saved run continues exactly where you left it. A new run ends this one and keeps its points.'),
      ),
    );
  }

  result(r: ResultInfo, tick: (i: number) => void, medal: (i: number) => void): void {
    this.setHud(false);
    const rows: [string, number][] = r.bonus
      ? ([['Captures', r.base], [r.bonus.efficiency ? `Area ${(r.pct * 100).toFixed(1)}%` : `Area ${(r.pct * 100).toFixed(1)}%, bonus from ${Math.round(r.target * 100) + 5}%`, r.bonus.efficiency], ['Quick finish', r.bonus.time], ['Lives left', r.bonus.lives]] as [string, number][])
      : [];
    const total = h('b', { class: 'num total' }, fmt(r.won && r.bonus ? r.score - r.base - r.bonus.total : r.score));
    const list = h('dl', { class: 'tally' }, ...rows.map(([k]) => h('div', {}, h('dt', {}, k), h('dd', { class: 'num' }, '0'))));
    const names = [['Clear', 'level finished'], ['Flawless', 'no broken walls'], ['Overload', `${Math.round(r.overload * 100)}% or more`]];
    const medals = h('div', { class: 'medals' }, ...names.map(([n, d]) => h('div', { class: 'medal' }, h('i'), h('b', {}, n), h('small', {}, d))));
    const all = this.save.data.levels;
    const finale = r.won && !r.endless && !r.hasNext;
    const title = finale ? 'The city is yours' : r.won ? (r.endless ? `${r.level.name} clear` : 'City raised') : r.endless ? 'Run over' : r.reason === 'time' ? 'Out of time' : 'Grid lost';
    this.show(
      'result',
      () => this.act.quit(),
      h(
        'div',
        { class: `panel ${r.won ? 'won' : 'lost'}` },
        h('small', {}, r.level.name),
        h('h2', {}, title),
        !r.won && h('p', {}, `You raised ${(r.pct * 100).toFixed(0)}% of ${Math.round(r.target * 100)}%.`),
        finale && h('p', {}, `Every sector is lit. You hold ${Object.values(all).reduce((a, l) => a + medalCount(l.medals), 0)} of 72 medals and ${fmt(Object.values(all).reduce((a, l) => a + l.score, 0))} points across the campaign.`),
        r.opened && h('p', { class: 'opened' }, `${r.opened} is open`),
        rows.length > 0 && list,
        h('div', { class: 'sum' }, h('span', {}, 'Score'), total, r.best && r.score > 0 ? h('em', {}, 'New best') : ''),
        r.top.length > 1 &&
          h(
            'ol',
            { class: 'top' },
            ...r.top.map((t) => h('li', { class: t.score === r.score && t.level === r.n ? 'me' : '' }, h('b', { class: 'num' }, fmt(t.score)), h('span', {}, `level ${t.level}`), h('small', {}, String(t.day).replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3')))),
          ),
        r.won && !r.endless && medals,
        h(
          'nav',
          { class: 'menu line' },
          r.won && r.hasNext ? this.btn('Next', () => this.act.next(), 'big', { 'data-first': true }) : this.btn(r.endless ? 'New run' : r.won ? 'Play again' : 'Try again', () => this.act.restart(), 'big', { 'data-first': true }),
          r.won && r.hasNext && !r.endless && this.btn('Replay', () => this.act.restart()),
          r.endless === 'daily' && !r.won && this.share(r),
          this.btn(r.endless ? 'Quit' : 'Sectors', () => (r.endless ? this.act.quit() : (this.act.quit(), this.select()))),
        ),
      ),
    );
    this.live.textContent = `${title}. Score ${fmt(r.score)}.`;
    // Count each line up in turn, then award the medals.
    const cells = [...list.querySelectorAll('dd')];
    const token = this.screen.firstChild;
    let shown = r.won && r.bonus ? r.score - r.base - r.bonus.total : r.score;
    let i = 0;
    const line = () => {
      if (this.screen.firstChild !== token) return;
      if (i >= rows.length) {
        [1, 2, 4].forEach((bit, k) => {
          if (!(r.medals & bit)) return;
          setTimeout(() => {
            if (this.screen.firstChild !== token) return;
            medals.children[k]?.classList.add('on');
            if (r.gained & bit) medals.children[k]?.classList.add('new');
            medal(k);
          }, 180 + k * 260);
        });
        return;
      }
      const goal = rows[i]![1];
      const from = shown;
      let f = 0;
      const steps = goal ? 9 : 1;
      const run = () => {
        if (this.screen.firstChild !== token) return;
        f++;
        cells[i]!.textContent = fmt((goal * f) / steps);
        total.textContent = fmt(from + (goal * f) / steps);
        if (goal) tick(i * 3 + f);
        if (f < steps) setTimeout(run, 34);
        else {
          shown += goal;
          i++;
          setTimeout(line, 110);
        }
      };
      run();
    };
    if (r.won) setTimeout(line, 450);
  }

  /** Copies the result of a daily run, to compare with a friend. */
  private share(r: ResultInfo): HTMLElement {
    const day = String(r.day).replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3');
    const b = this.btn('Copy result', () => {
      const text = `GRIDRISE daily ${day}: level ${r.n}, ${fmt(r.score)} points${r.tries > 1 ? ` (try ${r.tries})` : ''}\n${location.origin}${location.pathname}`;
      const said = (t: string) => (b.textContent = t);
      if (!navigator.clipboard) return void said('Copying is blocked');
      navigator.clipboard.writeText(text).then(() => said('Copied'), () => said('Copying is blocked'));
    });
    return b;
  }

  // ------------------------------------------------------------------- HUD

  private buildHud(): HTMLElement {
    const e = this.el;
    // Buttons on the board act on touch-down: a second finger never produces a click.
    const press = (fn: () => void) => ({
      onpointerdown: (ev: PointerEvent) => (ev.preventDefault(), fn()),
      onclick: (ev: MouseEvent) => ev.detail === 0 && fn(),
    });
    e.name = h('small', { class: 'lvl' });
    e.score = h('b', { class: 'num score' }, '0');
    e.mult = h('span', { class: 'mult' }, '×1');
    e.time = h('b', { class: 'num time' }, '0:00');
    e.lives = h('div', { class: 'lives', role: 'img' });
    e.fill = h('i', { class: 'fill' });
    e.pct = h('b', { class: 'num' }, '0%');
    e.fx = h('div', { class: 'fx' });
    e.turn = h('button', { class: 'pad turn', 'aria-label': 'Turn the wall', ...press(() => this.act.rotate()) }, h('i'), h('span', {}, 'Turn'));
    e.orbit = h('div', { class: 'orbit' }, h('button', { class: 'pad', 'aria-label': 'Look left', ...press(() => this.act.yaw(-0.6)) }, '‹'), h('button', { class: 'pad', 'aria-label': 'Look right', ...press(() => this.act.yaw(0.6)) }, '›'));
    e.banner = h('div', { class: 'banner', 'aria-hidden': 'true' });
    e.coach = h('div', { class: 'coach', role: 'status' });
    e.goal = h('span', { class: 'goal' });
    e.m1 = h('span', { class: 'mark' });
    e.m2 = h('span', { class: 'mark' });
    e.goalText = h('span', {});
    return h(
      'div',
      { class: 'hud' },
      h('div', { class: 'tl' }, e.name, h('div', { class: 'pts' }, e.score, e.mult)),
      h('div', { class: 'tr' }, h('div', { class: 'tm' }, e.time, h('button', { class: 'pbtn', 'aria-label': 'Pause', onclick: () => this.act.pause() }, h('i'), h('i'))), e.lives),
      h('div', { class: 'bc' }, h('div', { class: 'meter' }, e.fill, e.goal, e.m1, e.m2), h('div', { class: 'read' }, h('span', {}, 'City raised'), e.pct, e.goalText)),
      e.fx,
      e.turn,
      e.orbit,
      e.banner,
      e.coach,
    );
  }

  setHud(on: boolean): void {
    this.hud.classList.toggle('on', on);
    this.root.classList.toggle('touch', this.touch);
    if (!on) this.pops.replaceChildren();
  }

  startHud(level: LevelDef, sim: Sim, score: number): void {
    this.shown = { score, pct: 0 };
    this.last = {};
    this.el.name!.textContent = level.name;
    const goal = Math.round(sim.cfg.target * 100);
    this.el.goal!.style.left = `${goal}%`;
    this.el.m1!.style.left = `${goal + 5}%`;
    this.el.m2!.style.left = `${Math.round(sim.overload * 100)}%`;
    this.el.goalText!.textContent = `Goal ${goal}%`;
    this.el.fill!.style.setProperty('--goal', `${goal}%`);
    this.coach('');
    this.hud.classList.toggle('is-core', !sim.flat);
    this.el.banner!.className = 'banner';
  }

  private put(key: string, value: string, fn: (v: string) => void): void {
    if (this.last[key] === value) return;
    this.last[key] = value;
    fn(value);
  }

  updateHud(sim: Sim, score: number, normal: number, dt: number): void {
    const k = 1 - Math.exp(-dt * 12);
    this.shown.score += (score - this.shown.score) * k;
    this.shown.pct += (sim.pct - this.shown.pct) * (1 - Math.exp(-dt * 7));
    if (Math.abs(score - this.shown.score) < 1) this.shown.score = score;
    const e = this.el;
    this.put('score', fmt(this.shown.score), (v) => (e.score!.textContent = v));
    this.put('mult', `×${sim.mult}`, (v) => {
      e.mult!.textContent = v;
      e.mult!.dataset.m = String(sim.mult);
      pulse(e.mult!);
    });
    this.put('time', clock(sim.timeLeft), (v) => {
      e.time!.textContent = v;
      e.time!.classList.toggle('low', sim.timeLeft < 15);
    });
    this.put('lives', `${sim.lives}/${sim.shield}`, () => {
      const n = Math.max(0, sim.lives);
      const show = Math.min(n, 9);
      e.lives!.replaceChildren(...Array.from({ length: sim.shield }, () => h('i', { class: 'sh' })), ...Array.from({ length: show }, () => h('i')), n > show ? h('span', {}, `+${n - show}`) : '');
      e.lives!.setAttribute('aria-label', `${n} lives`);
      e.lives!.classList.toggle('low', n === 1);
      pulse(e.lives!);
    });
    this.put('pct', `${(this.shown.pct * 100).toFixed(sim.pct > 0.6 ? 1 : 0)}%`, (v) => (e.pct!.textContent = v));
    this.put('fill', (this.shown.pct * 100).toFixed(2), (v) => (e.fill!.style.transform = `scaleX(${Number(v) / 100})`));
    this.put('turn', sim.flat ? `f${normal}` : `v${normal}`, (v) => (e.turn!.dataset.n = v));
    const fx = `${sim.freeze > 0 ? Math.ceil(sim.freeze) : ''}|${sim.overclock > 0 ? Math.ceil(sim.overclock) : ''}`;
    this.put('fx', fx, () => {
      const [f, o] = fx.split('|');
      e.fx!.replaceChildren(...(f ? [h('div', {}, pickupIcon('freeze'), h('b', { class: 'num' }, f))] : []), ...(o ? [h('div', {}, pickupIcon('overclock'), h('b', { class: 'num' }, o))] : []));
    });
  }

  pop(x: number, y: number, text: string, cls = ''): void {
    const el = h('div', { class: `pop ${cls}` }, text);
    const m = 70;
    el.style.left = `${Math.max(m, Math.min(window.innerWidth - m, x))}px`;
    el.style.top = `${Math.max(90, Math.min(window.innerHeight - 90, y))}px`;
    el.addEventListener('animationend', () => el.remove());
    this.pops.append(el);
    while (this.pops.childElementCount > 7) this.pops.firstChild!.remove();
  }

  banner(text: string, cls = ''): void {
    const b = this.el.banner!;
    b.textContent = text;
    b.className = `banner ${cls}`;
    void b.offsetWidth;
    b.classList.add('on');
    this.live.textContent = text;
  }

  private coachTimer = 0;
  /** A line of advice below the top bar. It stays for `seconds`, or until it is replaced. */
  coach(text: string, seconds = 0): void {
    const c = this.el.coach!;
    if (c.textContent === text) return;
    clearTimeout(this.coachTimer);
    c.textContent = text;
    c.classList.toggle('on', !!text);
    if (seconds) this.coachTimer = window.setTimeout(() => this.coach(''), seconds * 1000);
  }

  /** Pixels at the top and bottom of the window that the HUD needs, or null while it is hidden. */
  safe(): { top: number; bottom: number } | null {
    if (!this.hud.classList.contains('on')) return null;
    const box = (sel: string) => this.hud.querySelector(sel)!.getBoundingClientRect();
    const tight = window.innerHeight < 560 || window.innerWidth < 700;
    const top = Math.max(box('.tl').bottom, box('.tr').bottom) + 6;
    return { top: tight ? top : Math.max(top, window.innerHeight * 0.12), bottom: window.innerHeight - box('.bc').top + 8 };
  }

  /** The graphics card was taken away for a moment, as phones do. */
  waiting(on: boolean): void {
    this.root.classList.toggle('waiting', on);
    this.live.textContent = on ? 'Waiting for the graphics card' : '';
  }
}

function pulse(el: HTMLElement): void {
  el.classList.remove('pulse');
  void el.offsetWidth;
  el.classList.add('pulse');
}
