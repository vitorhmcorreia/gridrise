import type { Engine } from '../audio/engine';
import type { View } from '../render/view';
import type { Sim } from '../sim/sim';
import type { SimEvent } from '../sim/types';
import { fmt } from '../ui/dom';
import { PICKUP_INFO } from '../ui/text';
import type { Ui } from '../ui/ui';

export interface Stage {
  view: View;
  ui: Ui;
  sfx: Engine | null;
  sim: Sim;
  /** This frame also ends the level, so the smaller messages should keep quiet. */
  last: boolean;
}

/** What each event sounds like and says on screen. It decides nothing about the game. */
export function cue(e: SimEvent, { view, ui, sfx, sim, last }: Stage): void {
  const pop = (p: readonly number[], text: string, cls = '') => {
    if (!last) ui.pop(...view.project(p), text, cls);
  };
  switch (e.t) {
    case 'bounce':
      sfx?.bounce(e.kind, view.pan(e.p), e.p[1] / sim.h);
      break;
    case 'clack':
      sfx?.clack(view.pan(e.p));
      break;
    case 'cutStart':
      sfx?.cutStart(view.pan(e.p), e.reach / (sim.cfg.build * (sim.overclock > 0 ? 2 : 1)));
      break;
    case 'halfDone':
      if (!sim.cut) sfx?.cutStop();
      sfx?.lock(view.pan(sim.xyz(e.cells[e.cells.length - 1]!)));
      break;
    case 'halfBroken':
      if (!sim.cut) sfx?.cutStop();
      sfx?.broken(view.pan(e.p), e.shielded);
      ui.pop(...view.project(e.p), e.shielded ? 'Shield held' : 'Broken', e.shielded ? 'good' : 'bad');
      break;
    case 'capture': {
      sfx?.cutStop();
      sfx?.capture(e.gain, e.mult);
      const c = [0, 0, 0];
      for (const i of e.cells) sim.xyz(i).forEach((v, k) => (c[k]! += (v + 0.5) / e.cells.length));
      pop(c, `+${fmt(e.points)}`, e.gain > 0.2 ? 'huge' : e.gain > 0.08 ? 'mid' : '');
      if (e.gain > 0.25 && !last) ui.banner(`${Math.round(e.gain * 100)}% in one cut`);
      break;
    }
    case 'isolate':
      sfx?.isolate();
      if (!last) ui.banner(`Isolated +${fmt(e.points)}`, 'cool');
      break;
    case 'near':
      sfx?.near();
      pop(e.p, `Close call +${fmt(e.points)}`, 'gold');
      break;
    case 'pickupSpawn':
      sfx?.pickupSpawn();
      break;
    case 'pickupTake':
      sfx?.pickup(e.pickup.kind);
      pop(e.pickup.p, PICKUP_INFO[e.pickup.kind][0], 'good');
      break;
    case 'wellOut':
      sfx?.pickup('data');
      pop(e.p, `Well sealed +${fmt(e.points)}`, 'gold');
      break;
    case 'gate':
      sfx?.gate(e.lit);
      break;
    case 'split':
      pop(e.p, 'Split', 'bad');
      break;
    default:
  }
}
