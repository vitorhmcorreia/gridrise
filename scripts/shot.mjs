// Drives the game in a real browser on the real GPU.
// Usage: node scripts/shot.mjs <url> <outDir> <scenario.mjs> [WxH]
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
const [url, out, scenario, size = '1600x900'] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=gl-egl', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const mod = await import(pathToFileURL(scenario).href);
const ctx = await browser.newContext({ viewport: { width, height }, ...(mod.context ?? {}) });
const page = await ctx.newPage();
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(`[${m.type()}]`, m.text().slice(0, 1800)));
page.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 900)));
await page.goto(url);
await mod.default(page, (name) => page.screenshot({ path: `${out}/${name}.png` }));
await browser.close();
