# Haven

A first-person walk through a procedurally generated medieval valley, rendered live in the browser with Three.js (WebGL2). Terrain, buildings, trees, materials, sky and sound are generated in code. The **Max** preset (or the Graphics panel) adds photo-scanned CC0 textures and models from [Poly Haven](https://polyhaven.com).

**Play:** https://greiye.github.io/Haven/ (after enabling GitHub Pages, see below)

## What is in the world
- **Haven**: a walled market town with about 150 timber-framed houses, a church, two gates, a fountain square and market stalls. Windows light up at night.
- **Thornwood**: dense oak and pine forest under snow-capped peaks that ring the valley.
- **Mirror Pond**: one small pond with a dock, a rowboat, a fisher's hut, reeds and lily pads.
- **Townsfolk**: flat 2D silhouettes in four outline shapes (man, woman, child, hooded traveller with a staff). Each is black at the head and fades to transparent at the feet. They walk the road network from place to place, pausing at ends and crossroads.

## Graphics
- 1024² procedural heightfield, chunked terrain with shader splatting (grass, dirt, rock by slope, pond bank, cobble, snow)
- Up to 700k GPU-instanced grass blades with wind and player interaction
- Leaf-card trees, instanced rocks, procedural PBR-style materials (colour + normal maps generated at load)
- Preetham sky with image-based lighting, procedural clouds, stars and moon, time-of-day control
- Planar-reflection water for the pond with depth colour and shoreline foam
- Post: HDR, MSAA, ground-truth ambient occlusion, screen-space sun shafts, bloom, ACES tone mapping, grading
- Adaptive resolution keeps the frame rate up on weaker devices; quality defaults to Low or Medium on phones

## Controls
| | Desktop | Phone / tablet | Gamepad |
|---|---|---|---|
| Move | WASD / arrows | Drag on the left half (floating stick) | Left stick |
| Look | Mouse | Drag on the right half | Right stick |
| Run | Shift | » button | B, LT/RT or L3 |
| Jump | Space | ↑ button | A |
| Travel | 1–5 | Go button | LB / RB |
| Sun | T / G or the Hour slider | | D-pad left / right |
| Sound | M | | Y |
| Graphics panel | O | | |
| Profiler | P | | |
| Pause / start | Esc | | Start (A on the title card) |

## Host it on GitHub Pages
1. Push this repo to GitHub (it is already built: `app.js` is the bundled game).
2. Repo **Settings → Pages → Build and deployment → Source: Deploy from a branch**, branch `main`, folder `/ (root)`.
3. Open `https://<your-user>.github.io/<repo>/`.

All paths are relative, so it also works from any sub-folder or static host.

## Install as an app (PWA)
- **Android / desktop Chrome and Edge:** open the page and use the **Install app** button on the title card (or the browser's install icon).
- **iOS Safari:** Share → **Add to Home Screen**. It then launches full screen.
- After the first load the game is cached and works offline.

## Develop
```bash
npm install
npm run build   # bundles src/main.js (+ three) into app.js
npm run serve   # http://localhost:8080
```
Requires a WebGL2 browser. Three.js (MIT) is bundled into `app.js` via esbuild.

## Frame-time budget (CI)
Every push to `main` and every pull request runs `.github/workflows/ci.yml`: it builds `app.js` from `src/main.js`, then `bench/run.mjs` loads the game in headless Chromium and renders a fixed set of scenes, failing the build when one goes over its stored frame-time budget.

- **Scenes:** East gate, Thornwood, Market square, Mirror Pond and Dock end at the default golden hour, plus the market at night. Each scene pans the camera slightly over a fixed number of frames. `market-noon` and `market-walk` are available with `--scenes`.
- **Determinism:** `Math.random` is replaced with a seeded generator, the game clock is simulated at exactly 60 fps, dynamic resolution is off and the quality preset and viewport are fixed (Low, 640x360 by default). Rendering uses SwiftShader (software WebGL2), so the numbers do not depend on the runner having a GPU.
- **What is timed:** one full game frame (update + all render passes) up to a GPU sync point. Each scene runs 2 warm-up and 6 timed frames, twice; the reported p50 and p95 are the median across the two rounds.
- **What it is sensitive to:** software rendering is a few seconds per frame and is bound by geometry, so the check mostly catches more triangles, draw calls, shadow casters and per-frame JavaScript. Pixel-heavy post effects barely move it. Frame-to-frame noise is low, so a handful of frames is enough.
- **When it fails:** CI runs `npm run bench -- --diagnose`, which times the market scene with each feature (shadows, trees, grass, water, bloom, fog and so on) switched off in turn, so the log shows where the time went.
- **Budget:** `bench/frame-budget.json` stores p50 and p95 per scene plus the settings it was recorded with. A scene fails when it is over budget by more than the tolerance (default p50 +35%, p95 +50%, and at least 4 ms) to absorb CI noise. Any page error during the run also fails it, because a scene that stops rendering would otherwise get faster and pass. `npm test` covers the budget comparison.
- **Results:** each run uploads a `frame-time-results` artifact (`results.json`, `summary.md`, `suggested-budget.json` and a screenshot per scene) and writes the table to the job summary.

Run it locally:
```bash
npm install
npx playwright install chromium   # once
npm run build
npm run bench                      # check against bench/frame-budget.json
npm run bench -- --scenes market-square,thornwood --rounds 1   # quick subset
npm run bench -- --headed          # watch it run
npm run bench -- --diagnose        # per-feature cost breakdown
```

Update the budget after an intended change (a new effect, more grass) or when CI hardware changes:
1. Preferred: open the CI run for your branch, download the `frame-time-results` artifact and copy its `suggested-budget.json` over `bench/frame-budget.json`. Budgets recorded on the CI runner match what CI measures.
2. Or run `npm run bench:update` locally. Only do this on hardware comparable to CI, since a faster machine records a budget CI cannot meet.
3. Commit the new `bench/frame-budget.json` with the change that caused it, so the reason is in the history. Loosen `tolerance` in the same file if a scene is noisy.

## Credits
Rendering techniques follow public Three.js showcase work: [Codrops fluffy grass](https://tympanus.net/codrops/2025/02/04/how-to-make-the-fluffiest-grass-with-three-js/), [al-ro grass](https://al-ro.github.io/projects/grass), the [three.js showcase forum](https://discourse.threejs.org/c/showcase/7). All assets are original and generated.



## v3 additions
- Higher-res procedural materials on high/ultra (1024 px)
- Wildflower meadows, butterflies, birds
- Sun lens flare in the post pass (MSAA-safe)

## v4 additions
- Layered clouds (domain-warped cumulus + cirrus), silver-lined edges
- Daytime hemisphere fill, stronger bloom, new grade (sharpen, split-tone, vibrance)
- Brighter bark; fallen logs, stumps, mushrooms

## v6: Max preset and the Graphics panel
The goal is a ceiling to work down from: start on **Max**, then turn individual features down in the Graphics panel (**O**, or GRAPHICS on the title card) until the look and frame rate suit you. Changes apply live and are saved; the HUD shows `max*` once a preset has been changed. Pick a preset again (or *Reset to preset*) to clear the changes. The profiler (**P**) shows what each pass costs.

| Setting | Options | Max |
|---|---|---|
| Render scale | 50% to 2× supersampled | Native |
| Pixel-ratio cap | 1× to none | None |
| Anti-aliasing | SMAA, 2/4/8× MSAA | 8× (clamped to the GPU's limit) |
| Adaptive resolution | on / off | Off |
| Surface textures | Procedural, Scanned 1K, Scanned 2K | Scanned 2K |
| Scanned rocks, ferns, logs | on / off | On |
| Shadow map | 1024² to 8192² | 8192² |
| Shadow distance | 60 to 220 m | 150 m |
| Ambient occlusion, samples | on / off, 8 to 32 | On, 24 |
| Sun shafts & flare | off, 20 to 96 taps | 64 |
| Grass blades, distance, style | off to 2M, 38 to 140 m, Classic / Fine | 2M, 110 m, Fine |
| Height fog, haze density | on / off, very clear to thick | On, light |
| Bloom, grade | on / off | On |

What Max adds over Ultra:
- **Scanned PBR textures** (15 Poly Haven sets, colour + normal + AO/roughness/height, 2K WebP, 43 MB, loaded only when used). The terrain splat uses seven of them in texture arrays (grass, forest floor, path gravel, rock, cobble, mud bank, snow) with height-based blending, so pebbles poke through mud and grass fills cracks; rock is biplanar-mapped so cliffs are not stretched; far away each layer fades to its mean colour so tiling never shows. Walls, plaster, timber beams (placed by the procedural beam pattern), clay and slate roofs, planks and both barks are swapped onto the existing materials. 1K mode downsizes the same files at load to save GPU memory.
- **Scanned models** (moss rock sets, a fern and a fallen trunk, 12 MB) at the same spots as the procedural rocks, ferns and logs. Each has a full-detail and a simplified (~12%) LOD, re-sorted into near and far instanced meshes as you move.
- **Height fog**: haze integrated along the view ray with an exponential height falloff, so the valley is hazy and peaks stay clear (also on High and Ultra).
- **Fine grass**: thinner blades with per-blade hue and dryness variation, 2M blades.
- 8K shadow map over a 300 m square, 8× MSAA, 24-sample GTAO, 64-tap sun shafts, no pixel-ratio cap.

Re-fetch or change the assets with `python3 tools/fetch_textures.py` and `python3 tools/fetch_models.py --gt <gltf-transform>` (`npm i -g @gltf-transform/cli`). Credits: `assets/tex/CREDITS.md`, `assets/models/CREDITS.md` (all CC0).
