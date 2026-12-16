#!/usr/bin/env node
// Haven frame-time benchmark.
//
// Loads the built game (index.html + app.js) in headless Chromium, renders a fixed set of
// scenes for a fixed number of frames with a fixed random seed and a fixed simulated clock,
// and records p50 / p95 wall time per frame (game update + render, with a GPU sync point).
// Compares the result with the stored budget in bench/frame-budget.json and exits 1 when a
// scene goes over budget by more than the tolerance.
//
//   npm run bench                 # check against bench/frame-budget.json
//   npm run bench -- --update     # measure and overwrite the budget file
//   npm run bench -- --scenes market-square,thornwood --rounds 1
//
// Results go to bench-results/ (results.json, summary.md, suggested-budget.json, scene PNGs).

import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, resolve, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Scenes: a place (index into PLACES in src/main.js), a time of day (tod, 0.45 = noon,
// 0.79 = the game's default golden hour, 0.97 = night) and optionally a held key to walk.
export const SCENES = [
  { id: 'east-gate', place: 0, tod: 0.79, pan: 0.15 },
  { id: 'thornwood', place: 1, tod: 0.79, pan: 0.15 },
  { id: 'market-square', place: 2, tod: 0.79, pan: 0.15 },
  { id: 'mirror-pond', place: 3, tod: 0.79, pan: 0.15 },
  { id: 'dock-end', place: 4, tod: 0.79, pan: 0.15 },
  { id: 'market-night', place: 2, tod: 0.97, pan: 0.15 },
];
// Not in the default set (each frame costs seconds in software rendering), run with --scenes:
export const EXTRA_SCENES = [
  { id: 'market-noon', place: 2, tod: 0.45, pan: 0.15 },
  { id: 'market-walk', place: 2, tod: 0.79, walk: 'KeyW' },
];

const { values: args } = parseArgs({
  options: {
    update: { type: 'boolean', default: false },
    budget: { type: 'string', default: join(ROOT, 'bench', 'frame-budget.json') },
    out: { type: 'string', default: join(ROOT, 'bench-results') },
    scenes: { type: 'string' },
    quality: { type: 'string' },
    width: { type: 'string' },
    height: { type: 'string' },
    warmup: { type: 'string' },
    frames: { type: 'string' },
    rounds: { type: 'string' },
    seed: { type: 'string' },
    headed: { type: 'boolean', default: false },
    diagnose: { type: 'boolean', default: false },
  },
});

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };

function serve(root) {
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const file = normalize(join(root, path.endsWith('/') ? path + 'index.html' : path));
      if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

const pct = (sorted, p) => { if (!sorted.length) return NaN; const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); };
const median = (a) => pct([...a].sort((x, y) => x - y), 0.5);
const r2 = (x) => Math.round(x * 100) / 100;

async function loadBudget(path) {
  if (!existsSync(path)) return null;
  return JSON.parse(await readFile(path, 'utf8'));
}

async function main() {
  const budget = await loadBudget(args.budget);
  const env = budget?.env || {};
  const cfg = {
    quality: args.quality || env.quality || 'low',
    width: +(args.width || env.width || 640),
    height: +(args.height || env.height || 360),
    warmup: +(args.warmup || env.warmup || 2),
    frames: +(args.frames || env.frames || 6),
    rounds: +(args.rounds || env.rounds || 2),
    seed: +(args.seed || env.seed || 1337),
  };
  const tol = { p50: 0.35, p95: 0.5, minMs: 4, ...(budget?.tolerance || {}) };
  const wanted = args.scenes ? new Set(args.scenes.split(',').map((s) => s.trim())) : null;
  const scenes = wanted ? [...SCENES, ...EXTRA_SCENES].filter((s) => wanted.has(s.id)) : SCENES;
  if (!scenes.length) throw new Error(`No scenes match --scenes ${args.scenes}. Known: ${[...SCENES, ...EXTRA_SCENES].map((s) => s.id).join(', ')}`);
  if (!existsSync(join(ROOT, 'app.js'))) throw new Error('app.js is missing. Run npm run build first.');

  await mkdir(args.out, { recursive: true });
  const server = await serve(ROOT);
  const url = `http://127.0.0.1:${server.address().port}/index.html`;

  // Software WebGL2 (SwiftShader through ANGLE) so the numbers do not depend on a GPU being present.
  const browser = await chromium.launch({
    headless: !args.headed,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--mute-audio'],
  });
  const errors = [];
  let exitCode = 0;
  try {
    const context = await browser.newContext({ viewport: { width: cfg.width, height: cfg.height }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    // Fixed seed for every Math.random call in the page, and the quality preset the game reads at boot.
    await context.addInitScript(({ seed, quality }) => {
      let s = seed >>> 0;
      Math.random = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      try { localStorage.setItem('haven-q', quality); } catch {}
      window.__profNoAdapt = true; // keep dynamic resolution off so every frame renders the same pixel count
    }, { seed: cfg.seed, quality: cfg.quality });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    const t0 = Date.now();
    await page.goto(url);
    await page.waitForFunction(() => window.__ready || window.__err, null, { timeout: 600_000, polling: 500 });
    const bootErr = await page.evaluate(() => window.__err || null);
    if (bootErr) throw new Error('Haven failed to boot: ' + bootErr);
    const bootMs = Date.now() - t0;

    const info = await page.evaluate((quality) => {
      window.__pause = true; // stop the game's own requestAnimationFrame loop; frames are driven by the benchmark only
      const d = window.__dbg;
      if (!d || !d.stepRaw) throw new Error('window.__dbg.stepRaw is missing: rebuild app.js from src/main.js');
      if (document.getElementById('quality').value !== quality) d.applyQuality(quality);
      d.setStarted(true);
      document.getElementById('card').hidden = true; document.getElementById('hud').hidden = false;
      const gl = d.renderer.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info');
      window.__bclock = 1e7; // simulated clock (ms); starts above any real timestamp the game has seen
      return { renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), quality: document.getElementById('quality').value, ua: navigator.userAgent };
    }, cfg.quality);
    console.log(`Booted in ${(bootMs / 1000).toFixed(1)} s · quality ${info.quality} · ${cfg.width}x${cfg.height} · ${info.renderer}`);

    if (args.diagnose) {
      // Per-feature cost: time a few frames with everything on, then with each feature off in turn.
      const diag = await page.evaluate(({ place, tod, n }) => {
        const d = window.__dbg, gl = d.renderer.getContext(), px = new Uint8Array(4);
        d.step(1); // runs the profiler-wrapped step once so window.__prof has its feature list
        d.teleport(place); d.setTod(tod);
        const time = () => { let cpu = 0, tot = 0; d.renderer.info.autoReset = false; d.renderer.info.reset(); for (let i = 0; i < n; i++) { window.__bclock += 1000 / 60; const a = performance.now(); d.stepRaw(window.__bclock); const b = performance.now(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const c = performance.now(); cpu += b - a; tot += c - a; } return { cpu: cpu / n, total: tot / n, calls: Math.round(d.renderer.info.render.calls / n), tris: Math.round(d.renderer.info.render.triangles / n) }; };
        time(); // warm-up
        const rows = [{ off: '(none)', ...time() }];
        for (const f of window.__prof.features || []) {
          if (!f.avail || !f.on) continue;
          window.__prof.set(f.id, false); time(); rows.push({ off: f.id, ...time() }); window.__prof.set(f.id, true);
        }
        return rows;
      }, { place: 2, tod: 0.79, n: +(args.frames || 3) });
      console.log('\nFeature off        total ms   step ms   calls   triangles');
      for (const r of diag) console.log(`${r.off.padEnd(16)} ${r.total.toFixed(1).padStart(9)} ${r.cpu.toFixed(1).padStart(9)} ${String(r.calls).padStart(7)} ${String(r.tris).padStart(11)}`);
      await writeFile(join(args.out, 'diagnose.json'), JSON.stringify(diag, null, 2) + '\n');
      return;
    }

    // One scene run: reset the player to the place, warm up, then time `frames` frames.
    const runScene = (scene) => page.evaluate(({ scene, warmup, frames }) => {
      const d = window.__dbg, gl = d.renderer.getContext(), px = new Uint8Array(4);
      for (const k of Object.keys(d.keys)) d.keys[k] = false;
      d.teleport(scene.place); d.setTod(scene.tod);
      const yaw0 = d.player.yaw;
      if (scene.walk) d.keys[scene.walk] = true;
      const times = [];
      for (let i = 0; i < warmup + frames; i++) {
        if (scene.pan) d.player.yaw = yaw0 + Math.sin((i / (warmup + frames)) * Math.PI * 2) * scene.pan;
        window.__bclock += 1000 / 60;
        if (i === warmup + frames - 1) { d.renderer.info.autoReset = false; d.renderer.info.reset(); } // count draws for the last frame only
        const a = performance.now();
        d.stepRaw(window.__bclock);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // GPU sync point: the frame is finished when this returns
        const ms = performance.now() - a;
        if (i >= warmup) times.push(ms);
      }
      if (scene.walk) d.keys[scene.walk] = false;
      const info = d.renderer.info.render, out = { times, calls: info.calls, triangles: info.triangles };
      d.renderer.info.reset();
      return out;
    }, { scene, warmup: cfg.warmup, frames: cfg.frames });

    const perScene = Object.fromEntries(scenes.map((s) => [s.id, { rounds: [] }]));
    for (let r = 0; r < cfg.rounds; r++) {
      for (const scene of scenes) {
        const { times, calls, triangles } = await runScene(scene);
        const sorted = [...times].sort((a, b) => a - b);
        const round = { p50: pct(sorted, 0.5), p95: pct(sorted, 0.95), max: sorted[sorted.length - 1], mean: times.reduce((a, b) => a + b, 0) / times.length, calls, triangles };
        perScene[scene.id].rounds.push(round);
        console.log(`  round ${r + 1}/${cfg.rounds}  ${scene.id.padEnd(14)} p50 ${round.p50.toFixed(1).padStart(7)} ms  p95 ${round.p95.toFixed(1).padStart(7)} ms`);
        if (r === cfg.rounds - 1) {
          await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => ok()))); // let the last frame reach the screen
          await page.screenshot({ path: join(args.out, `${scene.id}.png`) });
        }
      }
    }

    // Median across rounds damps one-off stalls on shared CI machines.
    const results = {};
    for (const scene of scenes) {
      const rs = perScene[scene.id].rounds;
      results[scene.id] = { p50: r2(median(rs.map((x) => x.p50))), p95: r2(median(rs.map((x) => x.p95))), max: r2(Math.max(...rs.map((x) => x.max))), drawCalls: rs[0].calls, triangles: rs[0].triangles, rounds: rs.map((x) => ({ p50: r2(x.p50), p95: r2(x.p95) })) };
    }

    // Check against the stored budget.
    const rows = [];
    let failed = 0;
    for (const scene of scenes) {
      const m = results[scene.id], b = budget?.scenes?.[scene.id];
      const row = { id: scene.id, ...m, budget: b || null, status: 'new' };
      if (b) {
        const over = [];
        for (const k of ['p50', 'p95']) {
          const limit = b[k] * (1 + tol[k]);
          if (m[k] > limit && m[k] - b[k] > tol.minMs) over.push(`${k} ${m[k]} ms > ${r2(limit)} ms (budget ${b[k]} ms +${Math.round(tol[k] * 100)}%)`);
        }
        row.status = over.length ? 'over' : 'ok';
        row.reasons = over;
        if (over.length) failed++;
      }
      rows.push(row);
    }
    if (budget && budget.env?.renderer && budget.env.renderer !== info.renderer) console.warn(`::warning::Renderer differs from the one the budget was recorded on (${budget.env.renderer}). Numbers may not be comparable.`);
    if (errors.length) console.warn(`Page errors during the run:\n  ${errors.join('\n  ')}`);

    const envOut = { quality: info.quality, width: cfg.width, height: cfg.height, warmup: cfg.warmup, frames: cfg.frames, rounds: cfg.rounds, seed: cfg.seed, renderer: info.renderer };
    const suggested = { $comment: 'Per-scene frame-time budget in ms (median over rounds of p50 / p95). Regenerate with npm run bench:update, or copy suggested-budget.json from a CI run.', env: envOut, tolerance: tol, scenes: Object.fromEntries(scenes.map((s) => [s.id, { p50: results[s.id].p50, p95: results[s.id].p95 }])) };
    const report = { date: new Date().toISOString(), commit: process.env.GITHUB_SHA || null, bootMs, env: envOut, userAgent: info.ua, tolerance: tol, pageErrors: errors, scenes: rows };
    await writeFile(join(args.out, 'results.json'), JSON.stringify(report, null, 2) + '\n');
    await writeFile(join(args.out, 'suggested-budget.json'), JSON.stringify(suggested, null, 2) + '\n');

    const md = [
      `## Haven frame-time benchmark`,
      ``,
      `${info.quality} quality · ${cfg.width}x${cfg.height} · ${cfg.frames} frames x ${cfg.rounds} rounds after ${cfg.warmup} warm-up · seed ${cfg.seed} · boot ${(bootMs / 1000).toFixed(1)} s`,
      `Renderer: ${info.renderer}`,
      ``,
      `| Scene | p50 ms | p95 ms | Budget p50 / p95 | Draw calls | Status |`,
      `|---|---:|---:|---:|---:|---|`,
      ...rows.map((r) => `| ${r.id} | ${r.p50} | ${r.p95} | ${r.budget ? `${r.budget.p50} / ${r.budget.p95}` : '–'} | ${r.drawCalls} | ${r.status === 'over' ? '❌ over: ' + r.reasons.join('; ') : r.status === 'ok' ? '✅' : 'no budget'} |`),
      ``,
      `Tolerance: p50 +${Math.round(tol.p50 * 100)}%, p95 +${Math.round(tol.p95 * 100)}%, and at least ${tol.minMs} ms over budget.`,
    ].join('\n');
    await writeFile(join(args.out, 'summary.md'), md + '\n');
    if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, md + '\n', { flag: 'a' });
    console.log('\n' + md);

    if (args.update) {
      await writeFile(args.budget, JSON.stringify(suggested, null, 2) + '\n');
      console.log(`\nWrote ${args.budget}`);
    } else if (!budget) {
      console.log(`\nNo budget file at ${args.budget}. Run npm run bench:update to create one.`);
    } else if (failed) {
      console.error(`\n${failed} scene(s) over the frame-time budget.`);
      exitCode = 1;
    } else {
      console.log('\nAll scenes within budget.');
    }
  } finally {
    await browser.close();
    server.close();
  }
  process.exitCode = exitCode;
}

main().catch((e) => { console.error(e); process.exitCode = 2; });
