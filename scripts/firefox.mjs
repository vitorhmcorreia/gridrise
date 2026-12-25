// Does the built game start, draw and cut in Firefox? Headless Firefox has no WebGL on most machines,
// so this opens a window: run it under xvfb-run where there is no screen.
// Usage: npm run build && node scripts/firefox.mjs <out.png>
import { firefox } from 'playwright';
import { preview } from 'vite';
const out = process.argv[2] ?? 'firefox.png';
const server = await preview({ preview: { port: 5197, strictPort: true }, logLevel: 'error' });
const url = 'http://localhost:5197/?debug';
const b = await firefox.launch({ headless: false, firefoxUserPrefs: { 'webgl.force-enabled': true } });
const p = await b.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
p.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
p.on('pageerror', (e) => errors.push(e.message));
await p.goto(url);
await p.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 20000 });
await p.waitForFunction(() => game.phase === 'play', null, { timeout: 60000 });
await p.mouse.move(480, 280);
await p.mouse.click(480, 280);
await p.waitForFunction(() => game.sim.cuts === 1, null, { timeout: 20000 }).catch(() => {});
await p.waitForTimeout(500);
await p.screenshot({ path: out });
const state = await p.evaluate(() => ({ phase: game.phase, cuts: game.sim.cuts, pct: game.sim.pct, triangles: view.gl.info.render.triangles, sound: window.AudioContext ? 'yes' : 'no' }));
if (state.phase !== 'play' || state.cuts !== 1) errors.push('the click did not build a wall');
console.log(state, errors.length ? errors : 'no errors');
await b.close();
await server.close();
process.exit(errors.length ? 1 : 0);
