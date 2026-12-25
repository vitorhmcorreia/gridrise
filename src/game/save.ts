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
}
export interface SaveData {
  v: 1;
  levels: Record<string, LevelRecord>;
  best: { flat: number; flatLevel: number; volume: number; volumeLevel: number };
  /** Best daily run, and the day it belongs to. */
  daily: { day: number; score: number; level: number };
  hints: string[];
  settings: Settings;
}

export const MEDAL = { clear: 1, flawless: 2, overload: 4 } as const;
export const medalCount = (m: number): number => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1);

export function fresh(calm = false): SaveData {
  return {
    v: 1,
    levels: {},
    best: { flat: 0, flatLevel: 0, volume: 0, volumeLevel: 0 },
    daily: { day: 0, score: 0, level: 0 },
    hints: [],
    settings: { music: 0.7, sfx: 0.8, quality: 'auto', shake: calm ? 0.2 : 1, flash: !calm, scan: true, openAll: false },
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
    const best = { flat: count(d.best?.flat), flatLevel: count(d.best?.flatLevel), volume: count(d.best?.volume), volumeLevel: count(d.best?.volumeLevel) };
    const daily = { day: count(d.daily?.day), score: count(d.daily?.score), level: count(d.daily?.level) };
    for (const k of ['flash', 'scan', 'openAll'] as const) if (typeof s[k] !== 'boolean') s[k] = base.settings[k];
    return { v: 1, levels, best, daily, hints: Array.isArray(d.hints) ? d.hints.filter((h) => typeof h === 'string') : [], settings: s };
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
