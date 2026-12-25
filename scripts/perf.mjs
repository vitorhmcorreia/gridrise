// Measures GPU time (timer queries), CPU time and frame pacing while the bot plays.
// Usage: node scripts/shot.mjs "<url>?debug" /tmp scripts/perf.mjs 1920x1080     env: LV=1-4,2-4 Q=auto,medium SEC=5
const levels = (process.env.LV ?? '1-4,2-4,3-6,4-5').split(',');
const quals = (process.env.Q ?? 'medium').split(',');
const sec = Number(process.env.SEC ?? 5);
export default async (page) => {
  await page.waitForTimeout(500);
  for (const q of quals)
    for (const id of levels) {
      const r = await page.evaluate(
        async ([id, q, sec]) => {
          const gl = view.gl.getContext();
          const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
          const wait = (ms) => new Promise((f) => setTimeout(f, ms));
          game.save.data.hints = ['cut', 'rotate', 'pickup', 'greed', 'surge', 'flicker', 'heavy', 'hunter', 'splitter', 'volume'];
          game.settings({ quality: q });
          game.ui.act.play(id);
          await wait(2300);
          const bot = new game.constructor.Bot(4, { tries: 4, jitter: 0, delay: 0, greed: 0.05 });
          const gpu = [], cpu = [], gaps = [];
          const pend = [];
          const post = view.post, render = post.render.bind(post), frame = game.frame.bind(game);
          post.render = (...a) => {
            const qy = gl.createQuery();
            gl.beginQuery(ext.TIME_ELAPSED_EXT, qy);
            render(...a);
            gl.endQuery(ext.TIME_ELAPSED_EXT);
            pend.push(qy);
            while (pend.length && gl.getQueryParameter(pend[0], gl.QUERY_RESULT_AVAILABLE)) { const p = pend.shift(); gpu.push(gl.getQueryParameter(p, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(p); }
          };
          let last = performance.now();
          game.frame = (dt) => { const t = performance.now(); gaps.push(t - last); last = t; frame(dt); cpu.push(performance.now() - t); };
          const end = performance.now() + sec * 1000;
          while (performance.now() < end) {
            await wait(400);
            if (game.phase !== 'play') break;
            game.sim.lives = 9;
            if (game.sim.pct < 0.6) { const a = bot.choose(game.sim); if (a && a.value > 0.03) game.sim.startCut(a.normal, a.x, a.y, a.z); }
          }
          post.render = render; game.frame = frame;
          const p = (a, k) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) * k)].toFixed(1) : '-'; };
          return `${q.padEnd(7)} ${id} buffer ${view.bufferSize.join('x')} s${view.post.target.samples}  gpu p50 ${p(gpu, 0.5)} p95 ${p(gpu, 0.95)}  cpu p50 ${p(cpu, 0.5)} p95 ${p(cpu, 0.95)} max ${p(cpu, 1)}  frame p50 ${p(gaps, 0.5)} p95 ${p(gaps, 0.95)} max ${p(gaps, 1)}`;
        },
        [id, q, sec],
      );
      console.log(r);
    }
};
