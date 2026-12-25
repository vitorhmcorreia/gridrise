import { Color } from 'three';
import type { BallKind, PickupKind } from '../sim/types';
import type { ThemeId } from '../sim/levels';

const c = (hex: string) => new Color(hex);

export interface Theme {
  id: ThemeId;
  skyTop: Color;
  skyMid: Color;
  skyLow: Color;
  sunHot: Color;
  sunCool: Color;
  grid: Color;
  floor: Color;
  rim: Color;
  wall: Color;
  building: Color;
  windows: [Color, Color, Color];
  fog: Color;
}

export const THEMES: Record<ThemeId, Theme> = {
  sunset: {
    id: 'sunset',
    skyTop: c('#07021c'),
    skyMid: c('#3a0a5e'),
    skyLow: c('#ff3d81'),
    sunHot: c('#ffe35c'),
    sunCool: c('#ff2079'),
    grid: c('#7a3cff'),
    floor: c('#0a0520'),
    rim: c('#ff3d9a'),
    wall: c('#ff5fb0'),
    building: c('#1a0c3a'),
    windows: [c('#ffb347'), c('#ff4fa3'), c('#6fe3ff')],
    fog: c('#4a0d5c'),
  },
  harbor: {
    id: 'harbor',
    skyTop: c('#010812'),
    skyMid: c('#062338'),
    skyLow: c('#0c6c86'),
    sunHot: c('#c8fbff'),
    sunCool: c('#2ab8d8'),
    grid: c('#1d7fd1'),
    floor: c('#030d18'),
    rim: c('#23e6ff'),
    wall: c('#4fd8ff'),
    building: c('#07202f'),
    windows: [c('#ffd08a'), c('#35e8ff'), c('#ff3fa4')],
    fog: c('#06344a'),
  },
  mainframe: {
    id: 'mainframe',
    skyTop: c('#010a08'),
    skyMid: c('#03241d'),
    skyLow: c('#0b7a55'),
    sunHot: c('#d9ffe9'),
    sunCool: c('#1be08c'),
    grid: c('#14a876'),
    floor: c('#020f0c'),
    rim: c('#3dffb0'),
    wall: c('#6dffc4'),
    building: c('#062419'),
    windows: [c('#58ffb0'), c('#c5ff5a'), c('#3fd7ff')],
    fog: c('#043a2a'),
  },
  horizon: {
    id: 'horizon',
    skyTop: c('#020208'),
    skyMid: c('#0d0822'),
    skyLow: c('#3a1a5a'),
    sunHot: c('#fff0c9'),
    sunCool: c('#ff8a2a'),
    grid: c('#5a55d8'),
    floor: c('#07060f'),
    rim: c('#ffb14a'),
    wall: c('#ffc879'),
    building: c('#15122c'),
    windows: [c('#ffc46b'), c('#9f8bff'), c('#ff6f5c')],
    fog: c('#1c1038'),
  },
};

/** Halves of a growing wall: a nod to the red and blue of the original. */
export const HALF_COLORS = [c('#12dcff'), c('#ff2f9e')] as const;
export const DANGER = c('#ff2b3a');

/** Every ball type has its own colour and its own shape, so colour is never the only cue. */
export const BALL_COLORS: Record<BallKind, Color> = {
  ion: c('#ff4b4b'),
  surge: c('#ffe04a'),
  flicker: c('#b48cff'),
  heavy: c('#ff8a2b'),
  hunter: c('#ff1f6b'),
  splitter: c('#5dff7a'),
};
export const PICKUP_COLORS: Record<PickupKind, Color> = {
  freeze: c('#8fe8ff'),
  overclock: c('#ffd84a'),
  shield: c('#5b9bff'),
  life: c('#ff5f8f'),
  data: c('#7dffb0'),
};
