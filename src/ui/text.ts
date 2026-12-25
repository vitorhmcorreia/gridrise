import type { BallKind, PickupKind } from '../sim/types';

export const BALL_INFO: Record<BallKind, [string, string]> = {
  ion: ['Ion', 'Flies straight and bounces true.'],
  surge: ['Surge', 'Speeds up with every bounce. Long open flights calm it down.'],
  flicker: ['Flicker', 'Blinks out. While it is dark it passes through unfinished walls.'],
  heavy: ['Heavy', 'Slow, but twice as wide. Leave it more room than you think.'],
  hunter: ['Hunter', 'Turns towards any wall you are building. Bait it, then cut elsewhere.'],
  splitter: ['Splitter', 'Breaks a wall and becomes two ions.'],
};
export const PICKUP_INFO: Record<PickupKind, [string, string]> = {
  freeze: ['Freeze', 'Balls slow to a crawl for 5 seconds.'],
  overclock: ['Overclock', 'Walls build twice as fast for 9 seconds.'],
  shield: ['Shield', 'The next broken wall costs no life.'],
  life: ['Life', 'One extra life.'],
  data: ['Data core', '2,500 points.'],
};
export const HINTS: Record<string, (touch: boolean) => [string, string]> = {
  pickup: () => ['Build around it', 'Pickups are yours when the ground under them turns into city. They fade after 14 seconds.'],
  greed: () => ['Build up, then go big', 'A capture of 6% or more raises your multiplier, and big ones raise it faster. A broken wall resets it. The level ends when you reach the goal, so make the last cut huge.'],
  slick: () => ['Slick ground', 'Balls race across the wet lanes. Cut there when they have just left.'],
  gate: () => ['Firewall', 'It switches on and off. While it is lit, balls bounce off it and your walls crawl through it. Cut across it when it is dark.'],
  well: () => ['Gravity well', 'It bends the path of every ball. Capture the ground under it to put it out for 1,500 points or more.'],
  surge: () => ['Surge', BALL_INFO.surge[1]],
  flicker: () => ['Flicker', BALL_INFO.flicker[1]],
  heavy: () => ['Heavy', BALL_INFO.heavy[1]],
  hunter: () => ['Hunter', BALL_INFO.hunter[1]],
  splitter: () => ['Splitter', BALL_INFO.splitter[1]],
  volume: (t) => ['Core breach', `The grid gains a dimension. ${t ? 'Tap TURN' : 'Right-click or press Space'} to switch between three cutting directions, and ${t ? 'use the arrows' : 'scroll, or press A and D,'} to look around. Here a cut is one sheet: if a ball touches any part of it, all of it breaks.`],
};
