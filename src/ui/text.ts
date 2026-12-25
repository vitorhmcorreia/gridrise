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
  cut: (t) => ['Cut the grid', `${t ? 'Drag to aim, let go to build.' : 'Click to build a wall.'} It grows both ways from where you aim. Ground with no ball on it turns into city. Raise 75% to clear the level.`],
  rotate: (t) => ['Turn the wall', `${t ? 'Tap TURN, or tap with a second finger,' : 'Right-click or press Space'} to turn the wall. If a ball touches a half before it locks, that half breaks and you lose a life.`],
  pickup: () => ['Build around it', 'Pickups are yours when the ground under them turns into city. They fade after 14 seconds.'],
  greed: () => ['Be greedy at the end', 'The level ends the moment you pass 75%. Everything above 80% pays a bonus, and above 90% it pays far more. Make the last cut a big one.'],
  surge: () => ['Surge', BALL_INFO.surge[1]],
  flicker: () => ['Flicker', BALL_INFO.flicker[1]],
  heavy: () => ['Heavy', BALL_INFO.heavy[1]],
  hunter: () => ['Hunter', BALL_INFO.hunter[1]],
  splitter: () => ['Splitter', BALL_INFO.splitter[1]],
  volume: (t) => ['Core breach', `The grid gains a dimension. ${t ? 'Tap TURN' : 'Right-click or press Space'} to switch between three cutting directions. ${t ? 'Use the arrows' : 'Scroll, or press A and D,'} to look around. Lines show which side of the cut each ball is on, and how far away.`],
};
