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

type Rect = [number, number, number, number];
interface Spec extends Partial<Pick<LevelConfig, 'target' | 'overload' | 'build' | 'time' | 'blocks' | 'slick' | 'gates' | 'wells' | 'pickups'>> {
  name: string;
  balls: BallKind[];
  speed: number;
  /** Set by hand: more balls must not simply mean more lives. */
  lives: number;
  size?: number[];
  hint?: string;
}

/** Seconds on the clock: a base and an amount per ball, tighter in each sector. */
const CLOCK = {
  flat: [[40, 8], [34, 7], [34, 6], [28, 6]],
  core: [[75, 12], [60, 11], [55, 10], [50, 10]],
} as const;
const clock = (kind: 'flat' | 'core', sector: number, balls: number) => CLOCK[kind][sector - 1]![0] + CLOCK[kind][sector - 1]![1] * balls;

function flat(sector: number, n: number, { size, ...s }: Spec): LevelDef {
  return { ...FLAT, ...(size ? { w: size[0]!, h: size[1]! } : {}), build: 17, time: clock('flat', sector, s.balls.length), seed: sector * 1000 + n * 37, id: `${sector}-${n}`, ...s };
}

function core(sector: number, n: number, { size, ...s }: Spec): LevelDef {
  return { ...CUBE, ...(size ? { w: size[0]!, h: size[1]!, d: size[2]! } : {}), build: 20, time: clock('core', sector, s.balls.length), seed: sector * 1000 + n * 37, id: `${sector}-${n}`, ...s };
}

/** The same rectangle in all four quarters of an arena. */
const corners = (w: number, h: number, x: number, y: number, bw: number, bh: number): Rect[] => [
  [x, y, bw, bh],
  [w - x - bw, y, bw, bh],
  [x, h - y - bh, bw, bh],
  [w - x - bw, h - y - bh, bw, bh],
];

/**
 * Each sector adds one thing to the board itself, apart from its new balls. Sunset plays with the
 * shape of the arena, Harbor with slick lanes, Mainframe with firewalls that switch on and off, and
 * Horizon with gravity. `npm run balance` prints how hard each level is for three kinds of player.
 */
export const SECTORS: SectorDef[] = [
  {
    id: 'sunset',
    name: 'Sunset Strip',
    theme: 'sunset',
    blurb: 'Where the grid went dark first. Learn to cut.',
    levels: [
      flat(1, 1, { name: 'First Light', size: [28, 18], balls: times('ion', 2), speed: 5.2, lives: 4 }),
      flat(1, 2, { name: 'Rush Hour', balls: times('ion', 3), speed: 5.6, lives: 5 }),
      flat(1, 3, { name: 'Boulevard', size: [40, 15], balls: times('ion', 3), speed: 6.6, lives: 4, pickups: ['shield', 'freeze'], hint: 'pickup' }),
      flat(1, 4, { name: 'Roundabout', balls: times('ion', 4), speed: 6, lives: 5, blocks: [[12, 7, 8, 6]], pickups: ['overclock', 'data'], hint: 'greed' }),
      flat(1, 5, { name: 'Redline', size: [24, 20], balls: ['ion', 'ion', 'surge', 'surge'], speed: 6.6, lives: 5, pickups: ['freeze', 'shield', 'data'], hint: 'surge' }),
      core(1, 6, { name: 'Core Breach: Dusk', balls: times('ion', 2), speed: 4.6, lives: 3, hint: 'volume' }),
    ],
  },
  {
    id: 'harbor',
    name: 'Neon Harbor',
    theme: 'harbor',
    blurb: 'Wet ground is fast ground, and some things vanish in the rain.',
    levels: [
      flat(2, 1, { name: 'Wet Asphalt', balls: times('ion', 4), speed: 5.8, lives: 6, slick: [[11, 0, 10, 20]], pickups: ['shield', 'data'], hint: 'slick' }),
      flat(2, 2, { name: 'Container Row', balls: ['ion', 'ion', 'flicker', 'flicker'], speed: 6.8, lives: 4, blocks: corners(32, 20, 6, 4, 4, 3), pickups: ['freeze', 'overclock'], hint: 'flicker' }),
      flat(2, 3, { name: 'Deadweight', size: [36, 18], balls: ['heavy', 'heavy', 'ion', 'ion'], speed: 7, lives: 5, slick: [[0, 0, 36, 4], [0, 14, 36, 4]], pickups: ['freeze', 'data', 'shield'], hint: 'heavy' }),
      flat(2, 4, { name: 'Twin Piers', balls: ['heavy', 'flicker', 'flicker', 'ion', 'ion'], speed: 6.8, lives: 5, blocks: [[10, 0, 2, 7], [20, 13, 2, 7]], slick: [[12, 0, 8, 20]], pickups: ['life', 'freeze', 'overclock'] }),
      flat(2, 5, { name: 'Undertow', size: [26, 22], target: 0.8, balls: ['surge', 'surge', 'flicker', 'flicker', 'heavy'], speed: 6.8, lives: 6, slick: [[8, 7, 10, 8]], pickups: ['shield', 'freeze', 'data'] }),
      core(2, 6, { name: 'Core Breach: Tide', size: [24, 8, 18], balls: ['ion', 'ion', 'flicker'], speed: 5, lives: 3, pickups: ['freeze', 'shield'] }),
    ],
  },
  {
    id: 'mainframe',
    name: 'Mainframe',
    theme: 'mainframe',
    blurb: 'Firewalls open and close. The machine has noticed you.',
    levels: [
      flat(3, 1, { name: 'Handshake', balls: times('ion', 5), speed: 6.6, lives: 7, gates: [{ r: [15, 0, 2, 20], on: 5, off: 2.5 }], pickups: ['shield', 'data'], hint: 'gate' }),
      flat(3, 2, { name: 'Bus Lines', size: [36, 18], balls: ['hunter', 'ion', 'ion', 'ion'], speed: 7, lives: 4, blocks: [[6, 5, 10, 1], [20, 12, 10, 1]], pickups: ['freeze', 'overclock'], hint: 'hunter' }),
      flat(3, 3, { name: 'Fork Bomb', balls: ['splitter', 'splitter', 'splitter', 'ion'], speed: 7, lives: 4, gates: [{ r: [0, 9, 32, 2], on: 4, off: 3 }], pickups: ['shield', 'freeze'], hint: 'splitter' }),
      flat(3, 4, { name: 'Four Cores', balls: ['splitter', 'hunter', 'ion', 'ion', 'flicker'], speed: 7.2, lives: 4, blocks: corners(32, 20, 9, 5, 2, 2), gates: [{ r: [11, 5, 10, 2], on: 4, off: 4 }, { r: [11, 13, 10, 2], on: 4, off: 4, shift: 4 }], pickups: ['life', 'freeze', 'overclock', 'data'] }),
      flat(3, 5, { name: 'Kernel Panic', size: [30, 22], target: 0.8, balls: ['hunter', 'hunter', 'surge', 'surge', 'splitter'], speed: 7, lives: 5, gates: [{ r: [9, 0, 2, 22], on: 3, off: 3 }, { r: [19, 0, 2, 22], on: 3, off: 3, shift: 3 }], pickups: ['shield', 'freeze', 'overclock'] }),
      core(3, 6, { name: 'Core Breach: Root', size: [12, 20, 12], balls: ['ion', 'ion', 'surge', 'hunter'], speed: 4.8, lives: 6, pickups: ['freeze', 'shield', 'overclock'] }),
    ],
  },
  {
    id: 'horizon',
    name: 'Event Horizon',
    theme: 'horizon',
    blurb: 'Past the edge of the map, paths bend. So does light.',
    levels: [
      flat(4, 1, { name: 'Accretion', balls: times('ion', 5), speed: 7, lives: 5, wells: [[16, 10, 0.5]], pickups: ['freeze', 'data', 'shield'], hint: 'well' }),
      flat(4, 2, { name: 'Lensing', balls: ['flicker', 'flicker', 'flicker', 'hunter', 'heavy'], speed: 7.3, lives: 4, blocks: [[14, 7, 4, 6]], wells: [[7, 10, 0.5]], pickups: ['freeze', 'overclock', 'life'] }),
      flat(4, 3, { name: 'Tidal Force', size: [40, 18], balls: ['heavy', 'heavy', 'surge', 'surge', 'surge'], speed: 7.4, lives: 4, wells: [[9, 9, 0.5], [31, 9, 0.5]], pickups: ['shield', 'freeze', 'data'] }),
      flat(4, 4, { name: 'No Return', balls: ['splitter', 'splitter', 'hunter', 'hunter', 'flicker', 'ion'], speed: 7, lives: 5, blocks: [[4, 9, 7, 2], [21, 9, 7, 2]], gates: [{ r: [11, 9, 10, 2], on: 4, off: 3 }], pickups: ['life', 'shield', 'freeze'] }),
      flat(4, 5, { name: 'Singularity', size: [36, 22], target: 0.8, balls: ['ion', 'ion', 'surge', 'flicker', 'heavy', 'hunter', 'splitter'], speed: 7.2, lives: 8, wells: [[18, 11, 0.5]], slick: [[0, 0, 6, 22], [30, 0, 6, 22]], pickups: ['life', 'shield', 'freeze', 'overclock', 'data'] }),
      core(4, 6, { name: 'Core Breach: Zero', size: [18, 14, 18], balls: ['ion', 'ion', 'surge', 'flicker', 'hunter', 'splitter'], speed: 5.8, lives: 6, wells: [[9, 7, 9]], pickups: ['freeze', 'shield', 'overclock', 'life'] }),
    ],
  },
];

export const LEVELS: LevelDef[] = SECTORS.flatMap((s) => s.levels);
export const levelById = (id: string): LevelDef | undefined => LEVELS.find((l) => l.id === id);
export const sectorOf = (id: string): SectorDef => SECTORS.find((s) => s.levels.some((l) => l.id === id)) ?? SECTORS[0]!;

/**
 * Endless: the 1992 rules. One more ball each level, as many lives as balls, no extras. A cube fills up
 * much faster than a board, so there a ball is added every second level. A crowded arena leaves no safe
 * gaps, and waiting for one is dull, so the number of balls stops early. From there on everything gets
 * faster, walls included, and lives get scarcer. Walls that stayed slow would close the gaps again. In a
 * cube that bonus counts double for walls: each is a whole sheet, and balls there also gain speed with `n`.
 */
export function endlessLevel(n: number, volume: boolean, seed: number): LevelDef {
  const want = volume ? 2 + Math.floor((n - 1) / 2) : n + 1;
  const count = Math.min(volume ? 5 : 10, want);
  const beyond = want - count;
  const rush = Math.min(0.7, beyond * 0.05);
  return {
    ...(volume ? CUBE : FLAT),
    id: `${volume ? 'v' : 'e'}${n}`,
    name: `Level ${n}`,
    balls: times('ion', count),
    speed: (volume ? Math.min(6, 4.5 + n * 0.1) : 7) * (1 + rush),
    build: volume ? 20 * (1 + rush * 2) : 17 * (1 + rush),
    time: 50 + count * (volume ? 26 : 15),
    lives: Math.max(3, count - beyond),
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
  const twist = n < 3 || layout.length ? 'none' : rng.pick(['none', 'slick', 'gate', 'well'] as const);
  const out: LevelDef = {
    ...FLAT,
    id: `d${n}`,
    name: `Level ${n}`,
    balls,
    speed: Math.min(7.6, 6 + n * 0.2),
    build: 17,
    time: 45 + count * 9,
    lives: Math.min(6, 3 + Math.floor(count / 3)),
    seed: rng.int(2 ** 31),
    pickups: kinds,
  };
  if (layout.length) out.blocks = layout;
  if (twist === 'slick') out.slick = [[11, 0, 10, 20]];
  if (twist === 'gate') out.gates = [{ r: [15, 0, 2, 20], on: 4, off: 3 }];
  if (twist === 'well') out.wells = [[16, 10, 0.5]];
  return out;
}
