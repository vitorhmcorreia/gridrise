import type { QualityName } from '../render/quality';
import { LEVELS } from '../sim/levels';

const KEY = 'gridrise.save';

export interface LevelRecord {
  score: number;
  pct: number;
  /** Bit flags: 1 cleared, 2 flawless, 4 overload. */
  medals: number;
}
export interface Settings {
  music: number;
  sfx: number;
  quality: QualityName;
  shake: number;
  flash: boolean;
  scan: boolean;
  openAll: boolean;
  muted: boolean;
  /** Game speed: 1, or slower for anyone who wants more time to think. */
  speed: number;
}
export type RunKind = 'flat' | 'volume' | 'daily';
/** A run waiting to be continued: from the start of level `n`, or from the middle of it. */
export interface SavedRun {
  n: number;
  seed: number;
  /** Points from the levels before this one. */
  score: number;
  /** The level in progress, as its cuts. `captured` tells whether they still lead to the same place. */
  mid?: { ticks: number; log: number[]; captured: number };
}
export interface RunRecord {
  score: number;
  level: number;
  day: number;
}
export interface SaveData {
  v: 1;
  levels: Record<string, LevelRecord>;
  /** The five best runs of each endless mode, best first. */
  top: { flat: RunRecord[]; volume: RunRecord[] };
  runs: Partial<Record<RunKind, SavedRun>>;
  /** Where automatic quality settled last time. */
  auto: { mp: number; samples: number } | null;
  /** Best daily run, and the day it belongs to. */
  daily: { day: number; score: number; level: number; tries: number };
  hints: string[];
  settings: Settings;
}

export const MEDAL = { clear: 1, flawless: 2, overload: 4 } as const;
export const medalCount = (m: number): number => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1);

export function fresh(calm = false): SaveData {
  return {
    v: 1,
    levels: {},
    top: { flat: [], volume: [] },
    runs: {},
    auto: null,
    daily: { day: 0, score: 0, level: 0, tries: 0 },
    hints: [],
    settings: { music: 0.7, sfx: 0.8, quality: 'auto', shake: calm ? 0.2 : 1, flash: !calm, scan: true, openAll: false, muted: false, speed: 1 },
  };
}

/** Read a save defensively: anything missing or malformed falls back to its default. */
export function parse(raw: string | null, calm = false): SaveData {
  const base = fresh(calm);
  if (!raw) return base;
  try {
    const d = JSON.parse(raw) as Partial<SaveData>;
    if (d.v !== 1) return base;
    const levels: SaveData['levels'] = {};
    for (const l of LEVELS) {
      const r = d.levels?.[l.id];
      if (r && Number.isFinite(r.score) && Number.isFinite(r.pct) && Number.isInteger(r.medals)) levels[l.id] = { score: r.score, pct: r.pct, medals: r.medals & 7 };
    }
    const s = { ...base.settings, ...d.settings };
    const unit = (v: unknown, or: number) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : or);
    s.music = unit(s.music, base.settings.music);
    s.sfx = unit(s.sfx, base.settings.sfx);
    s.shake = unit(s.shake, base.settings.shake);
    if (!['auto', 'low', 'medium', 'high', 'ultra'].includes(s.quality)) s.quality = 'auto';
    const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
    const list = (v: unknown): RunRecord[] =>
      (Array.isArray(v) ? v : []).filter((r): r is RunRecord => !!r && [r.score, r.level, r.day].every(Number.isFinite)).slice(0, 5);
    const top = { flat: list(d.top?.flat), volume: list(d.top?.volume) };
    const runs: SaveData['runs'] = {};
    for (const k of ['flat', 'volume', 'daily'] as const) {
      const r = d.runs?.[k];
      if (r && [r.n, r.seed, r.score].every(Number.isFinite) && r.n >= 1) {
        runs[k] = { n: Math.floor(r.n), seed: r.seed, score: r.score };
        const m = r.mid;
        const whole = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
        if (m && whole(m.ticks) && m.ticks < 200_000 && whole(m.captured) && Array.isArray(m.log) && m.log.length % 5 === 0 && m.log.every(whole)) runs[k].mid = { ticks: m.ticks, log: m.log, captured: m.captured };
      }
    }
    const auto = d.auto && d.auto.mp >= 0.4 && d.auto.mp <= 6 && [0, 2, 4].includes(d.auto.samples) ? { mp: d.auto.mp, samples: d.auto.samples } : null;
    s.speed = [0.7, 0.85, 1].includes(s.speed) ? s.speed : 1;
    const daily = { day: count(d.daily?.day), score: count(d.daily?.score), level: count(d.daily?.level), tries: count(d.daily?.tries) };
    for (const k of ['flash', 'scan', 'openAll', 'muted'] as const) if (typeof s[k] !== 'boolean') s[k] = base.settings[k];
    return { v: 1, levels, top, runs, auto, daily, hints: Array.isArray(d.hints) ? d.hints.filter((h) => typeof h === 'string') : [], settings: s };
  } catch {
    return base;
  }
}

export class Save {
  data: SaveData;
  constructor() {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(KEY);
    } catch {
      // Storage can be blocked entirely; the game still works, it just forgets.
    }
    this.data = parse(raw, matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  write(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // See above.
    }
  }
  record(id: string, r: LevelRecord): { best: boolean; gained: number } {
    const old = this.data.levels[id];
    const gained = r.medals & ~(old?.medals ?? 0);
    const best = r.score > (old?.score ?? 0);
    this.data.levels[id] = { score: Math.max(r.score, old?.score ?? 0), pct: Math.max(r.pct, old?.pct ?? 0), medals: r.medals | (old?.medals ?? 0) };
    this.write();
    return { best, gained };
  }
  /** Count a new attempt at a day's run. */
  tryDaily(day: number): void {
    const d = this.data.daily;
    this.data.daily = d.day === day ? { ...d, tries: d.tries + 1 } : { day, score: 0, level: 0, tries: 1 };
  }
  /** Keep the result of a finished run. Returns true when it is the best so far. */
  finishRun(kind: RunKind, r: RunRecord): boolean {
    delete this.data.runs[kind];
    let best: boolean;
    if (kind === 'daily') {
      const old = this.data.daily.day === r.day ? this.data.daily : { score: 0, level: 0, tries: 1 };
      best = r.score > old.score;
      this.data.daily = { day: r.day, score: Math.max(r.score, old.score), level: Math.max(r.level, old.level), tries: old.tries };
    } else {
      const list = this.data.top[kind];
      best = r.score > (list[0]?.score ?? 0);
      if (r.score > 0) this.data.top[kind] = [...list, r].sort((a, b) => b.score - a.score).slice(0, 5);
    }
    this.write();
    return best;
  }
  unlocked(id: string): boolean {
    if (this.data.settings.openAll) return true;
    const i = LEVELS.findIndex((l) => l.id === id);
    return i <= 0 || !!this.data.levels[LEVELS[i - 1]!.id];
  }
  /** First level not yet cleared: what "Continue" starts. */
  next(): string {
    return (LEVELS.find((l) => !this.data.levels[l.id]) ?? LEVELS[0]!).id;
  }
}
