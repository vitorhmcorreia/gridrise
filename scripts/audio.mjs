// Renders music and effects offline and writes WAV files, so levels and balance can be measured.
// Usage: node scripts/shot.mjs <url> <outDir> scripts/audio.mjs       env: OUT=<dir>
import { writeFileSync } from 'node:fs';
const out = process.env.OUT ?? '.';
export default async (page) => {
  const jobs = [];
  for (const id of ['sunset', 'harbor', 'mainframe', 'horizon'])
    for (const [level, bars] of [[0, 2], [1, 2], [2, 4], [3, 8]]) jobs.push(['song', id, level, bars]);
  jobs.push(['sfx', 'sunset', 0, 0]);
  const only = process.env.ONLY?.split(',');
  const queue = jobs.filter((j) => !only || only.includes(j[0]) || only.includes(j[1]));
  const work = async (tab) => {
    for (let job; (job = queue.shift()); ) await render(tab, job);
  };
  const render = async (tab, [kind, id, level, bars]) => {
    const { b64, load } = await tab.evaluate(
      async ([kind, id, level, bars]) => {
        const { Engine } = await import('/src/audio/engine.ts');
        const { SONGS } = await import('/src/audio/songs.ts');
        const sec = kind === 'sfx' ? 20 : (bars * 240) / SONGS[id].bpm + 0.5;
        const ctx = new OfflineAudioContext(2, 44100 * sec, 44100);
        const e = new Engine(ctx);
        e.music.gain.value = 0.7 ** 1.6;
        e.sfx.gain.value = 0.8 ** 1.6;
        e.intensity = level;
        e.setSong(id, 0);
        if (kind === 'song') {
          // Feed the scheduler a little at a time, as live play does.
          e.pump(0.5);
          for (let t = 0.25; t < sec - 0.3; t += 0.25) ctx.suspend(t).then(() => { e.pump(Math.min(sec - 0.1, t + 0.5)); ctx.resume(); });
        }
        else {
          e.music.gain.value = 0;
          const list = [() => e.bounce('ion', 0, 0.5), () => e.bounce('heavy', 0, 0.5), () => e.clack(0), () => e.cutStart(0, 0.9), () => (e.cutStop(), e.lock(0)), () => e.capture(0.05, 1), () => e.capture(0.5, 5), () => e.isolate(), () => e.near(), () => e.broken(0, false), () => e.broken(0, true), () => e.pickup('freeze'), () => e.pickup('life'), () => e.won(), () => e.lost(), () => e.deny(), () => e.ui('ok'), () => e.medal(2)];
          list.forEach((f, i) => ctx.suspend(0.1 + i * 1.1).then(() => { f(); ctx.resume(); }));
        }
        const t0 = performance.now();
        const b = await ctx.startRendering();
        const load = (performance.now() - t0) / 10 / sec;
        const n = b.length, v = new DataView(new ArrayBuffer(44 + n * 4));
        const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
        w(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
        v.setUint32(24, 44100, true); v.setUint32(28, 176400, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 4, true);
        const L = b.getChannelData(0), R = b.getChannelData(1);
        for (let i = 0; i < n; i++) { v.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true); v.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true); }
        const u = new Uint8Array(v.buffer); let s = '';
        for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
        return { b64: btoa(s), load };
      },
      [kind, id, level, bars],
    );
    writeFileSync(`${out}/${kind}-${id}-${level}.wav`, Buffer.from(b64, 'base64'));
    console.log(`${kind}-${id}-${level}`.padEnd(20), `audio thread load ${load.toFixed(0)}%`);
  };
  const url = page.url();
  const tabs = [page, ...(await Promise.all([1, 2].map(async () => { const t = await page.context().newPage(); await t.goto(url); return t; })))];
  // Stop the game itself, so that it doesn't compete for the processor.
  await Promise.all(tabs.map((t) => t.evaluate(() => { game.frame = () => {}; })));
  await Promise.all(tabs.map(work));
};
