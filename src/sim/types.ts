export const Cell = { Open: 0, Build: 1, Wall: 2, Fill: 3, Block: 4 } as const;

export type BallKind = 'ion' | 'surge' | 'flicker' | 'heavy' | 'hunter' | 'splitter';
export type PickupKind = 'freeze' | 'overclock' | 'shield' | 'life' | 'data';
export type Axis = 0 | 1 | 2;

export interface Ball {
  id: number;
  kind: BallKind;
  r: number;
  /** Position, in cells. */
  p: [number, number, number];
  /** Velocity, in cells per second. */
  v: [number, number, number];
  /** Base speed along each axis; surge multiplies it by `boost`. */
  speed: number;
  boost: number;
  /** Flicker clock, and whether the ball is currently dark (harmless to unfinished walls). */
  phase: number;
  dark: boolean;
}

export interface CutHalf {
  /** Cell indices, sorted by distance from the origin. */
  cells: number[];
  dist: number[];
  /** Number of cells already converted to Build. */
  grown: number;
  reach: number;
  maxDist: number;
  state: 'growing' | 'done' | 'broken';
  /** Set when a live ball came within a whisker of the growing wall. */
  near: boolean;
}

export interface Cut {
  id: number;
  /** Axis the wall is perpendicular to. */
  normal: Axis;
  origin: [number, number, number];
  halves: CutHalf[];
  age: number;
}

export interface Pickup {
  id: number;
  kind: PickupKind;
  cell: number;
  p: [number, number, number];
  age: number;
  life: number;
}

/** The box around one region, from `lo` up to but not including `hi`. */
export interface Room {
  lo: [number, number, number];
  hi: [number, number, number];
}

export interface LevelConfig {
  w: number;
  h: number;
  d: number;
  balls: BallKind[];
  /** Speed along each axis, cells per second. */
  speed: number;
  /** Wall growth, cells per second per half. */
  build: number;
  time: number;
  lives: number;
  target: number;
  /** Solid obstacles as [x, y, w, h]. Flat arenas only. */
  blocks?: [number, number, number, number][];
  pickups?: PickupKind[];
  /** Seconds between pickup spawns. */
  pickupEvery?: number;
  seed: number;
}

export type SimEvent =
  | { t: 'bounce'; ball: number; kind: BallKind; p: [number, number, number]; axis: Axis; dir: number }
  | { t: 'clack'; p: [number, number, number] }
  | { t: 'cutStart'; normal: Axis; p: [number, number, number] }
  | { t: 'halfDone'; half: number; normal: Axis; cells: number[]; origin: [number, number, number] }
  | { t: 'halfBroken'; half: number; normal: Axis; cells: number[]; p: [number, number, number]; shielded: boolean; ball: number }
  | { t: 'capture'; cells: number[]; gain: number; points: number; mult: number; pct: number; origin: [number, number, number]; normal: Axis }
  | { t: 'isolate'; regions: number; points: number }
  | { t: 'near'; p: [number, number, number]; points: number }
  | { t: 'pickupSpawn'; pickup: Pickup }
  | { t: 'pickupTake'; pickup: Pickup }
  | { t: 'pickupExpire'; pickup: Pickup }
  | { t: 'split'; ball: number; p: [number, number, number] }
  | { t: 'flicker'; ball: number; dark: boolean }
  | { t: 'effectEnd'; effect: 'freeze' | 'overclock' }
  | { t: 'won' }
  | { t: 'lost'; reason: 'lives' | 'time' };

export interface LevelBonus {
  efficiency: number;
  time: number;
  lives: number;
  total: number;
}
