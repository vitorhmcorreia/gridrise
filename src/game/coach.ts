import { Bot } from '../sim/bot';
import type { Sim } from '../sim/sim';
import type { Axis, SimEvent } from '../sim/types';

export interface Mark {
  normal: Axis;
  cell: [number, number, number];
}
type Step = 'cut' | 'capture' | 'turn' | 'done';

/**
 * Teaches the first level while it is being played, instead of explaining it beforehand. Until the
 * first wall is built, time runs slowly and a marker shows a spot that is safe right now.
 */
export class Coach {
  step: Step = 'cut';
  mark: Mark | null = null;
  text = '';
  private left = 0;
  private look = 0;
  private bot = new Bot(11, { tries: 26, jitter: 0, delay: 0.25, greed: 0, margin: 2 });

  constructor(private touch: boolean) {
    this.say(touch ? 'Tap the marker to build a wall.' : 'Click the marker to build a wall.', Infinity);
  }

  /** Part of normal speed at which the game should run. */
  get pace(): number {
    return this.step === 'cut' ? 0.3 : 1;
  }

  /** Something more pressing than the current lesson. */
  tell(text: string, seconds: number): void {
    if (this.step !== 'cut') this.say(text, seconds);
  }
  private say(text: string, seconds: number): void {
    this.text = text;
    this.left = seconds;
  }

  onEvent(e: SimEvent): void {
    if (e.t === 'cutStart' && this.step === 'cut') {
      this.step = 'capture';
      this.mark = null;
      this.say('It grows both ways. Keep the balls off it until it locks.', 6);
    } else if (e.t === 'capture' && this.step === 'capture') {
      this.step = 'turn';
      this.say('No ball in there, so it became city. Reach the goal to clear the level.', 5);
    }
  }
  turned(): void {
    if (this.step === 'cut') {
      this.mark = null;
      this.look = 0;
    }
    if (this.step === 'turn') {
      this.step = 'done';
      this.say('', 0);
    }
  }

  update(dt: number, sim: Sim, normal: Axis): void {
    if (this.step === 'cut') {
      this.look -= dt;
      if (this.look <= 0 && !sim.cut) {
        this.look = 0.6;
        const a = this.bot.choose(sim);
        // The first lesson is only about building, so keep to the direction that is already set.
        if (a && a.normal === normal) this.mark = { normal: a.normal, cell: [a.x, a.y, a.z] };
      }
      if (this.mark && sim.canCut(...this.mark.cell)) this.mark = null;
      return;
    }
    if (this.left <= 0) return;
    this.left -= dt;
    if (this.left > 0) return;
    if (this.step === 'turn' && !this.text.startsWith('T') && !this.text.startsWith('R')) this.say(this.touch ? 'Tap TURN to build the other way.' : 'Right-click or press Space to turn the wall.', 12);
    else this.text = '';
  }
}
