import '@fontsource/chakra-petch/latin-500.css';
import '@fontsource/chakra-petch/latin-700.css';
import '@fontsource/chakra-petch/latin-700-italic.css';
import '@fontsource/share-tech-mono/latin-400.css';
import './ui/style.css';
import { Game } from './game/game';
import { Save } from './game/save';
import { View } from './render/view';
import { h } from './ui/dom';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const root = document.querySelector<HTMLElement>('#ui')!;

function fail(title: string, text: string): void {
  root.replaceChildren(h('div', { class: 'screen on s-pause' }, h('div', { class: 'panel' }, h('h2', {}, title), h('p', {}, text))));
}

function boot(): void {
  let view: View;
  try {
    view = new View(canvas);
  } catch {
    fail('No WebGL 2', 'GRIDRISE draws with WebGL 2, and this browser has it switched off or does not support it. Try a current version of Chrome, Edge, Firefox or Safari.');
    return;
  }
  const save = new Save();
  view.governor.restore(save.data.auto);
  const game = new Game(view, save, root);
  game.toTitle();

  let last = performance.now();
  let lost = false;
  const loop = (now: number) => {
    requestAnimationFrame(loop);
    const ms = now - last;
    last = now;
    if (lost || document.hidden) return;
    game.frame(ms / 1000);
    if (view.settings.quality !== 'auto' || game.phase === 'paused' || game.phase === 'intro') return;
    if (!view.governor.sample(ms, game.phase === 'attract' || game.phase === 'result')) return;
    view.resize();
    save.data.auto = { mp: view.governor.mp, samples: view.governor.samples };
    save.write();
  };
  requestAnimationFrame(loop);
  window.addEventListener('resize', () => {
    view.resize();
    game.fit();
  });
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    lost = true;
    game.pause();
    game.frozen = true;
    game.ui.waiting(true);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    game.frozen = false;
    game.ui.waiting(false);
    view.restore();
  });
  if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { game, view });
}
boot();
