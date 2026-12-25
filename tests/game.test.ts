// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Audio } from '../src/audio/engine';
import { Game } from '../src/game/game';
import { Save } from '../src/game/save';
import type { View } from '../src/render/view';
import { levelById } from '../src/sim/levels';
import { Sim } from '../src/sim/sim';
import { Cell } from '../src/sim/types';

/** Everything the game asks of the picture, without a graphics card. */
function fakeView() {
  const canvas = document.createElement('canvas');
  const v: Record<string, unknown> = { gl: { domElement: canvas }, turned: false, yawTo: 0, pick: (x: number, y: number) => [Math.floor(x), Math.floor(y), 0], project: () => [100, 100], pan: () => 0, facing: () => 1 };
  for (const k of ['load', 'replay', 'setShot', 'setSafe', 'setPointer', 'onEvent', 'beforeStep', 'render', 'applySettings']) v[k] = vi.fn();
  return v as unknown as View;
}
const heard: string[] = [];
function fakeAudio() {
  const engine = new Proxy({}, { get: (_, k) => () => void heard.push(String(k)) });
  return { engine, beat: 0, intensity: 0, unlock() {}, song() {}, setVolumes: vi.fn() } as unknown as Audio;
}

let game: Game;
const run = (seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) game.frame(1 / 60);
};
/** Start a level with every ball parked in the far corner, moving gently. */
const begin = (id = '1-2') => {
  game.start({ kind: 'level', n: 1, seed: 1, score: 0 }, levelById(id)!);
  run(2.2);
  expect(game.phase).toBe('play');
};
const park = (sim: Sim) => sim.balls.forEach((b, i) => ((b.p = [sim.w - 2 - i * 1.5, 2 + i * 2, 0.5]), (b.v = [0.01, 0.01, 0])));

beforeEach(() => {
  localStorage.clear();
  heard.length = 0;
  document.body.replaceChildren();
  Element.prototype.animate ??= (() => ({})) as never;
  const save = new Save();
  save.data.hints = ['coach', 'broke', 'pickup', 'greed', 'surge', 'volume'];
  game = new Game(fakeView(), save, document.body, fakeAudio());
  game.toTitle();
});

describe('game flow', () => {
  it('survives a cut that starts and wins within a single frame', () => {
    begin();
    const { sim } = game;
    // Leave a gap of one cell in an otherwise finished wall, with the fastest building there is.
    for (let y = 0; y < sim.h; y++) if (y !== 10) sim.cells[sim.idx(24, y, 0)] = Cell.Wall;
    park(sim);
    sim.overclock = 9;
    expect(sim.startCut(0, 24, 10, 0)).toBeNull();
    game.frame(0.05);
    expect(sim.status).toBe('won');
    expect(sim.cut).toBeNull();
    expect(game.phase).toBe('ending');
    expect(heard).toContain('won');
    run(3);
    expect(game.phase).toBe('result');
    expect(game.save.data.levels['1-2']?.medals).toBeGreaterThan(0);
  });

  it('hears a core cut that starts and breaks within a single frame', () => {
    begin('1-6');
    const { sim } = game;
    const { lives } = sim;
    sim.balls.length = 1;
    const b = sim.balls[0]!;
    b.p = [9.5 - 0.98, 6.5, 9.5];
    b.v = [9, 0.01, 0.01];
    expect(sim.startCut(0, 9, 6, 9)).toBeNull();
    game.frame(0.05);
    expect(sim.lives).toBe(lives - 1);
    expect(heard).toContain('broken');
  });

  it('gives control back quickly after a retry, and shows no card', () => {
    begin();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
    expect(game.phase).toBe('intro');
    run(0.4);
    expect(game.phase).toBe('play');
  });

  it('uses a click made just before the last wall finished', () => {
    begin();
    const { sim } = game;
    park(sim);
    sim.startCut(0, 3, 10, 0);
    let guard = 0;
    while (sim.cut && sim.cut.halves.some((h) => h.maxDist - h.reach > 0.5) && guard++ < 200) game.frame(1 / 60);
    expect(sim.cut).not.toBeNull();
    const canvas = game.view.gl.domElement;
    canvas.dispatchEvent(new PointerEvent('pointerdown', { clientX: 8, clientY: 10, button: 0, pointerType: 'mouse' }));
    run(0.2);
    expect(sim.cuts).toBe(2);
  });

  it('stops the clock while paused and eases back in', () => {
    begin();
    const left = () => game.sim.timeLeft;
    game.pause();
    const a = left();
    run(1);
    expect(left()).toBe(a);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
    run(0.4);
    expect(a - left()).toBeLessThan(0.1);
    run(1);
    expect(a - left()).toBeGreaterThan(0.4);
  });

  it('M mutes without losing the volume settings', () => {
    game.settings({ music: 0.2, sfx: 0.3 });
    const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyM' }));
    press();
    expect(game.audio.setVolumes).toHaveBeenLastCalledWith(0, 0);
    press();
    expect(game.audio.setVolumes).toHaveBeenLastCalledWith(0.2, 0.3);
    expect(game.save.data.settings).toMatchObject({ music: 0.2, sfx: 0.3 });
  });
});

describe('runs', () => {
  // A run picks its seed at random. Here it must be the same each time, or balls sometimes break the wall.
  beforeEach(() => void vi.spyOn(Math, 'random').mockReturnValue(0.25));
  afterEach(() => void vi.restoreAllMocks());
  const win = () => {
    run(2.2);
    if (game.phase === 'intro') run(1);
    game.sim.score = 1000;
    game.sim.status = 'won';
    game.sim.events.push({ t: 'won' });
    run(2.5);
    expect(game.phase).toBe('result');
  };
  it('continue where they were left, even after the page is closed', () => {
    game.startRun('flat');
    win();
    expect(new Save().data.runs.flat).toMatchObject({ n: 2 });
    game.toTitle();
    game.startRun('flat');
    expect(game.level.name).toBe('Level 2');
  });
  it('continue from the very moment they were left, so quitting saves nobody', () => {
    game.startRun('flat');
    run(2.2);
    game.sim.startCut(0, 2, 10, 0);
    run(2);
    const { lives, timeLeft, pct } = game.sim;
    window.dispatchEvent(new Event('blur'));
    expect(game.phase).toBe('paused');
    game.toTitle();
    window.dispatchEvent(new Event('focus'));
    const again = new Game(fakeView(), new Save(), document.body, fakeAudio());
    again.toTitle();
    again.startRun('flat');
    expect([again.sim.lives, again.sim.timeLeft, again.sim.pct]).toEqual([lives, timeLeft, pct]);
    expect(pct).toBeGreaterThan(0);
  });
  it('are over the moment they are lost, even if the page closes before the result', () => {
    game.startRun('flat');
    win();
    game.startRun('flat');
    run(2.2);
    if (game.phase === 'intro') run(1);
    game.sim.score = 500;
    game.sim.status = 'lost';
    game.sim.events.push({ t: 'lost', reason: 'lives' });
    game.frame(1 / 60);
    expect(game.phase).toBe('ending');
    const { runs, top } = new Save().data;
    expect(runs.flat).toBeUndefined();
    expect(top.flat).toHaveLength(1);
    expect(top.flat[0]!.score).toBeGreaterThan(1500);
    run(3);
    expect(game.phase).toBe('result');
    expect(new Save().data.top.flat).toHaveLength(1);
  });
  it('need R twice to be thrown away, and still keep their points', () => {
    game.startRun('flat');
    win();
    const { score } = game.save.data.runs.flat!;
    game.startRun('flat');
    run(2.2);
    const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
    press();
    expect(game.level.name).toBe('Level 2');
    press();
    expect(game.level.name).toBe('Level 1');
    expect(game.save.data.top.flat[0]?.score).toBe(score);
  });
});

describe('interruptions', () => {
  it('a level whose window lost focus during the card waits', () => {
    game.start({ kind: 'level', n: 1, seed: 1, score: 0 }, levelById('1-2')!);
    run(0.4);
    window.dispatchEvent(new Event('blur'));
    run(3);
    expect(game.phase).toBe('paused');
    window.dispatchEvent(new Event('focus'));
  });
  it('R tries again from the pause menu, and keeps the score on screen', () => {
    const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
    begin();
    game.pause();
    press();
    expect(game.phase).toBe('intro');
    expect(document.querySelector('.hud')!.classList.contains('on')).toBe(true);
  });
  it('nothing resumes while the graphics card is gone', () => {
    begin();
    game.pause();
    game.frozen = true;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
    expect(game.phase).toBe('paused');
  });
});

describe('coach', () => {
  it('says what a broken wall costs, in place of its own line', () => {
    game.save.data.hints = [];
    game.start({ kind: 'level', n: 1, seed: 1, score: 0 }, levelById('1-1')!);
    run(2.2);
    const { sim } = game;
    sim.balls.length = 1;
    Object.assign(sim.balls[0]!, { p: [sim.w / 2 + 0.5, 3, 0.5], v: [0.01, 0.01, 0] });
    sim.startCut(0, sim.w >> 1, 10, 0);
    run(1);
    expect(sim.hits).toBe(1);
    expect(document.querySelector('.coach')!.textContent).toContain('costs a life');
  });
  it('slows time until the first wall, points at a safe spot, then goes away for good', () => {
    game.save.data.hints = [];
    game.start({ kind: 'level', n: 1, seed: 1, score: 0 }, levelById('1-1')!);
    run(2.2);
    const before = game.sim.elapsed;
    run(1);
    expect(game.sim.elapsed - before).toBeLessThan(0.4);
    const { mark } = vi.mocked(game.view.render).mock.lastCall!.at(5) ? { mark: vi.mocked(game.view.render).mock.lastCall!.at(5) as { normal: 0; cell: [number, number, number] } } : { mark: null };
    expect(mark).not.toBeNull();
    expect(game.sim.startCut(mark!.normal, ...mark!.cell)).toBeNull();
    run(28);
    expect(game.sim.hits).toBe(0);
    expect(game.save.data.hints).toContain('coach');
  });
});
