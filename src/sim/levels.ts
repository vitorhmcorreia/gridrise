import { Rng } from '../core/rng';
import type { BallKind, LevelConfig, PickupKind } from './types';

export type ThemeId = 'sunset' | 'harbor' | 'mainframe' | 'horizon';

export interface LevelDef extends LevelConfig {
  id: string;
  name: string;
  hint?: string;
}
export interface SectorDef {
  id: string;
  name: string;
  theme: ThemeId;
  blurb: string;
  levels: LevelDef[];
}

const FLAT = { w: 32, h: 20, d: 1, target: 0.75 };
const CUBE = { w: 18, h: 12, d: 18, target: 0.75 };

const times = (k: BallKind, n: number): BallKind[] => Array.from({ length: n }, () => k);

interface Spec {
  name: string;
  balls: BallKind[];
  speed: number;
  build?: number;
  time?: number;
  blocks?: LevelConfig['blocks'];
  pickups?: PickupKind[];
  hint?: string;
}

function flat(sector: number, n: number, s: Spec): LevelDef {
  const out: LevelDef = {
    ...FLAT,
    id: `${sector}-${n}`,
    name: s.name,
    balls: s.balls,
    speed: s.speed,
    build: s.build ?? 17,
    time: s.time ?? 50 + s.balls.length * 10,
    lives: Math.min(6, s.balls.length + 1),
    seed: sector * 1000 + n * 37,
  };
  if (s.blocks) out.blocks = s.blocks;
  if (s.pickups) out.pickups = s.pickups;
  if (s.hint) out.hint = s.hint;
  return out;
}

function core(sector: number, n: number, s: Spec): LevelDef {
  return { ...flat(sector, n, s), ...CUBE, build: s.build ?? 20, time: s.time ?? 90 + s.balls.length * 15, lives: s.balls.length + 2 };
}

export const SECTORS: SectorDef[] = [
  {
    id: 'sunset',
    name: 'Sunset Strip',
    theme: 'sunset',
    blurb: 'Where the grid went dark first. Learn to cut.',
    levels: [
      flat(1, 1, { name: 'First Light', balls: times('ion', 2), speed: 5.4, hint: 'cut' }),
      flat(1, 2, { name: 'Rush Hour', balls: times('ion', 3), speed: 6, hint: 'rotate' }),
      flat(1, 3, { name: 'Boulevard', balls: times('ion', 3), speed: 6.8, pickups: ['shield', 'freeze'], hint: 'pickup' }),
      flat(1, 4, { name: 'Palm Median', balls: times('ion', 3), speed: 6.8, blocks: [[15, 5, 2, 10]], pickups: ['overclock', 'data'], hint: 'greed' }),
      flat(1, 5, { name: 'Redline', balls: ['ion', 'ion', 'surge', 'surge'], speed: 6.8, pickups: ['freeze', 'shield', 'data'], hint: 'surge' }),
      core(1, 6, { name: 'Core Breach: Dusk', balls: times('ion', 2), speed: 4.6, hint: 'volume' }),
    ],
  },
  {
    id: 'harbor',
    name: 'Neon Harbor',
    theme: 'harbor',
    blurb: 'Rain on the docks, and things that vanish in it.',
    levels: [
      flat(2, 1, { name: 'Wet Asphalt', balls: ['ion', 'ion', 'flicker'], speed: 7, pickups: ['shield', 'data'], hint: 'flicker' }),
      flat(2, 2, { name: 'Container Row', balls: ['ion', 'ion', 'flicker', 'flicker'], speed: 7, blocks: [[7, 4, 3, 4], [22, 12, 3, 4]], pickups: ['freeze', 'overclock'] }),
      flat(2, 3, { name: 'Deadweight', balls: ['heavy', 'heavy', 'ion'], speed: 7.4, pickups: ['freeze', 'data', 'shield'], hint: 'heavy' }),
      flat(2, 4, { name: 'Twin Piers', balls: ['heavy', 'flicker', 'flicker', 'ion', 'ion'], speed: 7, blocks: [[10, 0, 2, 7], [20, 13, 2, 7]], pickups: ['life', 'freeze', 'overclock'] }),
      flat(2, 5, { name: 'Undertow', balls: ['surge', 'surge', 'flicker', 'flicker', 'heavy'], speed: 7.2, pickups: ['shield', 'freeze', 'data'] }),
      core(2, 6, { name: 'Core Breach: Tide', balls: ['ion', 'ion', 'flicker'], speed: 4.8, pickups: ['freeze', 'shield'] }),
    ],
  },
  {
    id: 'mainframe',
    name: 'Mainframe',
    theme: 'mainframe',
    blurb: 'The machine has noticed you. It hunts.',
    levels: [
      flat(3, 1, { name: 'Handshake', balls: ['hunter', 'ion', 'ion'], speed: 7, pickups: ['shield', 'data'], hint: 'hunter' }),
      flat(3, 2, { name: 'Bus Lines', balls: ['hunter', 'ion', 'ion', 'ion'], speed: 7, blocks: [[6, 6, 8, 1], [18, 13, 8, 1]], pickups: ['freeze', 'overclock'] }),
      flat(3, 3, { name: 'Fork Bomb', balls: ['splitter', 'splitter', 'splitter'], speed: 7, pickups: ['shield', 'freeze'], hint: 'splitter' }),
      flat(3, 4, { name: 'Four Cores', balls: ['splitter', 'hunter', 'ion', 'ion', 'flicker'], speed: 7, blocks: [[8, 5, 2, 2], [22, 5, 2, 2], [8, 13, 2, 2], [22, 13, 2, 2]], pickups: ['life', 'freeze', 'overclock', 'data'] }),
      flat(3, 5, { name: 'Kernel Panic', balls: ['hunter', 'hunter', 'surge', 'surge', 'splitter'], speed: 7, pickups: ['shield', 'freeze', 'overclock'] }),
      core(3, 6, { name: 'Core Breach: Root', balls: ['ion', 'ion', 'surge', 'hunter'], speed: 4.8, pickups: ['freeze', 'shield', 'overclock'] }),
    ],
  },
  {
    id: 'horizon',
    name: 'Event Horizon',
    theme: 'horizon',
    blurb: 'Past the edge of the map, light itself bends.',
    levels: [
      flat(4, 1, { name: 'Accretion', balls: times('ion', 6), speed: 7.2, pickups: ['freeze', 'data', 'shield'] }),
      flat(4, 2, { name: 'Lensing', balls: ['flicker', 'flicker', 'flicker', 'hunter', 'heavy'], speed: 7.3, blocks: [[14, 8, 4, 4]], pickups: ['freeze', 'overclock', 'life'] }),
      flat(4, 3, { name: 'Tidal Force', balls: ['heavy', 'heavy', 'heavy', 'surge', 'surge', 'surge'], speed: 7.2, pickups: ['shield', 'freeze', 'data'] }),
      flat(4, 4, { name: 'No Return', balls: ['splitter', 'splitter', 'hunter', 'hunter', 'flicker', 'ion'], speed: 7.2, blocks: [[4, 9, 7, 2], [21, 9, 7, 2]], pickups: ['life', 'shield', 'freeze'] }),
      flat(4, 5, { name: 'Singularity', balls: ['ion', 'surge', 'flicker', 'heavy', 'hunter', 'splitter', 'ion'], speed: 7.4, pickups: ['life', 'shield', 'freeze', 'overclock', 'data'] }),
      core(4, 6, { name: 'Core Breach: Zero', balls: ['ion', 'surge', 'flicker', 'hunter', 'ion'], speed: 5, pickups: ['freeze', 'shield', 'overclock', 'life'] }),
    ],
  },
];

export const LEVELS: LevelDef[] = SECTORS.flatMap((s) => s.levels);
export const levelById = (id: string): LevelDef | undefined => LEVELS.find((l) => l.id === id);
export const sectorOf = (id: string): SectorDef => SECTORS.find((s) => s.levels.some((l) => l.id === id)) ?? SECTORS[0]!;

/**
 * Endless: the 1992 rules. One more ball each level, as many lives as balls, no extras.
 * A cube fills up much faster than a board, so there a ball is added every second level: with one
 * per level, even careful play ran out of time from level 8 on (see `npm run balance`).
 */
export function endlessLevel(n: number, volume: boolean, seed: number): LevelDef {
  const balls = times('ion', volume ? Math.min(10, 2 + Math.floor((n - 1) / 2)) : Math.min(16, n + 1));
  const base = volume ? CUBE : FLAT;
  return {
    ...base,
    id: `${volume ? 'v' : 'e'}${n}`,
    name: `Level ${n}`,
    balls,
    speed: volume ? Math.min(6.5, 4.5 + n * 0.12) : 7,
    build: volume ? 20 : 17,
    time: 50 + balls.length * (volume ? 22 : 16),
    lives: balls.length,
    seed: (seed + n * 7919) >>> 0,
  };
}

/** Block layouts for the daily run, each mirrored so that no side is favoured. */
const LAYOUTS: NonNullable<LevelConfig['blocks']>[] = [
  [],
  [],
  [[15, 7, 2, 6]],
  [[8, 9, 5, 2], [19, 9, 5, 2]],
  [[9, 0, 2, 6], [21, 14, 2, 6]],
  [[7, 5, 2, 2], [23, 5, 2, 2], [7, 13, 2, 2], [23, 13, 2, 2]],
  [[0, 9, 6, 2], [26, 9, 6, 2]],
];

/** 2026-12-25 becomes 20261225. The day is the player's own, so it changes at their midnight. */
export const today = (d = new Date()): number => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();

/** The daily run: every player gets the same levels on the same day, mixing everything there is. */
export function dailyLevel(n: number, day: number): LevelDef {
  const rng = new Rng((day * 31 + n * 7919) >>> 0);
  const pool: BallKind[] = ['ion', 'surge', 'flicker', 'heavy', 'hunter', 'splitter'];
  const count = Math.min(12, n + 1);
  // At least a third are plain ions; more than a few heavies would leave no room to cut.
  const balls: BallKind[] = [];
  for (let i = 0; i < count; i++) {
    const k = i % 3 === 0 ? 'ion' : rng.pick(pool);
    balls.push(k === 'heavy' && balls.filter((b) => b === 'heavy').length >= 2 ? 'ion' : k);
  }
  const kinds: PickupKind[] = ['freeze', 'overclock', 'shield', 'data', ...(n % 3 === 0 ? (['life'] as const) : [])];
  const layout = n < 2 ? [] : rng.pick(LAYOUTS);
  const out: LevelDef = {
    ...FLAT,
    id: `d${n}`,
    name: `Level ${n}`,
    balls,
    speed: Math.min(7.6, 6 + n * 0.2),
    build: 17,
    time: 50 + count * 11,
    lives: Math.min(6, count + 1),
    seed: rng.int(2 ** 31),
    pickups: kinds,
  };
  if (layout.length) out.blocks = layout;
  return out;
}
