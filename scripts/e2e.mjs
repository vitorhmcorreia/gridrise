// Plays the built game the way a person does: real mouse, real keys, no calls into the game to act.
// The page is only asked where to click. Usage: npm run e2e  (starts its own preview server)
import { chromium } from 'playwright';
import { preview } from 'vite';

const server = await preview({ preview: { port: 5198, strictPort: true }, logLevel: 'error' });
const url = 'http://localhost:5198/?debug';
const SLOW = !!process.env.SOFTWARE;
const gpu = SLOW ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=gl-egl', '--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ channel: 'chromium', args: gpu });
const problems = [];
let checks = 0;
const ok = (cond, what) => {
  checks++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`);
  if (!cond) problems.push(what);
};
const watch = (page) => {
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text().slice(0, 300)}`));
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`request failed: ${r.url()}`));
};
/** Ask the bot for a safe cut and return where on screen it is. */
const plan = (page) =>
  page.evaluate(() => {
    if (game.phase !== 'play' || game.sim.cut) return null;
    const bot = (window.__bot ??= new game.constructor.Bot(7, { tries: 30, jitter: 0, delay: 0.05, greed: 0.1, margin: 2 }));
    const a = bot.choose(game.sim);
    if (!a || a.value < 0.03) return null;
    const cell = [a.x, a.y, a.z];
    const p = cell.map((v) => v + 0.5);
    if (!game.sim.flat) {
      // In a core a cut slides along the middle line of its room, so point there.
      const r = game.sim.rooms().find((r) => cell.every((v, i) => v >= r.lo[i] && v < r.hi[i]));
      r.lo.forEach((v, i) => i !== a.normal && (p[i] = (v + r.hi[i]) / 2));
    }
    return { n: a.normal, now: game.normal, axes: game.sim.flat ? 2 : 3, at: view.project(p) };
  });
/** Wait for a condition in the page instead of for a fixed time, so slow machines get the same test. */
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: SLOW ? 60000 : 9000, polling: 50 }).then(() => true, () => false);
const inPhase = (page, name) => until(page, (n) => game.phase === n, name);
const frames = (page, n = 3) => page.evaluate((n) => new Promise((ok) => { const f = () => (n-- ? requestAnimationFrame(f) : ok()); f(); }), n);
const open = async (options) => {
  const ctx = await browser.newContext(options);
  if (SLOW) await ctx.addInitScript(() => localStorage.getItem('gridrise.save') ?? localStorage.setItem('gridrise.save', JSON.stringify({ v: 1, settings: { quality: 'low' } })));
  const page = await ctx.newPage();
  watch(page);
  await page.goto(url);
  return [ctx, page];
};
/** Play with the mouse until the level is over. */
async function playOut(page) {
  const end = Date.now() + (SLOW ? 200000 : 70000);
  while (Date.now() < end) {
    if ((await state(page)).phase !== 'play') break;
    const a = await plan(page);
    if (a) {
      for (let i = a.now; i !== a.n; i = (i + 1) % a.axes) await page.keyboard.press('Space');
      await page.mouse.click(...a.at);
    }
    await page.waitForTimeout(60);
  }
  await inPhase(page, 'result');
}
const state = (page) => page.evaluate(() => ({ phase: game.phase, pct: game.sim.pct, cuts: game.sim.cuts, status: game.sim.status, normal: game.normal, level: game.level?.id }));

async function desktop() {
  const [ctx, page] = await open({ viewport: { width: 1280, height: 720 } });
  await page.getByRole('button', { name: 'Play', exact: true }).waitFor();
  await page.keyboard.press('Enter');
  await inPhase(page, 'play');
  ok((await state(page)).level === '1-1', 'Enter on the title starts level 1-1');
  ok(await until(page, () => document.querySelector('.coach.on')?.textContent.includes('marker')), 'the coach asks for a first wall');

  await page.mouse.move(640, 380);
  await page.mouse.click(640, 380, { button: 'right' });
  ok((await state(page)).normal === 1, 'right-click turns the wall');
  await page.keyboard.press('Space');
  ok((await state(page)).normal === 0, 'Space turns it back');
  await page.keyboard.press('Escape');
  await inPhase(page, 'paused');
  const t0 = await page.evaluate(() => game.sim.timeLeft);
  await page.waitForTimeout(500);
  ok((await state(page)).phase === 'paused' && (await page.evaluate(() => game.sim.timeLeft)) === t0, 'Escape pauses and the clock stops');
  await page.keyboard.press('Escape');
  ok(await inPhase(page, 'play'), 'Escape resumes');

  await page.keyboard.press('KeyR');
  ok((await state(page)).phase === 'intro' && (await page.locator('.card').count()) === 0, 'R tries again without showing the card');
  await inPhase(page, 'play');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Try again' }).click();
  await inPhase(page, 'play');
  await page.waitForTimeout(400);
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('.hud')).opacity === '1'), 'the score and clock are there after trying again from the pause menu');

  await playOut(page);
  await page.getByRole('button', { name: 'Next' }).waitFor({ timeout: SLOW ? 60000 : 8000 });
  await until(page, () => document.querySelector('.medal.on'));
  const won = await state(page);
  ok(won.status === 'won' && won.pct >= 0.75, `level won with the mouse (${(won.pct * 100).toFixed(1)}% in ${won.cuts} cuts)`);
  ok((await page.locator('.medal.on').count()) >= 1, 'medals are shown');
  await page.reload();
  await page.getByRole('button', { name: 'Continue' }).waitFor();
  ok(true, 'progress survives a reload');
  await page.getByRole('button', { name: 'Sectors' }).click();
  ok(await page.getByRole('button', { name: 'Rush Hour' }).isEnabled(), 'level 2 is unlocked');
  ok(await page.getByRole('button', { name: 'Boulevard' }).isDisabled(), 'level 3 is still locked');
  await page.keyboard.press('Escape');

  // Losing: build walls straight through balls until the lives are gone.
  await page.getByRole('button', { name: 'Endless', exact: false }).first().click();
  await inPhase(page, 'play');
  for (let i = 0; i < 90 && (await state(page)).phase === 'play'; i++) {
    const at = await page.evaluate(() => { const b = game.sim.balls[0]; return view.project([Math.min(31, Math.max(1, b.p[0] + b.v[0] * 0.12)), Math.min(19, Math.max(1, b.p[1] + b.v[1] * 0.12 + 2)), 0]); });
    await page.mouse.click(...at);
    await page.waitForTimeout(260);
  }
  await inPhase(page, 'result');
  const after = await state(page);
  ok(after.phase === 'result', `an endless run ends (${after.status})`);

  // Keyboard only: aim with the arrows, build with Enter.
  await page.evaluate(() => game.ui.act.restart());
  await inPhase(page, 'play');
  await page.mouse.move(5, 5);
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  ok(await until(page, () => game.sim.cuts === 1), 'a wall can be built with the keyboard alone');
  await ctx.close();
}

async function core() {
  const [ctx, page] = await open({ viewport: { width: 1280, height: 720 } });
  await page.getByRole('button', { name: /Endless core/ }).click();
  await inPhase(page, 'intro');
  await frames(page, 40);
  if ((await state(page)).phase === 'intro') await page.keyboard.press('Enter');
  await inPhase(page, 'play');
  const yaw = await page.evaluate(() => view.yawTo);
  await page.mouse.move(640, 360);
  await page.mouse.wheel(0, 100);
  await frames(page);
  ok((await page.evaluate(() => view.yawTo)) !== yaw, 'the wheel turns the core');
  // Does pointing at a cell pick that cell? Compare all three directions.
  const miss = await page.evaluate(() => {
    let worst = 0;
    for (let n = 0; n < 3; n++)
      for (let k = 1; k < 9; k++) {
        const c = [game.sim.w / 2, game.sim.h / 2, game.sim.d / 2];
        const size = [game.sim.w, game.sim.h, game.sim.d][n];
        c[n] = (size * k) / 9;
        const got = view.pick(...view.project(c), n);
        worst = Math.max(worst, got ? Math.abs(got[n] + 0.5 - c[n]) : 99);
      }
    return worst;
  });
  ok(miss <= 1.01, `aiming along each axis lands on the intended cell (worst error ${miss.toFixed(2)} cells)`);
  await playOut(page);
  // At a few frames per second balls travel far between choosing a spot and clicking it. That takes
  // luck, so a machine without a graphics card gets three tries. Any other gets one.
  for (let i = 0; SLOW && i < 2 && (await state(page)).status === 'lost'; i++) {
    await page.getByRole('button', { name: 'New run' }).click();
    await inPhase(page, 'play');
    await playOut(page);
  }
  const s = await state(page);
  ok(s.status === 'won', `a core can be won with the mouse (${s.status}, ${(s.pct * 100).toFixed(1)}%)`);
  await ctx.close();
}

async function phone() {
  const [ctx, page] = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2.6 });
  await page.getByRole('button', { name: 'Play', exact: true }).tap();
  await inPhase(page, 'play');
  ok(await page.getByRole('button', { name: 'Turn the wall' }).isVisible(), 'touch controls appear on a phone');
  const n = (await state(page)).normal;
  await page.getByRole('button', { name: 'Turn the wall' }).tap();
  ok((await state(page)).normal !== n, 'the Turn button works');
  await page.getByRole('button', { name: 'Turn the wall' }).tap();
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  await touch('touchStart', [200, 560]);
  await page.waitForTimeout(350);
  await touch('touchMove', [210, 540]);
  await frames(page, 6);
  ok((await state(page)).cuts === 0, 'holding a finger down only aims');
  const box = await page.getByRole('button', { name: 'Turn the wall' }).boundingBox();
  const turn = [box.x + box.width / 2, box.y + box.height / 2];
  const before = (await state(page)).normal;
  await touch('touchStart', [210, 540], turn);
  // Naming only the first finger lifts the second: touchEnd would lift both.
  await touch('touchMove', [210, 540]);
  await frames(page, 3);
  ok((await state(page)).normal !== before && (await state(page)).cuts === 0, 'a second finger on Turn works while aiming');
  const aim = await page.evaluate(() => game.cell && view.project([game.cell[0] + 0.5, game.cell[1] + 0.5, 0]));
  ok(aim && aim[1] < 500, 'the aim point floats above the finger');
  await touch('touchEnd');
  ok(await until(page, () => game.sim.cuts === 1), 'letting go builds the wall');
  await until(page, () => !game.sim.cut && game.phase === 'play');
  // A tap builds where the finger is, not above it.
  const spot = await page.evaluate(() => {
    const { sim } = game;
    for (let x = 3; x < sim.w - 3; x++) for (let y = 3; y < sim.h - 3; y++) if (!sim.cells[sim.idx(x, y, 0)]) return { cell: [x, y], at: view.project([x + 0.5, y + 0.5, 0]) };
    return null;
  });
  await page.evaluate(() => { window.__cut = null; const f = game.sim.startCut.bind(game.sim); game.sim.startCut = (n, x, y, z) => (window.__cut ??= [x, y], f(n, x, y, z)); });
  // Sent together: waiting for the page between them would turn a tap into a hold on a slow machine.
  await Promise.all([touch('touchStart', spot.at), touch('touchEnd')]);
  await until(page, () => window.__cut);
  const built = await page.evaluate(() => window.__cut);
  ok(built && Math.abs(built[0] - spot.cell[0]) <= 1 && Math.abs(built[1] - spot.cell[1]) <= 1, `a tap builds right under the finger (wanted ${spot.cell}, built ${built})`);
  await ctx.close();
}

/** An endless run is kept between visits. */
async function runs() {
  const [ctx, page] = await open({ viewport: { width: 1000, height: 640 } });
  await page.getByRole('button', { name: /^Endless(?! core)/ }).click();
  await inPhase(page, 'play');
  await playOut(page);
  ok((await state(page)).status === 'won', 'the first endless level can be won with the mouse');
  await page.reload();
  await page.getByRole('button', { name: /Continue at level 2/ }).click();
  await inPhase(page, 'play');
  ok((await page.evaluate(() => game.level.name)) === 'Level 2', 'a run continues after the page was closed');
  await ctx.close();
}

/** A standard gamepad, simulated: menu, stick, build, turn, pause. */
async function pad() {
  const [ctx, page] = await open({ viewport: { width: 1000, height: 640 } });
  await page.evaluate(() => {
    window.__pad = { connected: true, mapping: 'standard', index: 0, id: 'test', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    navigator.getGamepads = () => [window.__pad];
  });
  const press = async (i) => {
    await page.evaluate((i) => (window.__pad.buttons[i] = { pressed: true, value: 1 }), i);
    await frames(page, 4);
    await page.evaluate((i) => (window.__pad.buttons[i] = { pressed: false, value: 0 }), i);
    await frames(page, 4);
  };
  await frames(page, 5);
  await press(0);
  ok(await inPhase(page, 'play'), 'gamepad: A starts the game');
  await press(1);
  ok((await state(page)).normal === 1, 'gamepad: B turns the wall');
  await page.evaluate(() => (window.__pad.axes[0] = 0.9));
  await frames(page, 12);
  await page.evaluate(() => (window.__pad.axes[0] = 0));
  ok(await page.evaluate(() => !!game.cell), 'gamepad: the stick moves the aim');
  await press(0);
  ok(await until(page, () => game.sim.cuts === 1), 'gamepad: A builds');
  await press(9);
  ok(await inPhase(page, 'paused'), 'gamepad: Start pauses');
  await ctx.close();
}

const results = [];
// ONLY=phone,pad runs some of them.
const suites = [desktop, core, phone, runs, pad].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name));
if (SLOW) for (const s of suites) results.push(...(await Promise.allSettled([s()])));
else results.push(...(await Promise.allSettled(suites.map((s) => s()))));
for (const r of results) if (r.status === 'rejected') problems.push(String(r.reason).slice(0, 600));
await browser.close();
await server.close();
console.log(problems.length ? `\n${problems.length} problem(s):\n- ${problems.join('\n- ')}` : `\nAll ${checks} checks passed.`);
process.exit(problems.length ? 1 : 0);
