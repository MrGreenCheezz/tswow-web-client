# WebClient optimization catalog — 28.09.2026

An answer to the owner's request: go through the whole client and collect everything that can be made faster, including a
full rewrite of individual systems. Seven reviewers read the code in parallel, by area: rendering,
units and animation, environment and streaming, FrameXML and the interface, network and the game loop,
memory and platform, architecture. The key claims were rechecked against the code (§7).

**Nothing was run or measured:** other sessions were taking measurements on the machine at the time.
The effects below are **ESTIMATES** unless a measurement is named next to them. What
[PERF_STATUS.md](PERF_STATUS.md) lists as done or rejected is not proposed again here. If an item resembles a rejected one, the difference is stated.
This catalog does not settle the question of moving to Unity or WoWee: by the 28.09 analysis we stay on the current stack.

**Addendum 29.09.** The first two waves of stage 12 (quick fixes and structural steps inside three.js) are laid out by slices: [implementation/line-P.md](implementation/line-P.md) (overview, frame target, schedule, the owner's decisions), [wave P1](implementation/line-P-P1.md), [wave P2](implementation/line-P-P2.md). Checking the hypotheses against the code changed some of the estimates and premises; the list is at the end of the file, §8. If a number in §1–§7 disagrees with §8, the number in §8 is right. The comparison with the analysis of the original client's renderer is §9.

Line numbers are as of the evening of 28.09. `WorldRenderer3D.ts`, `WorldClient.ts`, `FrameXmlRuntime.ts`,
`AnimatedModel.ts` and `CharacterAtlas.ts` were being edited by another session during the reading, and their lines shifted by 2–60.
That is why the name of a function or field is given next to the number; searching by it is more reliable.

Notation. **Quick** — up to a day; **structural** — days; **rewrite** — weeks. Status: **new**;
**deepens** something planned in PERF_STATUS; **differs from the rejected**. Prefixes: RND —
rendering, UNT — units, ENV — environment, UI — FrameXML and the interface, NET — network and loop,
MEM — memory and platform, ARC — architecture. The numbers are unrelated to hypotheses C1–C9 and F1–F3 from PERF_STATUS.

## 1. Where the frame goes now

The owner's live recording of 27.09, 17:24 (Electron, before step 21; `.runtime/perf-step20/live-1224-report.*`):

| What | Per frame |
| --- | --- |
| the renderer's `draw` | 16.3 ms: three's `renderer.render` 10.8 (shadow pass 3.7, graph traversal ~1.6), its own updates 5.5 |
| — by the profile of ordinary frames | `setProgram` (incl.) ≈4.7; the `CascadedShadows` wrapper ≈4.1; scene traversal ≈1.6 (`updateMatrixWorld` 0.76 + `projectObject` 0.43 + `test` 0.40) |
| FrameXML step (a separate rAF) | EWMA 1.39 ms, max 9.19; of that OnUpdate 1.14 with ~19 handlers (~60 µs per handler) |
| Packets | ≈0.8 ms |
| DOM: style, layout, paint | 1–3 ms in long frames; ~15.5 thousand elements; 1347 layout syncs per minute |
| Outside the game callback, total | ≈7 ms |
| Frame interval | median 20.9 ms = 3 refresh periods at 144 Hz (48 FPS) |
| Draw calls | p50 1103, p95 2602; ~14–16 µs per call live |
| JS heap | 0.9–1.3 GB, grows ~13 MB/s in motion, full collections free 65–436 MB; fengari holds ≈320 MB |
| Garbage | 0.83 MB per frame on the movement route after step 21 (`bench/results/2026-09-28T03-33-25-798Z`) |

Call breakdown on the city test stand before edit 12 of step 21. Main pass, 1022 calls: units 462,
environment 371, effects 85, instances 38, skinned scenery 33, local light 20. Shadow pass, 495:
units 294, environment 77, instances 58, skinned scenery 40, local light 26. Units account for about half of all calls.

By the test stand's trace (tracing inflates the figures) `render` takes 8.9 ms. The GL calls themselves
(`drawElements`, `bindVertexArray`, `uniformMatrix4fv`) are 0.64 ms of it; the rest is three's machinery around the calls.

**Two structural consumers of the frame:**

1. Three's path for every object.
2. Sequential work on one thread: rendering, FrameXML, DOM, garbage collection and packets.

By the architecture review's estimate, if only the first is fixed, ≈19 ms remain on the thread, that is, the same 3 periods. If only the second, ≈16.5 ms on the render thread, also 3 periods. Both together give 8–10 ms for rendering and 5–8 ms for the UI, that is, 2 periods (72 FPS).

## 2. The test stand does not measure the code the owner plays

- **The production build is slower than the test stand's (MEM-1).** `vite.config.mjs` does not set `build.target`, so esbuild
  rewrites every private member `#x` into WeakMap/WeakSet accesses. This was checked: all chunks of
  `dist/web` and `dist/electron` from 28.09 contain the corresponding esbuild helper, and the main
  chunk has 873 `new WeakMap`. The test stand is built by esbuild with `target: 'es2022'` and works with native fields.
- The test stand's bundle is built without `import.meta.env`, so `checkShaderErrors` is on at the stand and off live.
  The cost of shader linking is overstated at the stand. This is inferred from the code, not checked at run time.
- The test stand runs without vsync, without FrameXML and without packets, in headless Chrome. Live means Electron, 144 Hz vsync and stock FrameXML.
- The freeze recorder replaces and restores methods on three's prototypes every 500 ms (NET-22). Most likely
  this deoptimizes hot code, so JS time in the recordings is overstated.

Bottom line: a gain on the test stand does not carry over to the game one to one. Do live checks only with a v2 recording,
and do MEM-1 first, so that the stand and the game run code of the same shape.

## 3. The main points and the order of work

### 3.1 Quick fixes: hours to 2 days, the picture does not change

| # | What | Where | Effect |
| --- | --- | --- | --- |
| 1 | MEM-1: `build.target: "es2022"` | `vite.config.mjs` | Measured: 1.5% of the non-empty samples of the live recording are inside the helpers. ESTIMATE of the total: 2–4% of main-thread JS plus the garbage from the `#x++` wrappers; the stand and the game will start running the same code |
| 2 | UNT-5: a conservative sphere and frustum culling for skinned meshes | `AnimatedModel.ts:1342` | Unit shadow calls −30–45%, −0.15–0.4 ms |
| 3 | UI-5, UI-6, UI-7, UI-11, UI-12: small FrameXML fixes | `FrameXmlRuntime.ts`, `LiveWorldSeam.ts`, `FrameXmlCurrency.ts`, `GlueWidgets.ts` | Most of the 1347 layout syncs per minute become repaints; 1–3 ms spikes in combat go away |
| 4 | UI-4: hot spots of the fengari bridge | `GlueWidgets.ts`, `GlueLua.ts` | OnUpdate and events −30–50% (0.4–0.6 ms per frame) |
| 5 | NET-1 and UI-24: do not update the native HUD while FrameXML owns the UI | `WorldView.ts showWorldState`, `EnterWorld.ts` | −0.1–0.3 ms per frame, more in a raid |
| 6 | UNT-3: give the pose worker a head start; 2 workers | the order in `draw()`, `PoseEngine.ts:577` | "Stolen" jobs disappear; −0.2–0.8 ms |
| 7 | RND-5: texture matrices, array setters, two passes of transparent objects | three hooks, `FloatUniformSetters.ts` | −0.4–0.7 ms live, −85 KB per frame |
| 8 | RND-4a: wind constants into uniforms | `VegetationWind.ts:280` | Wind programs in a crowd 60 → 5; fewer links while streaming in |
| 9 | MEM-2, ENV-2 (early exit from `commitPins`), ENV-7, ENV-21: garbage from caches and keys | `Terrain.ts`, `WorldMaterialCache.ts`, `#updateWmoGroups` | ≈−70 KB per frame, mostly old generation |
| 10 | ENV-11: `= undefined` instead of `delete` on hot objects | `WorldRenderer3D.ts` | −0.1–0.4 ms in forests and crowds |
| 11 | NET-6, NET-7, NET-9: inflating account data, the promise chain, BigInt in GUIDs | `SessionProtocol.ts`, `WorldConnection.ts`, `PacketReader.ts` | Tens of ms of packet-queue blocking on login; µs per packet |
| 12 | NET-22: install the recording hooks once; `import.meta.env` in the stand's bundle | `WorldSubmissionCapture.ts`, `bench/build.mjs` | Honest recordings and an honest stand |
| 13 | MEM-4: find out which trigger starts the full collections, then A/B the young-generation flag | `electron/main.cjs` | Owner's decision (V8 flags) |

### 3.2 Structural steps: days to 2 weeks, by descending expected effect

1. **Shadow pass** (RND-1, RND-6, RND-7): 3.7 → 1.8–2.2 ms live, with no loss of quality 2.
2. **Environment management** (ENV-1 … ENV-5, ENV-10):
   - hitches on tile arrival 8–17 → 1–2 ms;
   - `render.env` + `render.evict` −1–3 ms;
   - garbage −0.3 MB per frame.
3. **One frame scheduler** (ARC-5). Now independent budgets add up to 15–17 ms, and FrameXML runs in its own rAF, bypassing the frame clock.
4. **Unit body calls** (UNT-1, UNT-12, UNT-8): −1.2–1.8 ms per crowd frame live.
5. **Spell effects and particles** (UNT-2, UNT-4, UNT-13): `render.visuals` averages 3.4 ms, 14.1 at worst; expected −1–2 ms.
6. **FrameXML layout without reading the DOM** (UI-2): a sync averages 2.5 → <0.5 ms, maximum 5.7 → ~1.
7. **WMO rooms as one multi-draw** (RND-3): environment calls in a city 371 → ~165.
8. **Resource pipeline** (ENV-8, ENV-14, ENV-15, ENV-18, UNT-9, MEM-6): hitches from streaming in and texture uploads.
9. **Packets and events** (NET-2, NET-4, UI-14, UI-8): spikes in combat and when a crowd appears.
10. **Riders, strafing and animated doodads on the worker** (UNT-6, ENV-12): −1–1.4 ms with 20 riders in a city.

### 3.3 System rewrites: weeks

Every rewrite is preceded by a trial prototype of 1–3 days with a rejection criterion written down in advance.

| Option | What it removes | Size | Test and rejection criterion |
| --- | --- | --- | --- |
| ARC-1: a thin WebGL2 path inside three, in stages | Up to 6–8 of the 10.8 ms of `render`; programs ~180 → 20–30 | S1 — 2–3 wk, S2 — 5–8 wk, S3 — 8–12 wk | Shadows in raw GL on the test stand; rejected if CPU per cascade falls by less than 3 times |
| ARC-2: rendering in a worker with OffscreenCanvas | A frame costs the maximum of rendering and UI, not their sum; FrameXML, DOM, packets and the collection of fengari's heap leave the render thread | 6–10 wk (+2) | The test stand in a DedicatedWorker plus artificial load on the main thread; rejected if the worker's CPU is higher by 15% or the pacing is no better |
| ARC-4: PUC Lua 5.1 in WASM instead of fengari | ≈250 MB of JS heap; OnUpdate 1.14 → 0.15–0.35 ms; UI load time | 3–6 wk | Building 5.1.5 to WASM and loading stock FrameXML in the Node tests; rejected if it is less than 3 times faster or takes more than 150 MB |
| ARC-3: placement and unit data in flat arrays; units rendered on the GPU | Own updates 2–4 ms and traversal 1.6 ms; unit calls in a crowd 336 → 20–40 | 4–6 + 5–8 wk | Selection over flat arrays on real Stormwind tiles in Node; rejected if the saving is below 1 ms per frame |
| ARC-6: GPU-ready resources (binary tiles, compressed textures) | Hitches from tile arrival and texture uploads; 4–8 times less upload and video memory | 3–6 wk | Decoding a JSON tile against a binary one; 200 city textures as PNG against compressed; rejected if the gain is below 3 times |
| ARC-7: FrameXML in one WebGL layer | 1–3 ms of style, layout and paint; 15.5 thousand nodes and ~110 thousand listeners | 4–20 wk (estimates diverge) | A DevTools Performance trace in Electron in a city; rejected if style, layout and paint together are below 1.5 ms per frame |
| RND-16: texture arrays and batched rendering of statics | City calls of environment, instances and local light 429 → ~40; −1.5–2.5 ms | weeks | After RND-3 |
| ARC-8: WebGPU | Static bundles only; Electron only | 16–30 wk | Defer: none of the shader edits carries over; unavailable on a public http page |

Not recommended: separate Electron processes for rendering and UI (ARC-9); the protocol in a worker now
(ARC-11, NET-17); baked animation textures (UNT, the section "Not recommended"). Lowering the animation rate is a quality trade-off, only by the owner's decision.

### 3.4 Order

1. **Week 0–1.** The package from §3.1. Take a live v2 recording on that build. In parallel, the trial prototypes:
   - shadows in raw GL (ARC-1 S1);
   - the test stand in a worker (ARC-2);
   - Lua in WASM (ARC-4);
   - binary tiles and compressed textures (ARC-6);
   - a trace of the DOM interface's cost (ARC-7);
   - a sensor for budgets adding up (ARC-5).
2. **Branch A, the render thread:** RND-1 → UNT-1/UNT-12 → RND-3 → ARC-1 S2 → ARC-3 → ARC-1 S3.
3. **Branch B, threads:** ARC-6 → ARC-2. The worker needs resource preparation off the render thread, otherwise the preparation simply moves along with the rendering.
4. **Branch C, UI:** quick UI fixes → UI-2 → ARC-4 → ARC-7, if the trace justifies it.
5. **Cross-cutting:** ARC-5 (the scheduler) as early as possible. It also makes the recordings complete: at present the frame clock does not see packets and FrameXML.

### 3.5 The ceiling of the stack

An estimate from the architecture review, not a measurement. After ARC-1 (S1–S2), ARC-2, ARC-3, ARC-4 and ARC-5:

- **Render thread:** 6–9 ms for a typical city or crowd frame. Of that, shadows ~0.8, main pass with traversal 2.5–3.5, own updates 2.5–3.5.
- **UI thread:** 3–6 ms.

Hence:

- a steady 72 FPS is realistic everywhere;
- 144 FPS in the open world and in a moderate city;
- a crowd of 64 characters with effects is 7–10 ms, that is, 72 FPS at 144 Hz, until ARC-1 S3 and batched unit rendering exist.

Hard limits of the stack:

- one GL context per thread;
- Chromium's GPU process executes commands sequentially;
- garbage collection of the render isolate: the render path must not allocate memory at all;
- quantization by the refresh;
- the GPU itself. On the test stand it takes 6.3–7.1 ms at 1920×919 on an RTX 5070 Ti, so for 144 FPS the GPU work will have to be cut too. The live `gpuRollingMedianMs` (p50 14.3, p95 21.9 ms) includes waits for the CPU; it is not pure GPU time.

A public http page does not get SharedArrayBuffer or WebGPU. Expect about 72–100 FPS there in the places where Electron gives 144.

#### Three ideas from the analysis of native clients and the revisit threshold (written 04.10, item 13.05)

This is written here rather than in a separate document: the options, their prototypes and rejection criteria already live in §3.3 and §4.7, and this section answers where the browser stack ends. A separate file would repeat §3.3.

**Where it comes from.** On 28.09 the owner asked whether to move to Unity or WoWee for speed. The analysis was by reading only; nothing was built or run:

- **Unity, `D:\WowTest`.** Stopped on 14.09 in the middle of porting FrameXML. A Node process with the WebClient tools still reads the resources. The live frame in the editor on 07.09 was 72.4 ms. A build without units, UI and server gives 1.60 ms in Stormwind. The Lua of the base FrameXML takes 56–82 MB against ≈320 MB of JS heap under fengari.
- **WoWee (`CPPClientExample/wowee`).** Stock FrameXML on native Lua 5.1.5, broad 3.3.5a gameplay. It does not know TSWoW: the custom packets 0x102 and 0x51F are not parsed, the class enumeration ends at 11 (class 13 does not work), there are no module windows. It reads resources from extracted files, not from MPQs. The project has no performance measurements of its own. The license forbids commercial game use.

**Conclusion.** We stay on the browser stack and take three ideas:

| Idea | Catalog / plan item | State as of 04.10 | Deciding measurement | Rejection criterion |
| --- | --- | --- | --- | --- |
| PUC Lua 5.1 in WASM instead of fengari | ARC-4 / 12.14, slice P2-12 of [line P](implementation/line-P.md) | Build check 29.09: wasi-sdk 34.0 in `.runtime/tools` (the owner allowed this one download; Emscripten from the ARC-4 description would need a new permission). Lua 5.1.5 builds into a 537 KB module and runs in Node 22 through `node:wasi`. Pure Lua is 3.8–20 times faster than fengari, the Lua heap is ≈9 MB, linear memory 15.4 MB, numbers are `double`, as in WoW. The JS↔Lua bridge (≈440 seam bindings) was not measured. | Loading stock FrameXML in the Node tests and 1000 `OnUpdate` frames through the bridge; JS heap plus linear memory after loading | The bridge is less than 3 times faster than fengari or memory exceeds 150 MB |
| Rendering in a worker with OffscreenCanvas | ARC-2 / 12.14, slice P2-11 | Not started. Needs ARC-6, otherwise resource preparation moves to the render thread. The browser window for the run is question D16 to the owner | The test stand in a DedicatedWorker through `transferControlToOffscreen`: worker CPU and frame pacing under artificial main-thread load (8 ms per frame and a 150 ms stall every 2 s) | Worker CPU is higher by 15% or pacing under load is no better |
| Multi-draw for statics (and units) | RND-3, then RND-16 / 12.10; for units, step 4 of ARC-3 | Not started | A census of environment calls in a city (371 → ~165 → ~40) with `render` CPU on the city stand and in a live recording; a pixel comparison of coplanar runs; the presence of `WEBGL_multi_draw` on site | Not written down for RND-3; for ARC-3, a saving below 1 ms per frame in the prototype on Stormwind tiles |

**Revisit threshold.** If after these three ideas and the live check of step 21 (12.02) **the live city frame is still longer than 13.9 ms** (2 refresh periods at 144 Hz; a live v2 recording, item 12.01), the question of moving to a native client is opened again.

**The deciding measurement for that question.** Do not repeat the analysis. One number is missing: the frame of an up-to-date WoWee, built (MSYS2 UCRT64) and run on this machine in Stormwind with a character of a standard class, taken with the same yardstick against 13.9 ms. The owner's permission is needed: the client connects to their realm. Measure on a machine with no parallel measurements.

### 3.6 What the big options give (computed from the live recording of 27.09)

The baseline is the owner's recording of 27.09, 17:24, before step 21:

- window 1045×900, the owner's settings: lighting 2, grass 130/4, shafts and glow on;
- 2259 frames in 60 s;
- average frame interval 26.6 ms (37.6 FPS);
- median 20.9 ms, which is 3 refresh periods, 48 FPS;
- CPU of the game callback: median 16.5 ms, p95 35.2 ms.

The average frame by the JS profile of all frames (`.runtime/perf-step20/live-1224-report.json`, block `ordinary`):

| Part | ms per frame |
| --- | --- |
| three's `render`, total | 10.8 |
| — shadow pass (`CascadedShadows`) | 3.9 |
| — main pass (`renderScene`) | 4.7 |
| — scene preparation: matrices, culling, sorting, post-processing passes | ~2.2 |
| the renderer's own updates: environment, units, visuals, effects | 5.5 |
| the rest of the game loop: state, native UI, physics, camera | 1.2 |
| FrameXML step (its own rAF) | 1.4 |
| outside JS: DOM style, layout and paint, garbage collection, waiting for the GPU | not measured; 2–4 by indirect data |

For a frame to fit in 2 periods (72 FPS), all of its work must fit in 13.9 ms; a typical frame now takes ~21 ms.
By the test stand's trace the GL calls themselves are 0.64 ms out of the 8.9 ms of `render`: almost all the time goes to three's JS machinery, not to the driver.

The live GPU counter (p50 14.3 ms) is inflated by waiting for the CPU. By the test stand the GPU is busy for 6.3–7.1 ms at 1920×919: enough headroom for 72 FPS, barely enough for 144.

**Each option on its own.** ESTIMATES. Gains of different options do not add up where they hit the same part of the frame.

| Option | What it removes from the average frame | FPS of a typical frame | Hitches and memory | Size | Confidence |
| --- | --- | --- | --- | --- | --- |
| WebGL2, stage S1 (shadows) | shadows 3.9 → 1–1.5: −2.5…−3 ms | 48 (frame ~18 ms) | fewer links of shadow programs | 2–3 wk | medium |
| WebGL2, S1+S2 (shadows, opaque statics, unit bodies) | three 10.8 → 4–5.5: −5…−7 ms | on the boundary: about half the frames 72, the rest 48; ~55–60 on average | programs ~180 → 20–30, fewer linking hitches | 7–11 wk | medium |
| WebGPU through three's `WebGPURenderer` | from 0 to −6 ms: the same per-object path, bundles only for what does not move | 48 … the boundary | — | 16–30 wk and a second renderer for the control profile | low |
| WebGPU, our own GPU-driven renderer (culling on compute, indirect calls, bundles) | three 10.8 → 1–2: −9…−10 ms, 2–4 ms more than the full WebGL2 path | 72 | — | 6–12 months; not available on an http page | low–medium |
| Rendering in a worker (OffscreenCanvas) | removes no work, but a world frame = the render thread only (~16.5 ms instead of ~21) | 48 (the render thread alone is still > 13.9) | the world is no longer held up by FrameXML (up to 9 ms), packet bursts (~3.5 ms), the native HUD and the collection of fengari's heap; ESTIMATE: average 37.6 → ~45–48 FPS | 6–10 wk | medium |
| Lua 5.1 in WASM | FrameXML 1.4 → 0.5–0.7 plus events: −0.7…−1.2 ms | 48 | JS heap −200–250 MB; full collections ~20–30% shorter (INFERENCE); UI loads faster | 3–6 wk | medium |
| Flat arrays | placements −2…−3.5 ms; units another −3…−5 ms in a crowd, but only together with S2 | 48 (without units) | tile-arrival hitches 8–17 → 1–2 ms; −20–80 MB of heap | 4–6 wk + 5–8 for units | medium |
| Compressed textures and binary tiles | ~0 on a typical frame | 48 | spikes from texture uploads (16–60 ms) and tiles 3–8 times smaller; texture video memory ÷4–8; pixels change slightly | 3–6 wk | high for bytes, medium for hitches |
| FrameXML in one WebGL layer | −1…−2.5 ms (the DOM cost on ordinary frames was not measured) | 48 | sync spikes of up to 5.7 ms and ~15.5 thousand DOM nodes go away | 4–20 wk | low |

**Combinations — a typical frame.**

| What is done | Render thread | Main thread | Typical FPS |
| --- | --- | --- | --- |
| Now | ~21 ms, everything on one thread | — | 48 |
| Quick fixes §3.1, shadows inside three (RND-1), environment (ENV-1…5) — no rewrite | 12.5–16.5 | — | on the 48/72 boundary |
| WebGL2 S1+S2 and quick fixes | 10.5–14 | — | 72 in most frames |
| + rendering in a worker | 9–11 | 5–7 | a steady 72 |
| + flat arrays | 6.5–8.5 | 5–7 | 72 with headroom; 144 in the open world |
| + Lua in WASM and FrameXML in WebGL | 6.5–8.5 | 2.5–4 | the interface at 144 too |
| + our own GPU-driven WebGPU instead of the WebGL2 path | 4–6 | 2.5–4 | 144 in a crowd too, if the GPU fits in 6.9 ms |

Conclusions:

- **WebGPU against WebGL2.** Three's JS machinery eats almost all of the `render` time, and the thin WebGL2 path already removes it. On top of that WebGPU gives another 2–4 ms only in the variant with GPU-driven rendering, and it is needed only for the goal "144 in a crowd". Three's `WebGPURenderer` by itself guarantees no gain; the two-day test from ARC-8 checks this.
- **The worker** does not speed up the median while the render thread is heavier than 13.9 ms. Its benefit is hitches, and paired with the WebGL2 path, a steady 72.
- **Lua in WASM, compressed textures and binary tiles, FrameXML in WebGL** barely move a typical frame. They are about hitches, memory and the main thread.
- The baseline was taken before step 21 and in a 1045×900 window. A fresh recording on a build with MEM-1 may shift all the figures. A prototype from §3.3 turns each estimate into a measurement.

## 4. The catalog by area

### 4.1 Rendering (RND)

**RND-1. Shadow pass from a list of casters.** Structural · deepens the shadow plan and the "shadow bucket on layer 29".
- **Where:**
  - `CascadedShadows.ts:445–486`: `original.call` at :474 hands every cascade the whole scene;
  - three's `renderObject` and `three.module.js:9556–9618`: recursive traversal, a sphere per caster, a call per caster;
  - the shared `_depthMaterial` and its clones (9467–9554);
  - `#shadowOnlyToggle` (~4524) shows the shadows every placement that is retained but not admitted.
- **Mechanism.** Two view cascades per frame, each traversing all visible nodes. Casters come in graph order, so the depth materials of skinned, instanced, ordinary and cloned casters alternate. Hence 10–28 re-parameterizations per frame and ~87 KB of `getParameters` garbage per frame in motion. Shadow copies are drawn one by one: in world-crowd-64 there are 105–351 environment shadow calls against 77 in the main pass. Live, the self time of the shadow `renderObject` is 1.1 ms per frame.
- **Proposal.**
  - (a) A synthetic root with a maintained flat array of casters, sorted by (kind, depth variant, geometry).
  - (b) Do not draw a caster in cascade 1 if its footprint in light space lies entirely inside the inner square of cascade 0 (edge 0.08). Extend the far depth of cascade 0 by ~200 yards.
  - (c) Static opaque casters (M2 batches without alpha test, WMO proxies, shadow copies) go into depth `BatchedMesh` objects with positions only and their own `customDepthMaterial`.
  - (d) `colorWrite=false` on the depth materials: three's shadow target has an unused RGBA8 attachment (`three.module.js:9302`).
- **Effect:** 3.7 → ~1.8–2.2 ms live, −~90 KB per frame. Measure by `worldSubmission.partsMs.shadow*`, `sceneStats.shadowDraws` and `parameterDerivations.byPass.shadow`.
- **Risk.** (b) and (c) change bits of the shadow map at sub-texel edges. This concerns only the enhanced profile: the control profile has no shadows. The list must reproduce ancestor visibility and retained meshes, and the warm-up needs the batched depth variant.
- If the prototype shows that three's path still dominates, the next step is ARC-1 S1.

**RND-2. Retained submission of the world inside three.** Rewrite · new. Described as variant R1 in ARC-1.

**RND-3. WMO rooms as one multi-draw per model and material.** Structural · new.
- **Where:** `#wmoGroupMesh` (~10872) makes a mesh per room with an array of materials, one per run. `WmoGeometry.ts:71–74` — a geometry group per run. `#wmoRunMaterial` (~10917) already shares materials by model and index.
- **Mechanism.** The city census: 371 environment calls from 259 visible meshes with 1469 groups and 165 materials, ~2.2 calls per material. INFERENCE: these are mostly WMO runs.
- **Proposal.** One `BatchedMesh` per (WMO model, run material) with all the loaded room ranges. The placement matrix is on the batch, the instances are identity. Room demand and portal selection become `setVisibleAt`, giving one `multiDrawElements` per material. Batch the building proxies the same way. Check for `WEBGL_multi_draw` on site; without it three runs a loop.
- **Effect:** 371 → ~165 calls; −0.3–0.5 ms on the test stand and −0.6–1.0 ms live, less the per-instance culling of `BatchedMesh` (~0.1–0.2 ms).
- **Risk.**
  - The attribute set must be the same: rooms without interior runs need a color attribute added.
  - Hooks that read `modelMatrix` must take `batchingMatrix` into account.
  - The order of coplanar runs of one material may change: check with a pixel comparison.

**RND-4. Fewer shader programs.** (a) Quick, (b) structural · new.
- **(a) Wind.** `VegetationWind.ts:280` appends a profile of five numbers to the program cache key, and the same numbers are baked into the GLSL (:286–311). In world-crowd-64, 60 of the 144 programs are wind variants; they collapse to 5 (37 profiles). In the city it is 36 of 124. The numbers should be passed as material uniforms, leaving only a tag in the key.
- **(b) Lambert base.** World-lit M2s and WMOs are built on `MeshStandardMaterial` (`ModelBuild.ts:1100–1101`, `#wmoRunMaterial`), although `WorldLighting.ts:305–434` replaces three's lighting entirely. Of the programs, 68–86 are "physical, STANDARD". Build them on `MeshLambertMaterial` with the same light body, as is already done for the terrain.
- **Why.** Every new program means assembling the source in JS (in one freeze window `unrollLoops` took 32 ms) and linking. A program that was not warmed up blocks the `WebGLUniforms` constructor for 83–90 ms (the live windows at 48.0 and 52.6 s).
- **Effect:** −55 programs outdoors (−38%), fewer linking hitches while streaming in, ~55 fewer program switches per frame (~0.1 ms).
- **Risk.** (a) the float32 values are the same, and wind exists only in the enhanced profile. (b) touches the control profile: it needs a proof of byte-for-byte equality (Standard only adds a zero specular term) and an edit of the `instanceof MeshStandardMaterial` checks (~4397, ~4485).

**RND-5. A package of quick fixes in three's path.** Quick · new.
- **(a) Texture matrices.** On every material switch three calls `texture.updateMatrix()` for `map` and `alphaMap` (`three.module.js:14978–14988`). World textures have `matrixAutoUpdate` on; it is off only for transformed ones (`ModelBuild.ts:1168`). By the trace, `refreshUniformsCommon` is 475 µs of self time per frame. The fix: compute the matrix once and turn the auto-update off.
- **(b) Array setters.** `FloatUniformSetters.ts:208–219` covers only single vec/mat and arrays of vec4/mat4. The other arrays go through three's `flatten` and are sent on every program switch, ~200 times per frame (`flatten` is 156 µs per frame). Add vec2/vec3/float/mat3 setters with comparison.
- **(c) Two passes of transparent objects without re-parameterization.** A transparent two-sided material without `forceSinglePass` switches its side with `needsUpdate` twice per call (`three.module.js:18127–18137`). Instead, use two twin materials, BackSide and FrontSide, both with `forceSinglePass`, on duplicated groups. The "back first, then front" order is preserved.
- **Effect:** −0.4–0.7 ms live, −85 KB per frame.
- **Risk:** in (c) the animation tracks and the fade copies must update both twins. Check glass and blended doodads with a pixel comparison.

**RND-6. The far cascade is redrawn periodically.** Structural · new.
- **Where:** `CascadedShadows.ts:363–378`, `LightingQuality.ts:230`.
- **When it is redrawn.** The 2048² map is updated every 30 frames, that is, 4.8 times per second at 144 Hz. Also after the light plane moves by 10 yards (~1.4 s of running, ~0.7 s mounted) and when the set of far casters changes. Each time the scene is traversed again and all far casters within ~220 yards are drawn.
- **Proposal.** Update by time and skip if nothing changed. Draw into a back map over K slices and swap the map atomically together with its matrix. Combined with RND-1(c) this is 1–3 calls.
- **Effect:** the periodic 1–3 ms spike goes away. Not measured: `shadowCascadeStats` needs to be added to the live recording.

**RND-7. Periodic full traversals for the sake of shadow flags.** Quick · new.
- **What happens.** `#syncSceneryShadows` (~4379) on every 30th light submission traverses all retained environment nodes: 2012 nodes and 1114 meshes in the city, 3416 and 1705 in the crowd. For each it does `materials.every(instanceof…)`, `getMaxScaleOnAxis` and layer switching. `#shadowOnlyToggle` also traverses the whole environment in every shadow frame.
- **Proposal.** Set the flags when a node is attached and traverse only the terrain. Keep a separate list for shadow copies (the idea of the shadow bucket on layer 29 from step 21).
- **Effect:** the periodic 0.3–0.8 ms spike goes away.

**RND-9. A UBO for world light, fog and local lights.** Structural · new.
- **Where:** `WorldLighting.ts:282–295` and :491, plus three's fog uniforms.
- **Mechanism.** These uniforms are walked again on every material switch. By the trace, per frame: `upload` 199 µs, `setValue` 130, `refreshFogUniforms` 189, `markUniformsLightsNeedsUpdate` 117. The view-space arrays of local lights change every frame and are sent for every program.
- **Proposal.** `material.uniformsGroups`: in r185 this works on any material, and a group is updated once per `render` call.
- **Effect:** −0.2–0.5 ms, the values are the same.

**RND-10. An atlas of shadow samplers.** Structural · new. Now an array of three shadow maps is bound on every lit call (`three.module.js:18612–18619`). Proposal: one depth atlas and UV rectangles in the UBO from RND-9. Do it together with RND-1 or ARC-1. Effect −0.1–0.2 ms.

**RND-11. The middle cascade every other frame.** Quick · a planned option, a **quality trade-off**.
- **Where:** `CascadedShadows.ts:343–353`.
- **Effect:** −0.5–0.8 ms live.
- **Price:** on a fast turn the mid-range shadows lag by a frame.
- **Owner's decision:** they asked to look for headroom inside the shadow pass without lowering quality.

**RND-12. The scene's matrix traversal.** Quick · new.
- **Mechanism.** three calls `scene.updateMatrixWorld` on every `render` and recursively walks all children. Rooms attached after the freeze, as well as terrain and water meshes, recompute their matrices every frame: the city census has 157 such environment nodes.
- **Proposal.** `scene.matrixWorldAutoUpdate=false` and an explicit update of the dynamic groups; freeze rooms when they are attached.
- **Effect:** −0.05–0.2 ms.
- **Risk:** a dynamic node that was missed will stay frozen.

**RND-13. The post-processing chain is 20 `render()` calls.** Structural · new.
- **Where:** `#composeFullscreenGlow` (~7319) and `CinematicPost.ts:1276–1398`.
- **Composition at the owner's settings:** glow 3 calls, AO 2, bloom 11 (`BLOOM_LEVELS` 6), shafts 3, composite 1. Each call repeats the state setup, the traversal, the sort, `setupLights` and the VAO reset.
- **Proposal:** one pass executor — either a single `render` over ordered quads with the target switched in `onBeforeRender`, or raw GL.
- **Effect:** −0.2–0.4 ms CPU, the pixels are the same.

**RND-14. The sky is drawn separately into the MSAA target.** Quick or structural · new.
- **Mechanism.** After the sky (~7156) three resolves MSAA with a copy and invalidates the MSAA color and depth. Then the world is drawn on top with `autoClear` off, while by the specification the buffer contents are undefined at that moment. INFERENCE: this works only because the driver ignores the invalidation.
- **Proposal:** put the dome and the skybox into the world `render` with the lowest `renderOrder` and depth writes off.
- **Effect:** one call and one MSAA resolve fewer (~0.1 ms GPU), and the undefined behavior goes away.

**RND-16. Texture arrays and batched rendering of static M2s.** Rewrite · **differs from the rejected step 18**: it merges materials with *different* textures.
- **Mechanism.** `ModelBuild.ts` creates a material per batch; step 18 found 255 environment materials for 254 states.
- **Proposal.** A `TEXTURE_2D_ARRAY` per (state × size class), a `BatchedMesh` per state, the layer chosen by batch id in the vertex shader. Alpha-tested casters in the shadows are batched too.
- **Effect:** city calls of environment, instances and local light 429 → ~40, ~250 fewer material switches. That is −1.5–2.5 ms live, and there is no first draw of each new material.
- **Risk:** array memory, mip generation, matching anisotropy, complexity.

**RND-17. Culling occluded objects outdoors.** Rewrite · new.
- **Now:** portals cull only indoors (~10719).
- **Proposal:** asynchronous occlusion queries with a frame of delay, or software rasterization of masks in a worker.
- **Effect:** 20–40% fewer calls in a city (not measured).
- **Price:** objects appear a frame late on a fast turn.
- **29.09: demoted.** The original client does not use occlusion queries for the world, only for the sun, the moon and halos; culling there is the frustum, WMO portals and software planes (§9).

**RND-18. The warm-up budget.** Quick · new. `ProgramWarmup.ts:103, 446–454` allows up to 3 ms per frame after the first batch; while streaming in, this alone pushes a frame past the period. Take the budget from the frame's measured headroom; this is part of ARC-5.

**RND-19. The canvas's MSAA is unused under the post-processing chain.** GPU only · new.
- **Mechanism.** The canvas is created with `antialias:true` (~4119), while the chain has its own 4× target (~7538). The composite fills a 4× framebuffer, which is resolved once more on presentation; that is ~15 MB of bandwidth per frame.
- **Proposal:** create the context without antialias and compare the bytes of the control profile.
- **Effect:** ~0.1 ms GPU.

**RND-20. A unit's rigid attachments into its body.** Rewrite, high risk · **differs from C7**: merging within one unit, not instancing between units.
- **Mechanism:** in the city there are on average ~7 main and 4.6 shadow calls per unit.
- **Risk:** it breaks animated items, items with particles and sheathing changes.
- **Order:** after UNT-1.

RND-8 (bone palettes) is merged into UNT-12, RND-15 (particles) into UNT-4, RND-21 (tools) into NET-22, RND-22 (WebGPU) into ARC-8.

### 4.2 Units, animation, effects (UNT)

What a unit still costs the main thread after the pose worker:
- animation clocks and transition logic: `render.units.pose` averages 1.25 ms in slow frames, up to 6.35 ms;
- appearance bookkeeping: `render.units.appearance` 0.65 ms, p95 2.2;
- bone reads that force a job to be finished immediately;
- uploading a 16 KB palette per rig;
- drawing: ≥3 body calls in the main pass and in each of the two cascades, plus equipment. Live, ~9.3 µs per skinned call in the main pass and ~3 µs in the shadow pass.

Riders with their mounts, strafing units and all the rigs of spell visuals are posed entirely on the main thread.

**UNT-1. One unit body call per pass: a material with texture slots.** Structural · **differs from the rejected** C7 (identical assemblies), step 18 (bitwise equal materials) and the shadow proxy of step 21 (only adjacent groups of one state): here passes with *different* textures are merged, so it also works for players' unique appearances.
- **Where:** `ModelBuild.ts:569 sameBatchMaterial` and `:600 gatherEqualBatches` leave one group per texture state: DwarfMale has 3 of them, HumanMalGuard 5.
- **Proposal.**
  - For assemblies whose passes differ only in the texture and in the "opaque or alpha-key" mode, a material with 4 texture slots and a vertex attribute `slot`. Alpha test and color are per slot.
  - One geometry group in `gatherEqualBatches` order and a matching `customDepthMaterial`.
  - Sample in uniform control flow (`textureGrad`, or sampling all slots and then selecting).
- **Effect.** In crowd-64 unit calls go 192 → 64 in the main pass and 144 → 48 in the shadow pass. That is −1.2–1.8 ms per crowd frame live and −0.6–1 ms on the test stand.
- **Measure** by `mainSkinnedDraws`, `shadowSkinnedDraws` and `mainMaterialSwitches` and by a pixel comparison.
- **Risk.**
  - `discard` in the shared shader turns early depth off, a small GPU price.
  - A new program per model family requires an entry in the warm-up together with its depth variant.

**UNT-2. Pose spell and aura rigs like units, do not pose hidden ones, share geometry.** Structural, the first steps are quick · new, deepens C3 · **differs from the rejected C5**.
- **Where:**
  - `#updateVisuals` calls `mixer.update` and `applyGlobalSequenceBones` (~6695) before it is decided whether the visual is visible (~6714).
  - `applyBillboardBones` → `AnimatedModel.ts:1558` does `updateWorldMatrix(true,false)` for every billboard.
  - `#updateEffects` traverses the rig once more (`root.updateWorldMatrix(true,true)`), and the draw pass a third time.
  - Every cast builds its own geometry (new GL buffers), template and rig.
  - Skinned meshes of visuals are not culled (`frustumCulled=false`), and aura visuals live for as long as the aura lasts.
- **Proposal.**
  - (a) For hidden visuals and visuals without an anchor, accumulate the elapsed time and pose them on the next visible frame, like `stepUnitAnimationClock`. Give the meshes of visuals a sphere from the WVM bounds and turn culling on.
  - (b) Send visual rigs through `#flatPose` in the worker.
  - (c) One shared prototype per model path with shared geometry and template, with reference counting.
- **Effect:** together with UNT-4 it targets `render.visuals` (3.4 ms on average, 14.1 at worst). The rigs account for 1–2 ms in a crowd with auras. Fewer geometry uploads in combat: one freeze window is "geometry +11" in a frame.
- **First add the sub-phases** `visuals.rigs`, `visuals.effects`, `visuals.particles`.

**UNT-3. A head start for the pose worker and reading individual bones.** Quick · deepens step 17.
- **Mechanism.**
  - `draw()` publishes pose jobs (`#updateUnits`) only after the terrain, environment, ground and objects.
  - Bone readers (`#attachmentBone` → `SharedPose.sync` → `complete`) force the job to finish. If it has not started, the page computes it itself. If the worker is computing it, the page waits up to 0.3 ms and computes it too.
  - In one live window `computePoseJob` took 18.3 ms of self time on the main thread.
  - The page starts 1 worker unless `?poseworkers=N` is set (`PoseEngine.ts:577`, `pagePoseEngine`).
- **Proposal.**
  - Call `#updateUnits` right after `#syncSun`: nothing before it reads `#units`.
  - 2 workers by default.
  - In the emitter and light readers compute only the bones needed, with a cache per rig and frame.
  - Write `poseWorkerStats()` into the live recording.
- **Effect:** the "stolen" jobs disappear, −0.2–0.8 ms on rig traversals. The result is byte-for-byte the same.

**UNT-4. Particles: batched calls, simulation in a worker.** Structural; GPU particles are a rewrite · new, a candidate from the WoWee analysis.
- **Where:**
  - `ParticleRender.ts:229–318`: a geometry, a material and a mesh for every emitter, `frustumCulled=false` (:314), three buffer uploads per emitter per frame (:369–371). 85 materials for 30 states.
  - `Particles.ts`: an object, two arrays and a closure per birth (:691); 256 small arrays per emitter build (:822); `edges.shift()` for ribbons (:1161); a closure per ribbon quad (:1239).
- **Proposal.**
  - (a) One dynamic buffer and one call per (blend, fog, texture). Additive ones do not depend on order; merge alpha-blended ones only when adjacent by id. A shared index buffer, interleaved attributes, materials by the key (texture, blend, fog, glow).
  - (b) A particle worker over flat arrays, with the same formulas and a numeric RNG state, which gives bitwise the same quads.
  - (c) Closed-form particles on the GPU; the picture will change.
- **Effect:** 100–200 emitter calls → 20–30, −0.6–1.2 ms. The simulation, 200–350 ns per particle, that is, 1–1.5 ms at 5000 particles, leaves the main thread.
- **Risk:** in (a) ±1 least significant bit in the sRGB glow target.

**UNT-5. Culling skinned units by cascade.** Quick · deepens the shadow plan.
- **Mechanism.** `AnimatedModel.ts:1342` sets `frustumCulled=false` on every mesh of a unit, mount and visual, so three draws every group of such a caster into every cascade. At quality 2 there are 24 casters within 60 yards, and the per-frame cascades are split at 28 yards. Attachments are already culled.
- **Proposal.** An explicit model-space `boundingSphere` from a radius that accounts for equipment and mount (`#unitVisibilityRadius` already computes it), with a margin, and culling turned on. Where the radius cannot be computed, leave it as is.
- **Effect:** unit shadow calls −30–45% (144 → ~85–100), −0.15–0.4 ms live. Byte-for-byte the same with a conservative sphere.
- **Risk.** Large animations may leave the sphere, so the margin must be generous. The sphere must not be left `null`: otherwise three computes it once from the posed vertices and remembers it.

**UNT-6. Riders, mounts and strafing back onto the worker.** Structural · deepens the "not done" of step 17.
- **Where.** `mount?.skinned === undefined` (~12701) keeps a rider out of the worker, so the rider and the mount are posed on the main thread through `FastPoseState`. A strafing unit goes to three's full path.
- **Proposal.**
  - A chain of jobs: the mount first, then the rider from the saddle.
  - The strafing turn is a quaternion step after blending.
- **Effect:** ~50–70 µs per rider and ~90 µs per strafing unit; 20 riders in a city are −1–1.4 ms.
- **Measure:** the test stand needs a crowd of riders; its crowds now contain only NPCs.

**UNT-7. Animation clocks without three's actions, bones only at the attachment points.** Structural · deepens C3/C4.
- **Mechanism.** A unit's first clip creates interpolants, a PropertyBinding with regular-expression parsing and a PropertyMixer per property: Stand has 189 bindings, Run 216. `instantiateSkinned` creates 228 `RenderBone`, each with 2 event listeners.
- **Proposal.**
  - A `ClockAction` with exactly the API the renderer uses and three's formulas.
  - Bind tracks lazily, only when falling back to three's path.
  - Create bone objects only for the sockets.
- **Effect:** −0.3–1 ms on the first playback of a clip, ~2500 fewer heap objects per unit.

**UNT-8. Shared vertex buffers for appearances and casts of one model.** Structural · new.
- **Mechanism.** `ModelBuild.ts:767–777` creates new `BufferAttribute` objects over the same WVM arrays for every assembly, and every new appearance uploads the vertices again (HumanMale ~346 KiB).
- **Proposal.** A WeakMap from model to attributes; only the index buffer is per assembly. Detach the shared attributes before `dispose()`.
- **Effect:** −0.25 MB of upload per new appearance, −15–20 MB of video memory with 64 appearances.

**UNT-9. The character atlas without copies on the main thread, and off it.** Quick and structural · new.
- **Now.** `readBoundedCharacterAtlasImage` (`CharacterAtlas.ts`, ~1484) reads the stream in JS, joins the chunks with a copy and copies once more into a `Blob`. In one live window this took 32 ms. `#build` draws 5–13 layers on a main-thread canvas. The same kind of read is in `Terrain.ts:2234` for models and animation files.
- **Quick:** `createImageBitmap(await response.blob())` when `content-length` is within the limit.
- **Structural:** loading, decoding and drawing in a worker with OffscreenCanvas, then `transferToImageBitmap`.
- **Risk:** alpha premultiplication; compare the atlas pixels.

**UNT-10. Allocations per unit per frame.** Quick · deepens the garbage item.
- **What is allocated:**
  - the `#unitKey` string;
  - a new Map, strings and `toString(16)` in `#updateAttachments`;
  - `mountNesting` and the offset Vector3 in `#seatRider`;
  - `unitAppearance({…})`;
  - the pose literal, the gait-speed object;
  - two objects in `poseAnimation`.
- **Proposal:** memoization by interned appearance, persistent tables and reusable objects.
- **Effect:** ~60–100 KB per frame, −0.2–0.4 ms.

**UNT-11. Bookkeeping of spell visuals every frame.** Quick · deepens the garbage item (`#updateEffects` is 144 MB over 20 s of the route).
- **What happens:**
  - `visualEffectPhaseKey` is built 8–10 times per visual per frame, and it converts a double to a string;
  - 4 Sets and 2 arrays of objects;
  - a sort through `localeCompare`;
  - `modelOwnTexturePaths` and `textureUrl` for every texture every frame.
- **Proposal:** cache the keys on the visual, use flags with a frame number instead of Sets, keep per-model URL lists in a WeakMap.
- **Effect:** −0.2–0.5 ms at 50–100 visuals.

**UNT-12. One palette texture for all posed rigs.** Structural · new · **differs from C7**: the main thread does not copy palettes. RND-8 is merged here too.
- **Mechanism.**
  - `AnimatedModel.ts:214–232` creates a 32×32 RGBA32F `DataTexture` (16 KB) per rig with `needsUpdate` on every posed frame.
  - Every three upload is a string key (`getTextureCacheKey`), 4 `texParameteri` and a `texSubImage2D`.
  - In the city there are 100 skeleton updates per frame; by the trace `uploadTexture` is 354 µs and `texSubImage2D` 209 µs per frame.
- **Proposal.**
  - All palettes are subregions of one buffer under one `THREE.Source`: three shares one GL texture per Source and uploads it once per version.
  - Pass the per-call palette offset through an element of `bindMatrix`/`bindMatrixInverse`, which is sent on every skinned call anyway.
  - Compact palettes: 97 of 228 bones are used, which is 20×20 texels and −60% of the bytes.
- **Effect:** 64 uploads → 1, −0.2–0.6 ms. A prerequisite for ARC-3.

**UNT-13. Units with emitters are never culled.** Quick or structural · deepens PERFORMANCE_ROOT_CAUSE §3.
- **Where:** `#unitVisibilityRadius` gives up on any model with emitters.
- **What follows from it:** such a unit is admitted even behind the camera, drawn, casts a shadow, is posed as "important", and its emitters are simulated without a `node.visible` check (game objects have one).
- **Proposal:** a radius that accounts for the emitters (position + speed × lifetime + birth area); do not simulate the emitters of hidden units, only accumulate their clocks.
- **Risk:** trails that enter the frame from beyond the edge.

**UNT-14. Pose programs compute all attachment points.** Structural · deepens C4.
- **Where:** `#flatPose` adds all the file's attachment and emitter bones: HumanMale has ~182 bones against 99 for the drawn geometry.
- **Proposal:** build the program from the attachments actually used; a new anchor should extend the cached program instead of moving the rig to three's path forever.
- **Effect:** −45% of the bone work per character job.

**UNT-15. Nameplates and the overhead overlay.** Quick · new.
- **Now.**
  - `NamePlate.ts:415 drawPlate`, per plate per frame: 3–4 font changes, 2–6 `measureText`, 4–8 text stroke and fill calls, string garbage from `fitPlateText` (17 ms in one window).
  - The full-screen canvas is cleared every frame (`SimpleScene.ts:323`).
  - `HeadOverlay.ts` reads `style.transform` back every frame.
- **Proposal:** cache a caption sprite per unit by the key (name, level, rank, scale, flags); per frame only `drawImage` and the bars; remember the written transform instead of reading it.
- **Effect:** the `scene` section 0.42 → ~0.15 ms.

**UNT-16. A target change rebuilds the portrait.** Quick · new.
- **Where:** `PortraitRenderer.ts:848–853` clones all the materials and builds a new rig, and the warm-up queue is drained synchronously only after the render that linked the programs inside the frame.
- **Proposal:** an LRU of 4–8 portrait roots; warm up the portrait's programs when a unit becomes a likely target.
- **Effect:** target-change hitches go away (INFERENCE: 1–5 ms).

**Not recommended.** There is no need now to bake animations into textures or compute poses on the GPU: the pose math is already off the main thread. Baking would change the blending (linear interpolation of matrices is not quaternion slerp) and costs ~10 MB per skeleton for the 17 basic clips.

### 4.3 Environment, streaming, collision (ENV)

The reviewer's count over `data/visual-tiles/0/*.json` at the Trade District of Stormwind (−8835, 634):
- a footprint of 810 yards radius is 14 tiles, 34.8 MB of JSON, 85,855 placements;
- 16,543 of them are unique: 9352 interior doodads, 7130 outdoor M2s and 61 WMOs;
- in the 9 central tiles all 49,604 duplicates are byte-for-byte identical.

The figure 42,797 from step 21 was taken at another point or on older data.

**ENV-1. Every tile arrival rebuilds the whole footprint, and tiles carry 5.2 times duplicates.** (a) quick, (b) structural · new.
- **Where:**
  - `Terrain.ts:1079–1119`: `objectsAround` merges all tiles into a new Map and array on every generation change; the generation changes on every arrival and eviction;
  - `WorldRenderer3D.ts` (~9160) builds a new `EnvironmentSpatialIndex`;
  - `EnvironmentSpatialIndex.ts:58–105`: a frozen record and a string cell key per object; `:170–194` — a Set of the whole pool, a sort and a map;
  - `EnvironmentTileDecode.ts:41–57`: JSON parsing and cloning in chunks of 256 objects.
- **Measurement:** in the live windows `objectsAround` 12.1 ms and the index constructor 17 ms.
- **Mechanism.** 14 tiles arrive one at a time, which is 14 full rebuilds. WMO doodads repeat in every tile the building overlaps. The 64-tile cache holds the copies (INFERENCE: 20–80 MB of heap). The objects have five property layouts, and the hot loops are megamorphic.
- **Proposal.**
  - (a) Serve a non-WMO placement only in the tile that contains its point, and intern `name`. This is safe: any retention radius is ≤ 810 yards, so an object's own tile is always inside the footprint. Do it on the gateway: it knows which tiles exist.
  - (b) An index by tile and class in typed arrays in a worker; combine tiles at query time, `objectsAround` returns a list of tiles rather than a merged copy.
- **Effect:** arrival hitches 8–17 → 1–2 ms; merging and cloning work ÷5; heap −10–20 MB per 14 tiles.
- **Measure:** city-arrival, a teleport, the live maxima of `query` and `render.env`. A parity test of the object set is needed.

**ENV-2. Eviction rebuilds all pins every frame, and freeing is proportional to the cache size.** Structural · deepens the `#pressureIndex` item.
- **Where:**
  - `#evictWmoResources` (~11640) calls `#wmoGroupBorrowers` and `#legacyResourceBorrowers` every frame, and each builds new Sets over the whole environment, game objects and units;
  - `WorldMaterialCache.ts:301–376` (`commitPins`) — two LRU delete/set pairs per pin, `#pressureIndex()` twice per frame, `[...entries]` copies;
  - `TextureLoad.ts:846–859` — a frozen record and an array for every texture in the cache;
  - `BuiltModelCache.ts:176–224` — a rebuild of a Set over all models on every eviction.
- **Why almost always.** INFERENCE: in a city eviction is needed in almost every frame — 561 model names in 9 tiles with a limit of 256.
- **Measurement:** `render.evict` 0.6–0.9 ms in most long frames and 1.9–3.5 in several; `disposeEvictedBuiltModels` — samples of 16 and 15 ms.
- **Proposal.**
  - Count borrower references on attach and detach; the LRU order is the order in which counters reached zero.
  - Evict only when over budget and only entries at zero.
  - Maintain the pressure index incrementally, with a fast exit if neither the pins nor the loader's revisions changed.
  - Raise the model cache limits 256 → 1024: 64 GB of RAM, 16 GB of video memory.
- **Effect:** `render.evict` < 0.1 ms, spikes < 1 ms, −100–150 KB per frame.
- **Risk:** a counting error is a use after free, that is, wrong textures. Keep the old scan as a check in the tests.

**ENV-3. The reselect every 4 yards scans the whole footprint, and admission classifies a candidate four times.** Structural · deepens the item about selection closures and `environmentObjectVisibleInFrustum`.
- **Where:**
  - `WorldRenderer3D.ts` (~9165) → `environmentCandidates` and `environmentResidentsInRange`: two full passes over the pool;
  - `selectEnvironmentAdmission` (~1175–1255): four `pick` passes, each computing the tier again, joined through spread;
  - six frustum planes are tested for every candidate.
- **Mechanism.** Of the 9352 interior doodads only 359 are within their 60 yards, but each is checked twice per reselect. Crossing the border of a 128-yard cell re-sorts the whole pool.
- **Measurement:**
  - self time of `#updateEnvironment` in samples is 17–31 ms, `stableBoundedTopKWhere` — 17 ms;
  - by the allocation profile `environmentObjectVisibleInFrustum` is 77.6 KB per frame, 9.4% of all garbage, although its body allocates nothing. INFERENCE: number boxing in a call that is not inlined.
- **Proposal.**
  - Separate indexes by class, each with its own radius: interior ones 120 yards, outdoor M2s by retention bands, WMOs 810.
  - Compute an object's range once, in a flat array.
  - Candidates are split by tier right away, the planes are tested once per call, records and result arrays come from a pool.
- **Effect:** reselect ÷3–6, admission ÷2–4, −95–100 KB per frame.
- **Risk:** a test is needed that the admitted arrays are identical with the order preserved.

**ENV-4. 7–10 full traversals of the retained placements every frame.** Structural · deepens the item about rebuilding membership.
- **Where:**
  - the membership loop over `entries` every frame and a Set rebuilt on every admission (~9219–9237);
  - `#updateFixtureLights` traverses everything retained, a `Math.hypot` per fixture; `modelFixtureLights` — 32 KB per frame;
  - `#updateEffects`;
  - `#poseDoodads`, which in addition builds the same frustum a second time;
  - `#updateVegetationGrowth`;
  - `#shadowOnlyToggle`: `nodes.length = 0` drops the array's storage, 38.5 MB over the route;
  - `#syncSceneryShadows`.
- **Scale:** up to 1752 admitted placements are retained plus up to 960–1080 warm hidden ones.
- **Proposal.**
  - Skip the membership loop if neither the admission nor the resident array changed.
  - Maintain category lists on transitions (with emitters, with fixtures, skinned, growing, WMO, shadow-only), ordered by insertion number so that the order matches the present one.
  - Compute a fixture's range in advance, frame numbers instead of Sets, `forEach` instead of destructuring iterators.
- **Effect:** −0.4–1 ms, −200–400 KB per frame.

**ENV-5. `#updateInstances` rebuilds all buckets on any admission toggle.** 1–2 days · new, develops step 21/13.
- **Mechanism.** The rebuild (~9712–9817) traverses everything retained and for every bucket rewrites matrices and colors, recomputes the sphere and uploads the whole buffer. Copies in small buckets are registered in the warm-up again; a bucket that fell below the minimum is freed. In a live window `onInstancedMeshDispose` took 17 ms.
- **Proposal.**
  - A "dirty" flag per bucket, members ordered by insertion number: the sphere sets the sort depth, so the order must match.
  - Keep an emptied mesh hidden for ~120 frames.
  - Register the plain variant only on a real transition to ordinary drawing.
  - `addUpdateRange(0, count*16)`.
- **Effect:** −0.3–1 ms in turning frames.

**ENV-6. Grass is reseeded and uploaded whole every 4 yards without culling.** Deepens "grass by sectors".
- **Where:** ~10088–10207; `frustumCulled=false`; a full buffer re-upload. The capacity is rounded to a power of two, so an upload can be twice the size of the data. The live `groundCoverDrawn` is 40,000 at every point of the recording.
- **Quick:** update ranges for `count` instances only.
- **Structural:** 33-yard sector blocks inside the same `InstancedMesh` with a slot allocator; the work happens on crossing a sector, not every 4 yards. An early exit in the vertex shader for off-screen tufts. 16-byte packed instances.
- **Effect:** rebuild ÷8–15, upload ~2.6–5 → ~0.3 MB per step, GPU vertex work for off-screen tufts −60–70%.
- **Risk:** the field boundary and the instance order change (13 of the 484 grass models are blended). The control profile keeps density 1, so a switch in the settings or the owner's consent is needed.

**ENV-7. `#updateWmoGroups` traverses every group of every admitted WMO every frame.** Quick · deepens the plan.
- **Mechanism.**
  - The group set is recomputed on any player movement, with a `Math.hypot` per group.
  - Every frame there is a `new Set(selected)`, a key string per group and an LRU touch.
  - Indoors the portals are checked for every group every frame.
  - The Stormwind WMO has 286 groups.
  - By the profile, ~10.7 KB per frame.
- **Proposal.**
  - Compute group boxes and ranges once in typed arrays, compare squares.
  - Recompute only after a shift larger than the minimum gap (or 1 yard).
  - A `Uint8Array` mask instead of a Set.
  - Compare with the saved `entry.cacheKey` without touching the LRU.
  - A fast exit when nothing changed; a cache of portal validity per model.
- **Effect:** O(1) in most frames, −30–120 KB per frame in Stormwind.

**ENV-8. A streaming worker owns decoding and geometry preparation.** Rewrite, 1–3 weeks · new, develops the WVA worker.
- **Now.** Models are decoded on the main thread (`Terrain.ts:1664`), WMO groups too (:1591/1602), with a traversal for the residency cost. `Wvm.ts:520–546` copies every element through a DataView. Main-thread budgets: WMO geometry and terrain with water 1.5 ms each, collision 4 ms.
- **Quick:** the decoders return aligned typed views over the response buffer.
- **Rewrite:** a worker pool that does fetch → decode → residency cost → bounds → WMO, terrain and water geometry → collision transforms → grass cells and hands back transferables. The main thread only wraps the result in a `BufferGeometry`.
- **Effect:** frees 1.5–5.5 ms in streaming frames.

**ENV-9. The water rebuild outlives the young generation and is promoted to the old one.** Structural · new.
- **Mechanism.** The cache keys in `#waterGeometrySteps` (~9014) are numbers ≥ 2^51, that is, each is boxed. A tile has at least 16,384 ground keys, a table of ≈229 KB; number arrays are built with `push`. The generator yields every 4 rows, so all of this lives between frames. Measured: 87 MB over the route, 32 KB per frame on average, in spikes per tile.
- **Proposal:** sampling over a fixed grid (row, column) in reusable typed arrays, the output into a single `Float32Array` with one slice.
- **Effect:** together with ENV-1 and ENV-3 −50–60 KB per frame in motion, mostly old generation, so full collections are rarer.

**ENV-10. Demand calls to `EnvironmentClient` per placement every frame.** Quick · new.
- **Now.** `model()` is called for every admitted placement every frame: a Set add, a Map get and an LRU delete-insert. `begin/endResourceFrame` (`Terrain.ts:896–918`) creates 6 collections per frame, three of which are unused.
- **Proposal:** keep the resolved model on the placement record, touch an LRU key at most once per frame, intern the names. For touching the cache see MEM-2.
- **Effect:** −0.1–0.3 ms, −20–60 KB per frame.

**ENV-11. `delete` puts hot objects into V8's dictionary mode.** Quick · new.
- **Where (checked):** `delete rendered.growthStartedAt/growthTotal` (~9464) when growth completes; `delete` on fields of units (~5089–5112, 7660, 7700) and placements (5933, 8641, 8854).
- **Mechanism.** Every grown tree becomes a hash table for all later traversals. On top of that `RenderedEnvironment` conditionally adds about 25 optional fields.
- **Proposal:** a class with all its fields initialized in the constructor; `= undefined` instead of `delete`.
- **Effect:** −0.1–0.4 ms per frame in forests and crowds.

**ENV-12. Doodad animation on main-thread mixers.** Structural · new.
- **Mechanism.** Up to 48 `mixer.update` calls and bone passes per frame (~9651–9696), plus a re-upload of the bone texture on submission.
- **Proposal:** pose doodads in the pose worker, as units have been since step 17.
- **Effect:** −0.3–1.5 ms in cities with banners (INFERENCE; add `doodadsPosed` to the telemetry to confirm).

**ENV-13. `#updateEffects` forces matrix updates of whole subtrees.** Structural · new.
- **Mechanism.** Every frame, `root.updateWorldMatrix(true,true)` for every unit or object with emitters (~8307). Plus a `wanted` object and a closure per record. In a live window — 25.8 ms in `updateWorldMatrix`.
- **Proposal:** update only the parent chains of the emitter bones, or read the matrices from the pose worker (UNT-3). Take the list from ENV-4.
- **Effect:** −0.5–2 ms in crowds.

**ENV-14. Terrain splat has its own texture array per tile.** Structural · new. The rendering reviewer's RND-17 is merged here too.
- **Mechanism.** `TerrainSplat.ts:254–266`. In 14 tiles there are 127 copies of 31 unique layers: ~43 MB of video memory instead of ~11. Every tile uploads 1–5 MB with `texImage3D` and builds the mips again on the main thread. INFERENCE: the 16 ms `setValueT2DArray1` sample is this.
- **Proposal:** one persistent layer array with LRU slots and a slot-permutation uniform per tile.
- **Effect:** uploads ÷4, video memory −30 MB.
- **Risk:** check mip parity per layer pixel by pixel.

**ENV-15. Environment textures are uploaded inside the submission.** Structural · **differs from the rejected step 20/7**.
- **Mechanism.** `TextureLoad.ts:626–803`: RGBA8 upload and mip generation on the first draw. Live frames marked "textures +12" reach 61.8 ms; `texSubImage2D` samples are 16–32 ms.
- **Proposal:** `initTexture` in the warm-up phase under a time and byte budget; keep a placement hidden until its textures are resident.
- **How it differs from step 20/7:** that one was for units and was judged by average FPS. Here the spikes are larger, the holds are unnoticeable, and it should be judged by freeze windows.

**ENV-16. Compressed textures.** Rewrite · new · **pixels change**. Part of ARC-6.
- **Now (checked):** the client has no compressed textures at all, the gateway serves PNG, and `tools/blp.mjs` decodes only mip 0.
- **Proposal:** serve KTX2 or DDS with the BLP's own DXT blocks and mip chain, upload as an S3TC `CompressedTexture`.
- **Effect:** upload and video memory ÷4–8, with no decoding or mip generation.
- **Risk:** pixels change — authored mips (as in the original client) and hardware BC decoding. Only as a separate profile, by the owner's decision.

**ENV-17. How the gateway serves resources.** Quick · new.
- **Now (checked):** every response computes a SHA-1 of the whole body for the ETag (`Gateway.ts:1116, 2289, 2537, 3508`) with `max-age=0, must-revalidate`. Visual tiles are 2.4–3.0 MB of uncompressed JSON.
- **Proposal:** an ETag from (path, mtime, size) or from the `.src` stamp; URLs with an epoch and `immutable`; compression or binary tiles (ENV-19).
- **Effect:** streaming latency and gateway CPU on the same machine; it affects the frame only indirectly.

**ENV-18. Collision tiles are parsed on the main thread and downloaded a second time.** Quick · known, not done.
- **Where:** `CollisionSource.ts:663`, `await response.json()`.
- **Mechanism.** 1.4–1.8 MB, 12–14 ms per arrival by step 20, ~20 MB of garbage: one spike is larger than the young generation, so the parse tree is promoted to the old one. The data repeats the `/visual/environment` placements.
- **Proposal:** parsing in the tile worker or a shared binary format.

**ENV-19. Binary placement tiles in flat arrays.** Rewrite, 2–3 weeks · new. Part of ARC-6.
- **What the gateway bakes per tile:** only its own placements (ENV-1), a string table, positions/rotations/scales in a Float64Array, precomputed ranges and class flags, cell buckets by class.
- **How it is used.** The worker decodes without copies. The renderer keeps flat arrays for the index, reselect and admission, and creates placement objects only for residents (~4 thousand).
- **What this closes:** ENV-1, ENV-3, ENV-10; the megamorphic shapes and 20–80 MB of heap go away.

**ENV-20. WMO rooms are detached when the building leaves the view** and are rebuilt 6 per frame on turning back (~9544, 10766). Keep them attached and hidden while the building is warm; this costs memory. Quick.

**ENV-21. Small allocations every frame.** Quick.
- **Where:**
  - `Terrain.ts:579–588` `tileRevision`: 9 template strings and 9 arrays per visible tile;
  - `terrainGrid` allocates an object per `heightAt` call on a tile change;
  - `objectsAround` builds ~25 keys, a sorted copy and a join every frame for a comparison;
  - `TerrainStreaming.ts:48` — a string per frame;
  - a synchronous rebuild of the horizon on a tile change.
- **Proposal:** numeric tile ids (map·4096 + x·64 + y), a revision grid in an `Int32Array`, comparing numbers before building strings.
- **Effect:** −20 KB per frame.

**ENV-22. Preloading by speed and cache sizes.** Structural. Scale the residency band with speed and rank by the predicted position (~9441–9460); size the caches for a machine with 64 GB.

The streaming budgets that add up (the reviewer's ENV-10) were moved to ARC-5.

### 4.4 FrameXML and the interface (UI)

The live recording, block `frameXml`:
- 37.6 steps per second;
- `stepMs` EWMA 1.39, maximum 9.19;
- `onUpdateMs` 1.14 (maximum 7.0) for ~19 handlers;
- `seamTickMs` 0.21 (maximum 2.46);
- `syncs.layout` 1347 per minute (204.5 ms);
- `syncsOutsideStep` 1296 (64.9 ms);
- inside the step ~55 syncs per minute, ~2.5 ms each on average, maximum 5.74.

The constant price is Lua; the spikes are the DOM renderer.

**UI-1. PUC Lua 5.1.5 in WASM instead of fengari.** Rewrite · deepens "Lua outside the JS heap". Details in ARC-4.
- **Mechanism.**
  - fengari's tables are JS Maps.
  - Every new string key is hashed by building a hex string byte by byte (`lstring.js:36–43`).
  - Strings cross the bridge as `Uint8Array` with a per-byte `+=` (`defs.js:60`).
  - The 5.3 → 5.1 gap is covered by Lua shims that run on hot paths: `pairs`, `next`, `format`, `tostring`, `tinsert` (`GlueLua.ts:115–300`) and a miss on `_G` (`FrameXmlBoot.ts:258–300`).
- **Effect:** OnUpdate 1.14 → ~0.15–0.35 ms per frame; events in the same proportion; JS heap −200–250 MB of small objects, and every full collection is shorter.

**UI-2. Our own layout engine in JS: the renderer does not read the DOM.** Structural to rewrite, 2–3 weeks · new.
- **Where the DOM is read** (all in `FrameXmlDomRenderer.ts`):
  - anchors to siblings: `placeFrame` → `measureSibling` → `offsetBetween/offsetMetrics` (~4455–4593); with `hiddenInLayout` this is O(depth²);
  - `clampToScreen` (~3659) *writes* `translate`, then reads three rectangles;
  - `layoutGameTooltip` (~3583) — two forced reflows per pass while a tooltip is visible;
  - `scrollMessageLayer`, `placeStrataLayer`, `screenRectOf`;
  - `measure()` is `offsetWidth`, and Lua `GetWidth/GetHeight` reaches it through `bridge.sizeOf`. `CastingBarFrame_OnUpdate` calls `self:GetWidth()` on every frame of a cast;
  - `logicalScreen()` reads `host.clientWidth` and is reachable from every `GetLeft/GetTop/GetCenter`.
- **Measurement:** in freeze windows `offsetMetrics` 21.6 ms and `resizeWalk` 14.7 ms. The code comments record: "101–128 sibling measurements (3.9 ms of the 7–11 ms of a health-text sync)".
- **Proposal.**
  - Extend the bridge's existing anchor arithmetic (`screenRect`) to a cached rectangle per frame.
  - Invalidate on SetPoint, size, scale, show and hide, reparenting, and on text for strings whose size depends on the text; propagate to children and through a reverse index of anchors.
  - Text width through the canvas's `measureText`; line wrapping, clamping to the screen, the tooltip grid and the scroll ranges in JS.
  - Write only px and `translate` to the DOM; all reads from Lua are O(1) from the cache.
- **Effect:** a sync inside the step averages 2.5 → < 0.5 ms, maximum 5.7 → ~1; no forced reflows from OnUpdate at all.
- **Risk:** canvas and CSS text metrics differ by fractions of a pixel; line wrapping must match `pre-wrap`.

**UI-3. FrameXML in one WebGL layer.** Rewrite · new, needs UI-2. Details in ARC-7.

**UI-4. Hot spots of the fengari bridge.** Quick, a package of ~a week · new.
1. **`decodeFrame`** (`GlueWidgets.ts:662`) on every method call and table argument does `to_luastring("__glueFrameId")` + `lua_pushstring` (two `Uint8Array` copies and a per-byte hash), then `rawget`. Replacement: `lua_topointer` and a WeakMap<Table, frame>.
2. **String decoding** in `to_jsstring` with a per-byte `+=` — cache by the identity of the `Uint8Array` from `lua_tolstring` (a WeakMap and TextDecoder).
3. **The traceback closure** in `call()` (`GlueLua.ts:1014`) is created on every call — lift out a single one.
4. **Allocations per dispatch:** the `wrapHandler` closure and spread, `args.slice(1)` and a context object in every method binding, `?? []` in `dispatchScript`.
5. **`SetFormattedText`** → `formatThroughLua` every frame for every buff with a timer (BuffFrame.lua) re-enters the Lua `format` shim. Implement 5.1 `format` with `%n$` in JS once.
6. **Accounting wrappers** on every API stub and seam binding — in the production build, after the first touch, put the binding itself into the global through `rawset`.
7. **The `next` shim** recomputes `_arrayLength` on every call (`GlueLua.ts:264–275`, checked), so loops over `next` become O(n²), for example `SecureNext` in the settings panels. `pairs` costs 2–4 Lua calls per step and runs every frame in `FCF_OnUpdate`. Make both C functions in JS.

Effect: −30–50% of OnUpdate and events (~0.4–0.6 ms per frame), less garbage. The risk is low: the shim tests pin the semantics.

**UI-5. A text change should not start a layout pass.** Quick · new.
- **Mechanism.** `SetText` always notifies `"layout"` (checked: `notifyMutation` defaults to `"layout"`, :1025). `AddMessage` has already been moved to `"paint"` for the same reason ("2.1 ms per line"). Every layout pass unconditionally performs:
  - `replaceDependents`;
  - `layoutGameTooltip` for every visible tooltip (~3 forced reflows for each);
  - layout of scroll frames and sliders;
  - `#accessibility.sync` over all accessibility nodes;
  - clearing the `IsMouseOver` rectangle cache, after which `FCF_OnUpdate` reads the DOM again.
- **Proposal.**
  - `SetText` → `"paint"` if nothing depends on the string's box (no reverse anchors, no button without a size, not a tooltip line).
  - Recompute tooltips, scrolling and accessibility only for "dirty" frames.
  - `sizeOf` takes the declared size first.
  - Cache `logicalScreen` through a ResizeObserver.
- **Effect:** most of the 1347 layout syncs per minute become repaints.

**UI-6. The seam sends action bar cooldown events 4 times per second.** Quick · new.
- **Mechanism (checked):** `LiveWorldSeam.ts:3299–3308`, the signature `slot:round(remainder/250)`. While at least one spell on the bar is on cooldown, `ACTIONBAR_UPDATE_COOLDOWN` and `ACTIONBAR_UPDATE_USABLE` go out 4 times per second to every button with an action, including hidden bars. Per spike that is ~2N dispatches, 8N bridge crossings and 3N hashes of concatenated names.
- **Proposal:** a signature by (start, duration) plus one event at the moment of expiry, as in the original client.
- **Effect:** −1–3 ms spikes in combat.

**UI-7. The currency model rebuilds everything every frame.** Quick · new.
- **Mechanism.** `FrameXmlCurrency.tick()` runs every frame (`LiveWorldSeam.ts:3133`, checked). Each time:
  - a snapshot with 32 reads of token slot GUIDs, a Map and a BigInt mask;
  - a walk over the whole catalog;
  - two signature strings through map/sort/join.

  `GetCurrencyListInfo(i)` rebuilds the whole list for every index, so a full read of the list is O(n²). A 17 ms sample in a freeze window.
- **Proposal:** recompute on field and item-cache events and memoize the rows by revision.

**UI-8. Polling in the seam → revision counters.** Structural · new.
- **Mechanism.** `tick` (~3117–3339) runs ~25 sub-ticks every frame. Every 60 ms it also builds string signatures:
  - `JSON.stringify` of the services;
  - all known spells;
  - 4 aura signatures;
  - the 144 action bar slots (checked, :3291–3294).
- **Proposal:** integer revisions in the sources, subscriptions instead of polls, skip closed windows.
- **Effect:** the seam ~0.2 → < 0.05 ms per frame, without spikes every 60 ms.
- **Risk:** losing an edge that only the fallback poll catches.

**UI-9. Create the DOM lazily, delegate listeners.** Structural · new.
- **Mechanism.** Hidden subtrees are fully built and retained (`syncFrame`). Every element has 7 listeners, and `wheel` among them is not passive; buttons have 3 more. Every Frame/Button/CheckButton gets an extra caption `<span>`. In total ~15.5 thousand nodes and ~110 thousand listeners.
- **Proposal:**
  - create the DOM on the first show and tear it down after a long time hidden;
  - one delegated set of listeners;
  - create a caption only when there is text.
- **Risk:** the first opening of a window is slower.

**UI-10. The glue corpus lives on in the world.** Quick · new. `Bootstrap.suspend` keeps a DOM of 3361 widgets and a second fengari VM. ESTIMATE: 30–50 MB of small objects that every full collection marks. Free it on entering the world, build it again on leaving.

**UI-11. Pointer tracking still causes a reflow.** Quick · new. `pointermove` and every enter/leave of the world renderer call `rememberCursor`, which reads `getBoundingClientRect` and `offsetWidth`. Step 21 stopped this only for the glue renderer. Take the rectangle from the existing ResizeObserver.

**UI-12. The tooltip's C methods are quadratic.** Quick · new.
- **Mechanism** (`GlueWidgets.ts`):
  - `gameTooltipLine` builds the name from a template and does a lookup for every line;
  - `clearGameTooltipLines` does 128 such lookups;
  - `sizeGameTooltip` does another 128 plus a `measureText` of every visible line, and is called after every `AddLine`/`AddDoubleLine`, so the measuring is O(lines²). Owners refresh tooltips 5 times per second.
- **Proposal:** line arrays per tooltip, compute the size once per batch.

**UI-13. Walks over all frames with OnUpdate and all Cooldowns every frame.** Quick · new. `bridge.tick` copies `#updateFrames` including the hidden ones and climbs to the ancestors for each; `tickCooldowns` checks ~600 widgets. Maintain a set of visible OnUpdate frames and a set of active cooldowns. The effect is small: 0.02–0.1 ms.

**UI-14. Fan-out of unit events in the seam.** Quick · new, together with NET-4. Every `UNIT_HEALTH/POWER/…` for *any* unit starts 4 reconciliations, 6 identity checks and `#partyUnitForGuid` before it is discarded (`LiveWorldSeam.ts:1609–1703`). A map from guid to unit token is needed, updated when the target or the group changes.

**UI-15. Stub calls walk the Lua stack every time.** Quick · new. `stub()` → `recordStubCall` → `callingSources()` climbs up to 64 levels. Attribute only on the first touch, after that just count.

**UI-16. fengari's tracebacks scan all globals — a hidden hitch.** Quick · new. `luaL_traceback` searches for a function's name through all loaded modules to depth 2 for every stack level: that is ~8.1 thousand GlobalStrings, ~2.9 thousand functions and the named frames. A traceback from `Sl` information only is needed, as in `callingLocation`. Effect (INFERENCE): possibly tens of ms per error.

**UI-17. A synchronous SavedVariables dump every 30 s.** Quick · new. It walks up to 10 thousand nodes per variable, does a `JSON.stringify` and a synchronous `localStorage.getItem` of up to 1 MB only for a comparison. Compare with a copy in memory and run in portions in `requestIdleCallback`.

**UI-18. Two rAF callbacks interleave DOM writes and reads.** Structural · part of ARC-5. The game loop (`Loop.ts:825`) writes the DOM, then the FrameXML step (`FrameXmlWorldMount.ts:4124`) reads geometry and causes a reflow. The step should run inside the game loop at a fixed point, in the order "reads first, then writes". UI-2 removes the FrameXML side.

**UI-19. Unconditional style writes.** Quick · new. `applyStatusBar` rewrites 9 style properties (re-parsing `url()`) and 5 attributes on every application; `applyTexture` rewrites the blend and the filter every time. Compare before writing.

**UI-20. Lua and layout in a worker.** Rewrite, months · after ARC-4 and ARC-7. The price is a frame of UI input latency. The main work is replicating what `LiveWorldSeam` (7915 lines) reads synchronously from WorldClient, WorldStore and the metadata clients.

**UI-21. FrameXML widgets create all optional containers at once.** Structural · new.
- **Mechanism.** `MutableFrameXmlFrame` (`FrameXmlRuntime.ts:313–436`) creates, per widget, 12 Maps/Sets, including copies of the template declarations, 5 arrays and 9 state objects: cooldown, model, editBox, messageFrame, slider, statusBar and others. That is ~40 objects × 24,451 widgets ≈ 1 million objects; ~39 MB by PERF_STATUS.
- **Proposal:** create lazily, hand out shared frozen empty values for reading; share the template maps with copy-on-write.
- **Effect:** −25 MB retained and −0.7 million objects to mark.

**UI-22. fengari's data layout — an intermediate step before WASM.** Structural, a dependency patch · deepens UI-1.
- **Mechanism.**
  - An object `{code,opcode,A,B,C,Bx,Ax,sBx}` per bytecode instruction (`lopcodes.js:312`, `lundump.js:132`): ~36 MB, ~0.8 million objects.
  - Two Maps per Lua table.
  - `t.dead_strong.clear()` on every insertion of a new key, and V8 allocates a new table for every `clear()`.
  - The string hash is concatenated byte by byte and is ambiguous besides: the bytes [01 23] and [12 03] give the same "|123".
- **Proposal:** a function's instructions in one `Int32Array`; create `dead_strong` lazily and clear it only when it is not empty; the string hash in one pass.
- **Effect:** −33 MB and −0.8 million objects.
- **Owner's decision:** patch or vendor the dependency.

**UI-23. FrameXML model frames create a second WebGL context** (`GlueModelStage.ts:1362`, `preserveDrawingBuffer`): programs are compiled twice, textures are uploaded twice. Hand them to `PortraitRenderer`. Structural.

**UI-24. The native combat log and chat run even when the chat belongs to FrameXML.** Quick. Every hit within range assembles combat-log text and syncs the chat badges (`CombatLog.ts:25–37` → `ChatDock.ts:630–643`). Gate it by the replacement class, as in NET-1.

`NativeAppShell` costs nothing per frame.

### 4.5 Network, game loop, diagnostics (NET)

Outside rendering, the loop's sections in freeze windows take ~2.4 ms on average out of a 51-millisecond frame: `state` 0.72 (maximum 5.53), `ui` 0.43 (5.10), `scene` 0.47, `query` 0.30 (4.62), `light` 0.19. The twelve heaviest opcodes, apart from the already fixed 0x1F6 and 0x23D, give ~73 ms per minute, which is ~0.03 ms per frame. This area alone will not turn a 3-period frame into a 2-period one; what matters here is the spikes and the order of work within the frame.

**NET-1. The native HUD is updated in full on any packet while the UI belongs to FrameXML.** Quick · new, deepens steps 20/6 and 21/9.
- **Mechanism (checked).** After every processed packet `WorldClient` calls `onStateChange`, and the next frame executes `WorldView.ts:117–180 showWorldState`:
  - `showDeath`, `showUnitFrames` (tot, focus, pet and up to 40 raid snapshots without memoization), `showProfessions`, `renderInventory`, `showTarget`;
  - a walk over all objects with two `creatureModels.request` per unit.

  All this while FrameXML hides those frames with the `NATIVE_*_REPLACEMENT_CLASS` classes. On top of that, threat and party-stats packets call `showUnitFrames` right in the packet task (`EnterWorld.ts` ~663–668).
- **Proposal.**
  - Gate every native update with a check of the replacement class, with one forced update when the class is removed.
  - Redraws from packets go through `queueFrameTask`.
  - Request display ids on the store's `OBJECT_CREATED`/`UNIT_DISPLAY_ID` events.
  - Split the `state` section into flush / motions / visuals / view.
- **Effect:** −0.1–0.3 ms per frame in a crowd, more in a raid.

**NET-2. `SMSG_SPELL_GO` does rendering and sound work inside the packet task.** Structural · new.
- **Mechanism.** The live `byOpcode`: SPELL_GO — 95 packets, 32.98 ms, 0.35 ms per packet (maximum 0.81), 10 times more expensive than other opcodes. A WebSocket message with 10 casts is ~3.5 ms in one task at a random point of the period.
- **Proposal:** put the plans for GO, START and aura states into a queue with their receive time and submit them in `SpellVisualCoordinator.tick` under a budget of ~1.5 ms, oldest first. The start of a cast gets a deferred handle, so that cancelling and retuning work before submission too.
- **Effect:** ~0.3 ms per cast leaves the packet tasks; in a raid this is 7–14 ms per second.
- **Risk:** up to a frame of visual and sound delay; a `CAST_STOP` in the same burst must cancel what is queued.

**NET-3. Packets and FrameXML are not aligned with the refresh period.** Structural · part of ARC-5.
- **Mechanism.** Packets are processed when the message task arrives, in portions of up to 4 ms (`PacketPump.ts:24`), at any point of the period. A portion right at the deadline shifts the rAF and costs a whole period. The gateway sends one WebSocket message per TCP read (`Gateway.ts:627–633`). The time of packets and of the FrameXML step is invisible to the frame clock, the hitch ring and AutoQuality.
- **Proposal.**
  - The message task only appends the bytes and answers the order-independent `SMSG_PONG` and `SMSG_TIME_SYNC_REQ`.
  - At the start of the rAF: packets in order under an adaptive budget (period − CPU of the previous frame − margin, 0.5–3 ms) → store flush → game frame → FrameXML step in the same callback.
  - The rest through `scheduler.postTask` with background priority.
  - One clock with the sections `net` and `framexml`.

**NET-4. The event fan-out from the store to the seam grows as events × reconciliations; creating an object counts as a change.** 1–2 days · new.
- **Mechanism.** A create block declares all non-zero fields changed, so every arriving unit produces 8–12 named events, and 7 of them reach the seam (UI-14). Each is ~15 Map lookups and BigInt GUID reads. ESTIMATE: 10–20 µs per unit, that is, 1–2 ms for the arrival of 100 units even before Lua.
- **Proposal:** for objects created in this flush, send only `OBJECT_CREATED` — nobody can be subscribed to a new guid, except SELF.
- **Effect:** −1–2 ms in frames where a crowd arrives.

**NET-5. AutoQuality looks at the wrong window and the wrong metric and turns the wrong knob.** Structural · deepens PERFORMANCE_ROOT_CAUSE §4.
- **Mechanism.** A ring of 120 samples is read once every 5 s, so at 72 FPS only the last ~1.7 s of the window is judged. The clock sees only the game callback. The thresholds are on CPU p95, although frames are quantized by the refresh and the render scale does not lower CPU.
- **Proposal:** judge periods per frame from the intervals over the whole window; tell CPU-bound from GPU-bound by GpuTimer; the CPU knobs first (grass, unit budget), the render scale only when GPU-bound.
- **Effect:** zero today (`autoQuality=false`).
- **Owner's decision:** lowering the lighting quality 2 → 1 contradicts their instruction, so only when they turn auto-quality on themselves.

**NET-6. Account data is unpacked through DecompressionStream inside the ordered loop.** Quick · new. `SessionProtocol.ts:509–510`, awaited in `#handleSession`, requested on entering the world. This is the same mechanism as in the old 0x1F6 bug: 48–562 ms of blocking per packet. Replace with fflate's `unzlibSync` with a size check, as in `WorldState.ts:683`.

**NET-7. A promise chain per packet.** Quick · new. Three awaited `readExactly` per packet (`WorldConnection.ts:57–73`); asynchronous `#deliver`/`#dispatch`; `await #handleMovementControl` without a single await inside. That is ~7 microtask hops and ~5 promises per packet. What is needed is a synchronous `tryReadPacket()` and a `dispatch()` that returns `boolean | Promise`. Effect 1–3 µs per packet; this is the basis for NET-3.

**NET-8. Packet framing allocates ~6 buffers.** Quick · new. `ByteQueue.ts:21/34`, `WorldCrypt.ts:26`, `concatBytes`, `PacketReader.ts:10`: `new DataView(bytes.buffer)` on short packets forces external storage. What is needed is one growing receive buffer, in-place header decryption, one payload slice and a reader over (buffer, offset, length).

**NET-9. A packed GUID costs up to 28 BigInt allocations.** Quick · new. `PacketReader.ts:86–93`: `guid |= BigInt(u8) << BigInt(i*8)`. Accumulate lo/hi as uint32 and assemble one BigInt. The result is bitwise the same, ~1–2 → ~0.2 µs per GUID; almost every packet has a GUID.

**NET-10. PacketWriter allocates memory for every field.** Quick · new. A new `Uint8Array`, `DataView` and closure per u16/u32/f32 — ~45 allocations per movement packet, 5 times per second in motion. What is needed is a growing buffer with one DataView and a reusable writer.

**NET-11. A chain of 425 opcode comparisons over tables in dictionary mode.** Structural · new.
- **Mechanism.** A movement packet goes through ~95 comparisons before it reaches `MOVEMENT_OPCODES.has`. `OPCODES` (~1312 properties) and `UPDATE_FIELDS` (381 entries) are literals with ≥128 properties. INFERENCE: V8 keeps them in dictionary mode, and every access is a hash lookup; check with `%HasFastProperties`.
- **Proposal:** generate numeric constants; dispatch through an array of handlers by opcode.
- **Risk:** preserve the order-dependent cases, for example the custom-packet path through `CMSG_EMOTE` first.

**NET-12. Allocations in the store flush.** Quick · deepens 21/9. For every changed guid per frame a new Set, a tuple with an array and a Set of names are created. For every object that moved, a `{guid}`, although nobody listens to `OBJECT_MOVED`. `EventBus.ts:171` copies the listener array on every emit. Reuse per-guid sets, check the listener count before assembling the payload, copy the listener array only on write. Effect: the flush in spikes −30–50%.

**NET-13. The per-frame walk over `WorldState` and movement garbage.** Quick · new. `updateMotions` walks all objects every frame, including inventory items, with a `findIndex` closure per moving unit and a position object per passenger. In `move`: `Math.hypot`, a new glide object, a `{...target}` copy. Maintain a set of animated guids, a segment cursor and reusable records. Effect 20–50 µs per frame at ~1000 objects.

**NET-14. Object fields as typed rows instead of `Map<number, number>`.** Structural, a basis for other steps · new.
- **Mechanism.** Every read is a hash lookup; 164 uses of `.fields.get` in 41 files. INFERENCE: words ≥ 2^30 (the high words of GUIDs, floats ≥ 2.0, flags) are stored as boxed HeapNumbers.
- **Proposal.** A `Uint32Array` per object sized by type: UNIT 148 words, PLAYER 1326. A presence mask (`isWorldObjectDead` needs to tell "no field" from 0), GUIDs interned into small integers, a `fields` facade for old code, optionally on a SharedArrayBuffer.
- **Effect:** 20–60 µs per frame of reads; this is a precondition for ARC-11.

**NET-15. `aurasFor` re-sorts on every `UnitAura` call.** Quick · deepens 20/5. A spread and a sort per call (`WorldClient.ts` ~2128); the stock TargetFrame asks for up to 32 buffs and 16 debuffs per update — up to 48 full sorts. Cache the array sorted by slot and the HELPFUL/HARMFUL indexes, rebuild them in the aura packet handler. Effect −0.1–0.2 ms per player or target update.

**NET-16. The preload re-sorts the whole object table every 250 ms** (`WorldView.ts:146–180`, checked). That is two copies, filters and full sorts over ~1000 objects in a city — a 0.3–1 ms spike about once every 18 frames. A bounded top-K over maintained candidate sets is needed. Quick.

**NET-17. The protocol in a worker with a snapshot in flat arrays — evaluated, not recommended now.** Rewrite.
- **What stands in the way.** The FrameXML seam (210 reads of `#context.world()`) must answer Lua immediately. `state.objects` is read by 73 browser files (209 places). Physics writes the character's position in place. 102 event-bus subscriptions assume packet order with the state already applied.
- **A possible variant:** the worker does the socket, RC4, framing, inflate and the decoding of hot families into an ordered log; the main thread is the only writer of the store from NET-14.
- **Gain:** < 0.05 ms per frame. Come back to it if a recording of a raid or battleground shows packets above 5% of the main thread.

**NET-18. Sound: HRTF for every one-shot sound, no voice limit, whole files in PCM.** Structural · new. Every positional sound gets a source, a gain and an HRTF panner (`Sound.ts:284–316`); 9 AudioParam writes every frame, even if the camera has not moved; 2.5 minutes of stereo is ~53–58 MB of float32. What is needed: equalpower (or HRTF only for the nearest), a voice limit by distance, skipping writes that change nothing, streamed music through `MediaElementAudioSourceNode`. Effect: audio-thread CPU and tens of MB of memory; little on the main thread.

**NET-19. Small things in the game loop.** Quick. Two `createCamera` with identical inputs (`Loop.ts:404, :589`), closures and objects every frame, 9 `render.${name}` strings per frame, a DOM write for every movement packet sent (`EnterWorld.ts:412–420`). Effect < 20 µs and 1–2 KB per frame; physics and camera (0.09 and 0.06 ms) need nothing.

**NET-20. Quest giver status is polled every 5 s** (`Loop.ts:326–329`), although the only listener of the response is empty. The server evaluates all visible objects on every request. Request it on quest, level, zone and visibility events. Quick.

**NET-21. Movement heartbeat every 200 ms** (`src/browser/input/Movement.ts:54`, checked). The reviewer's INFERENCE: stock 3.3.5 sends once every 500 ms, and the server relays every heartbeat to all neighbors. Move to 500 ms after comparing with the original and with the server's extrapolation settings. This concerns the load on the server and on neighboring clients, not our frame.

**NET-22. Recording tools.** Quick · new. The reviewers' RND-21 and MEM-15 are merged here.
- **Without a recording** they are nearly free: one check per packet.
- **During a recording** `WorldSubmissionCapture` every 500 ms overrides `Skeleton.prototype.update`, `RigSkeleton.prototype.update`, `renderBufferDirect`, `shadowMap.render` and `scene.updateMatrixWorld`, and then restores them. INFERENCE: this deoptimizes hot code twice a second, so the recordings' JS time is overstated.
- **The report's figures.** `ShaderProgramTrace.mark` 37.7 ms and `PerformanceCapture` 17 ms in freeze windows are 1–3 samples of 16 ms each.
- **Proposal.** Install the hooks once per recording; take program fingerprints in `drain()`; define `import.meta.env.DEV=false` in the test stand's bundle to remove `checkShaderErrors` (§2).

**Check in the next recording.** 0x1F6 is now synchronous (`WorldState.ts:683`) and should cost ~1–2 ms per packet, 0x23D about zero. If SPELL_GO turns out to head `byOpcode`, do NET-2 first.

### 4.6 Memory, GC, platform, build (MEM)

What the owner's Electron actually runs (checked by the recording and the code):
- `dist/web` — Electron 40.9.3 / Chromium 144, ANGLE D3D11 on an RTX 5070 Ti;
- vsync and the frame rate limit are on, `--uncapped` is not used;
- `js-flags` and `--use-angle` are not set — only three background-activity switches and `force_high_performance_gpu` (`electron/main.cjs:96–103`);
- all processes are pinned to the P-cores with above-normal priority.

The test stand differs both in the build and in the refresh.

**MEM-1. The production build turns every `#private` into a WeakMap/WeakSet; the test stand does not.** Quick · new. Found independently by two reviewers, **checked**.
- **Where.** `vite.config.mjs:217–236` has no `build.target`, so the Vite 6.4.3 default `modules` applies (es2020, chrome87, edge88, firefox78, safari14). esbuild lowers ES2022 private fields to helpers.
- **Checked:** all chunks of `dist/web/assets` and `dist/electron/resources/app/web/assets` from 28.09 19:38 contain the "read from private field" helper; the main chunk `main-CyMG03Vg.js` has 873 `new WeakMap`. The test stand is built by esbuild with `target:'es2022'` (`bench/build.mjs:63`) and runs native `this.#`.
- **Mechanism.**
  - `src` has ~4194 private members and ~21,020 uses of `this.#`.
  - Every read is two lookups in ephemeron tables through builtins instead of one field load with an inline cache; every instance is inserted into a separate table for every field.
  - `x.#y++` becomes `F(x,_y)._++`, which is an object and two accessor closures per execution: there are ~256 such places, for example `this.#realModels++` for every admitted placement every frame.
  - This garbage exists only in the game; the test stand does not see it.
- **Measurement:** in the live recording 1224, 40 of 2650 non-empty samples (1.5%) are self time inside the helpers.
- **Proposal:** `build: { target: "es2022" }` (or `chrome120`; keep `build.cssTarget` as before if the CSS must not change). Add a build check: `dist` must not contain "read from private field".
- **Effect:** at least 1.5% of main-thread JS (the measured share of the helpers) plus the lost inlining and the wrappers' garbage. ESTIMATE: 2–4%, ~0.4–1.5 ms per frame. The main thing is that the stand and the game start running code of the same shape.
- **Risk:** no functional one. A decision about the baseline browser: ES2022 is Chrome 94, Firefox 93, Safari 16.4 (three.js class static blocks; corrected 29.09); Electron 40 is far above that.

**MEM-2. "Touching" a cache through `delete` + `set` on long-lived Maps allocates new hash tables in the old generation.** Quick · new.
- **Where:** `Terrain.ts` `model()` → `#touchModel` (has/get/delete/set) for every admitted placement every frame; the same technique in `BuiltModelCache.ts:91–98` (every attached room every frame) and in `WorldMaterialCache.ts:415–419` and the texture loader's `#touch`.
- **Mechanism.** V8's ordered hash tables do not reuse deleted slots. After (capacity − size) touches the table is rebuilt into a new one in the same generation, that is, the old one. For `#models` with 252 entries this is a ≈7.2 KB table every ~260 touches. Measured: `set←model` + `add←model` = 18 KB per frame, ~590 touches. Likewise, `Map/Set.clear()` always allocates a new table, and `begin/endResourceFrame` creates 6 collections per frame.
- **Proposal.** The frame number of the last use in the entry — written in place without a rebuild; on eviction look for the oldest unpinned one. Keep the per-frame sets persistent; `if (x.size) x.clear()`.
- **Effect:** −18 KB per frame of garbage, mostly old generation, that is, −1.3 MB/s of old-heap growth (~10% of the observed 13 MB/s).
- **Risk:** the eviction order among the unpinned changes; fix the cache-order tests.

**MEM-3. Streaming data outlives the young generation.** Structural · new. An umbrella item; the concrete fixes are in ENV-1, ENV-3, ENV-9 and ENV-18:
- the water rebuild;
- a Map of all residents on every tile arrival, ≈459 KB;
- reselect results, which live for 0.3–0.6 s;
- the collision JSON — one spike is larger than the young generation.

In total −50–60 KB per frame in motion, mostly old generation.

**MEM-4. First find out which trigger starts the full collections, then the size of the young generation.** Quick · deepens the `--max-semi-space-size=64` plan.
- **Mechanism.** A full collection is started by one of two things.
  1. The old-generation limit — fed by MEM-2, MEM-3, UI-21 and UI-22.
  2. External memory: ArrayBuffers (transfers from workers, fetch bodies, typed arrays > 64 B) and ImageBitmaps count as V8 external memory, and growth of more than ~64 MB since the last full collection starts a new one (INFERENCE).

  A larger young generation helps only with the first.
- **Proposal.**
  1. One diagnostic session with `--js-flags="--trace-gc --trace-gc-nvp" --enable-logging=stderr`: every GC line has a reason and a pause length. The fallback is a DevTools Performance recording with memory enabled.
  2. A test stand mode `--heap-profile=promoted` with `includeObjectsCollectedByMinorGC:false`: only the surviving young generation, by function.
  3. Then A/B `app.commandLine.appendSwitch("js-flags","--max-semi-space-size=64")` before `whenReady`.
- **Risk:** +~100 MB of reserve, a flag for the whole renderer. Owner's decision.

**MEM-5. Frame pacing at a 144 Hz refresh.** Quick · new · **owner's decision**.
- **Mechanism.** The intervals are whole periods of 6.94 ms. In the 17:24 recording frames with 7–13.9 ms of CPU took three periods.
- **Options.**
  - (A) Play with `--uncapped`: the intervals become continuous, 15 ms is ~66 FPS instead of 48. The price is no synchronization with the display (tearing in exclusive full screen), CPU and GPU loaded at 100%, more garbage per second.
  - (B) A 72 Hz limit in `Loop.ts` as a separate setting: skip rAFs earlier than ~13 ms from the previous one. A steady 13.9 ms step, which the owner named as the goal; every second period is free, and V8's scheduled GC work can run between frames (INFERENCE).
- **Effect of (B):** three-period intervals disappear at CPU below ~12 ms. Measure with an interval histogram in a v2 recording.

**MEM-6. CPU copies remain after the upload to the GPU.** Structural · new · owner's decision about context loss.
- **Where (checked):**
  - `onUploadCallback` is not used anywhere in `src`, so all static geometry arrays stay in CPU memory;
  - `WmoGeometry.ts:33, 47, 59, 67` copies positions and normals to permute the axes and keeps the originals;
  - `ModelBuild.ts:772` uploads every model's `uv1`, although only batches with an env map read it;
  - `TextureLoad.ts` keeps the decoded ImageBitmap of every live texture.
- **Proposal.**
  - The permutation (−x, z, y) is a proper rotation with determinant +1: it can be moved into the room mesh's matrix, sharing the source arrays. This also removes the conversion step with its budget of 1.5 ms per frame.
  - `onUploadCallback` for statics that can be rebuilt; close the bitmap after the upload; upload `uv1` only when it is needed.
  - Rebuild or re-request on WebGL context restore.
- **Effect:** tens to hundreds of MB of renderer memory and less external-memory pressure on the GC.

**MEM-7. 86 `Math.hypot` calls remain,** including per tail particle (`Particles.ts:1000–1001`) and per wall triangle (`game/Collision.ts:1046–1052`, along with the result object of `closestPointOnTriangle`). 80 B per call. The test stand does not see them: it has no game physics and few particles. Move to `hypot2`, squares and preallocated output parameters. Quick.

**MEM-8. The ANGLE backend.** An experiment · owner's decision. D3D11 runs live; `d3d11on12` is usually slower; `vulkan` and `gl` are experimental on Windows. The backend changes only the cost of the GPU process, so an A/B makes sense only if a trace shows that the renderer waits on the command buffer. `bench/run.mjs` passes only `--js-flags` for Electron — a way to pass other switches is needed.

**MEM-9. The largest remaining garbage is three's `getParameters`/program key path:** ~560 MB over the route, 205 KB per frame. Cured by RND-1, RND-4, RND-5 and ARC-1.

Checked, nothing found:
- `index.html` and `framexml.html` — one module script each and static markup;
- the only `backdrop-filter` (`.death-screen`) is hidden until needed;
- `sourcemap: "hidden"` costs nothing at run time;
- the test stand's hosts are lazy chunks;
- there is no console logging in the hot files;
- reading the portrait's pixels is asynchronous.

### 4.7 Architecture (ARC)

**ARC-1. A thin WebGL2 path grown inside three in stages.** Rewrite · includes RND-2.
- **What it rests on.** The three r185 internals it needs are public or stable:
  - GL handles through `renderer.properties`;
  - `resetState()`;
  - `ExternalTexture` for raw textures;
  - texture arrays are already in the tree (`DataArrayTexture` in `TerrainSplat.ts`).

  Only `WebGLAttributes` is not exposed, so our own path needs its own buffers (at stage S1, a second upload of the casters).
- **S1 — shadows.** In the `CascadedShadows.#install` wrapper, instead of `original.call(...)`, a depth-only pass in raw GL over an explicit list of casters, with 3–5 programs. What goes away: the shadow pass 3.7 → ~0.5–1 ms (INFERENCE), per-cascade scene traversals and shadow re-parameterizations. Then a cache of static casters per cascade with only the units redrawn.
- **S2 — opaque and alpha-key statics and unit bodies.** The lighting from `WorldLighting`, `ModelPlacementTint`, `VegetationWind`, `WetSurfaces` goes into one uber-shader. Frame, light and fog go in a UBO, per-call data in a texture. Sort by program, texture and VAO. Statics use `WEBGL_multi_draw` with `gl_DrawID` and texture arrays. Programs ~180 → 20–30. A saving of 3–5 ms out of the ~7 ms of the main pass and traversal.
- **S3 — terrain, water, effects, transparent objects and post-processing.** After this three is not needed for the world; it stays for portraits, glue and the lab.
- **Variant R1 (from the rendering review).** three remains the shader compiler, programs are taken from the warm-up. Retained records per call: program, VAO, a flat snapshot of the material's uniforms (rebuilt only when the material changes), a static matrix and a sphere. Per frame: grid culling of statics, units from the existing admission, precomputed sort keys, raw GL, frame uniforms once per program or in a UBO. The same records draw the cascades with depth programs; at the boundary, `resetState()`.
  - Effect: submission of the world 10.8 → ~4.5–5.5 ms live. The floor is ~1 µs of GL per call × ~1100.
  - The GLSL does not change here, so the control profile can stay byte-exact if three's update semantics are reproduced exactly: fog, light and shadows, `receiveShadow`, `toneMappingExposure`, `cameraPosition`.
- **Variant R2 — our own shader generator.** Gives UBOs and texture arrays everywhere, but requires porting 34 shader customization sites in 17 files (108 references in 20 files) and ~555 lines of GLSL in 11 files.
- **How it differs from the rejected.** Step 18 and C9 reduced switches *inside* three's per-call path, and C7 left palettes and texture copies per unit. Here the per-call path itself is removed.
- **What breaks:**
  - pixel references, if the lighting is rewritten (R2);
  - `ProgramWarmup`/`WarmHold`, `FloatUniformSetters`, `WorldSubmissionCapture`, `ResourceAccounting`, the test stand's `sceneStats` and the resources shared with `PortraitRenderer` — for everything that moved to the new path;
  - context loss: our own GL resources have to be recreated.
- **A lower-risk variant (1b).** Three's `BatchedMesh` with texture arrays only for the static opaque environment (RND-3, RND-16): the same shaders and shadows, but one material per mesh and per-instance culling on the CPU.
- **A prototype in 2–3 days.** S1 on the test stand for two view cascades with duplicated buffers. Compare the already recorded per-cascade `cpuMs` and `drawCalls` and the shadow map pixels in city and world-crowd-64. Rejected if CPU per cascade falls by less than 3 times.

**ARC-2. Rendering in a worker with OffscreenCanvas.** Rewrite, 6–10 weeks + 2.
- **Coupling (by the code).**
  - The static import closure of `WorldRenderer3D.ts` is 96 modules. It touches the DOM in only a few places:
    - the canvas constructor and the context-loss listeners;
    - `window.devicePixelRatio`, `ResizeObserver`;
    - `CharacterAtlas.ts`: `document.hidden` and `document.createElement("canvas")`;
    - `PortraitRenderer.ts`, which writes to DOM canvases through `putImageData`.
  - `draw()` takes 20 parameters: `WorldState` (a Map of objects with `fields: Map`), 6 resource clients, 4 resolver closures and `heightAt`. On top of that the loop sets ~12 values every frame.
  - The renderer has ~88 public members, with ~65 uses of `game.renderer` in 14 files.
  - The synchronous reads back (`unitHeight`, `unitPivotHeight/EyeHeight`, `weatherStorm`, `fps`) tolerate the previous frame's data.
  - Mouse targeting is not a raycast: it is the screen boxes of `SimpleScene` plus a visibility check against collision, all on the main thread. Sound does not depend on the renderer.
  - After the canvas is transferred, `main.ts:134` and `PerformanceCapture.ts:247` break with their `getContext("webgl2")`.
- **The split.**
  - Main thread: network, WorldState, UI, input, physics, collision, camera, sound.
  - Worker: the renderer, its own resource clients, the warm-up and the pose workers (started from it).
  - Sent there per frame: the frame input record (camera, player, map, light, weather, selection, floor and indoors), a snapshot of transforms (~40 B per object), deltas of the fields the render needs, commands.
  - Back: a table of heights and selection boxes, fps and phases, portraits, readiness.
  - `SimpleScene` (the 2D canvas of nameplates) goes to the worker too, so that nameplates and chat bubbles do not lag a frame on a turn and the selection boxes match what is shown.
- **The public http page.** There is no SharedArrayBuffer there, so the snapshot is passed in alternating transferable buffers. OffscreenCanvas, module workers and rAF in a worker do not require isolation (INFERENCE). Poses there are computed on the render thread.
- **What it takes off the render thread:** FrameXML 1.4–1.9 ms (4–9 in freeze windows), packets 0.8, style and layout, bar updates, the collection of fengari's heap (≈320 MB live in the other isolate). A frame costs the maximum, not the sum.
- **What it breaks:** clocks (the worker's `performance.now()` has a different origin, while the time of visual plans is computed on the main thread); JS Self-Profiling probably works only in a Window (INFERENCE), so the "in-page" mode has to be kept for profiling, the Node tests and the test stand's hosts.
- **What does not fit.** The network and the state cannot be moved to a worker: the FrameXML seam reads WorldClient synchronously. The UI can be moved only after ARC-7.
- **Order.** ARC-6 first, otherwise resource preparation simply moves to the render thread.
- **A prototype in 2–3 days.** The test stand's harness in a DedicatedWorker through `transferControlToOffscreen`; a thin page forwards the `__bench` calls. Compare CPU, then add artificial main-thread load (8 ms busy per frame and a 150 ms stall every 2 s). Rejected if the worker's CPU is higher by 15% or pacing under load is no better.

**ARC-3. Placements and units in flat arrays; units rendered on the GPU.** Rewrite, 4–6 + 5–8 weeks · includes ENV-19 and UNT-R1.
- **Now.**
  - Every placement is a `RenderedEnvironment` with an Object3D, an inner visual and optional water and rooms; the whole `#environment` is traversed every frame.
  - Units have a `RenderBone extends THREE.Bone` per bone (228 for HumanMale), and three traverses them.
- **Placements:** arrays per tile (model, matrix, sphere, flags) from the decode worker, persistent instance buffers per model, visibility as typed index lists.
- **Units:**
  1. The root, clocks and sockets in a shared arena, without an Object3D per bone and without AnimationMixer.
  2. The worker poses everything: units, mount → rider chains, spell rigs, strafing, billboards — straight into the shared palette texture (UNT-12).
  3. Materials per model file and blend class. Bodies and items are layers of texture arrays. A per-unit data texture carries the palette base, the layers, the tint and the fade opacity, so material clones for fading are not needed.
  4. One multi-draw (`WEBGL_multi_draw`, `gl_DrawID`) per file × class × pass over a shared vertex buffer with index ranges per appearance. Rigid items are vertices weighted to one bone.
  5. Shadows from the same lists with per-cascade culling.
- **How it differs from C7 and the instanced-skinning prototype.** C7 grouped only identical assemblies, which already came in a row with one material (222 calls = 0.35 ms, ~1.6 µs apiece), and copied palettes on the main thread. The prototype batched after three had already traversed the bones and built the palettes on the main thread (7 and 5.8 ms out of 28). Both left a material switch per appearance. Now the bones and palettes are already off the main thread, and what remains is exactly what this item removes: per-call and per-material submission for *different* appearances.
- **Effect:** unit calls in a crowd of 64 ~336 → 20–40, material switches ~190 → ~10, `units` ~2.5 → ~0.8 ms; −3–5 ms live.
- **Condition:** ARC-1 S2 is needed, since three requires Object3D.
- **A prototype in 2 days.** Selection over flat arrays on real Stormwind tiles in Node, along a recorded camera path, against the present admission, membership and `#updateInstances`. Rejected if the saving is below 1 ms per frame.

**ARC-4. PUC Lua 5.1 in WASM instead of fengari.** Rewrite, 3–6 weeks · includes UI-1.
- **Surface.** Only 3 files import fengari: `GlueLua.ts` (94 calls), `GlueWidgets.ts` (40) and `FrameXmlSavedVariables.ts` (29), plus 2 type files. That is ~45 C API functions; everything else goes through the `GlueLuaVm` wrapper: ~204 `registerGlobal` sites, ~440 `__fxSeam_*` bindings, 21 widget metatables. Widgets are Lua tables with a shared metatable, which works the same way in PUC Lua. The 5.3 → 5.1 shims disappear, `setfenv`/`getfenv` become real.
- **Build.** *04.10: the build check of 29.09 was done on wasi-sdk 34.0, not on Emscripten — results in §3.5, "Three ideas…".* Emscripten with WASM exceptions, LuaBitOp and Blizzard's patch for `%n$`. One C trampoline per binding with an index into a JS dispatch table. Strings through TextDecoder with a cache of short strings and `encodeInto` + `lua_pushlstring`. The `lua_gc` step runs in the step's idle time.
- **What breaks.** `lua_pushjsfunction` becomes a trampoline. JS exceptions must not unwind through WASM frames: the trampoline catches them and calls `lua_error`. The Node tests need to load a `.wasm`. Two tests reach into fengari's internals. `callingSources`/`functionSource` have to be rewritten.
- **Effect.** ≈320 MB of JS heap → ~60–80 MB of WASM linear memory outside V8's GC (native Lua has 56–82 MB), that is, shorter and rarer full collections. OnUpdate 1.14 → 0.15–0.35 ms; most of the 5–18 s of loading and ReloadUI (INFERENCE). It works on the public http page too: no threads are needed.
- **A prototype in 2–3 days.** A 5.1.5 build to WASM, a minimal wrapper, loading stock FrameXML in the existing Node tests. Compare the load time, heap plus linear memory and 1000 OnUpdate frames. Rejected if the VM is less than 3 times faster or takes more than 150 MB.

**ARC-5. One frame scheduler and pacing.** Structural, 1–2 weeks. The cheapest of the architectural ones, do it first. Includes the reviewer's ENV-10, NET-3, UI-18 and RND-18.
- **Now everyone has their own budget, and several fire in one frame.**

  | Subsystem | Budget per frame |
  | --- | --- |
  | unit building | 2 ms |
  | unit animation | 1 ms |
  | environment | 2 ms |
  | WMO groups | 2 ms |
  | game objects | 2 ms |
  | terrain | 1.5 ms |
  | shader warm-up | 3 ms |
  | collision | 4 ms (`CollisionSource.ts:79`, checked) |
  | packets | repeated portions of 4 ms |
  | declensions | 3 ms |
  | effects | unlimited |
  | grass | no budget |

  In the worst case this is ~15–17 ms. FrameXML runs in its own rAF (checked: `Loop.ts:825` and `FrameXmlWorldMount.ts:4124`), packets run in message tasks; the frame clock sees neither.
- **Proposal.**
  - One deadline per frame for all budgets: the target minus a moving average of the urgent work. Priorities: under the player → visible → preparation → preloading.
  - Run building, warm-up and decoding in a slot after the frame is submitted, not inside the callback.
  - Packets at the start of the rAF under an adaptive budget (NET-3), the FrameXML step in the same callback.
  - FrameXML's OnUpdate and DOM sync at most at 72 Hz.
  - Hold a constant number of periods, chosen by a moving 90th percentile (MEM-5).
- **What breaks:** UI timers see large elapsed steps.
- **A prototype in 1 day.** A log-only sensor in the live recording: the total budgeted work and the number of budgets that fired per frame. Rejected if fewer than 2% of frames have two or more budgets with a sum above 4 ms.

**ARC-6. GPU-ready resources.** Rewrite, 3–6 weeks · includes ENV-8, ENV-16, ENV-18, ENV-19, UNT-9 and MEM-6.
- **Contents.**
  - Binary tiles in flat arrays with ready matrices.
  - Aligned vertex and index blocks that can be viewed without copying.
  - Terrain buffers per tile, built by the gateway.
  - DXT from the BLP as S3TC together with the mips (pixels change, ENV-16).
  - The character atlas in a worker's OffscreenCanvas.
  - Freeing the CPU arrays after the upload.
- **Effect:** hitches from tile arrival and first textures go away, uploads and video memory shrink 4–8 times. The median frame does not change.
- **Order:** before ARC-2 or together with it.
- **A prototype in 1–2 days.** Decoding a Stormwind tile as JSON against binary; uploading 200 city textures as PNG against compressed. Rejected if the gain is below 3 times.

**ARC-7. FrameXML in one WebGL layer with an anchor solver in JS.** Rewrite · includes UI-3. The reviewers' estimates: 4–8 and 12–20 weeks; UI-2 is needed.
- **Design.**
  - A draw list per frame: quads with an atlas page, UVs (the 8 corner numbers are exact), vertex color, ADD or ALPHA blending, a desaturation flag, 9-slice backdrops, cooldown fans, clipped bars.
  - Glyph atlases by (font object, size, outline).
  - Sorting by strata, level, layer and sublevel.
  - Vertex buffers are retained and rebuilt only for "dirty" frames; the atlas of BLP UI textures is packed on the fly.
- **Input.**
  - A window listener in the capture phase checks the visible mouse-enabled frames in the client's order (strata, level, `hitRectInsets`) and sends OnEnter, OnLeave, OnMouseDown, OnClick, OnMouseWheel and dragging. If a frame is hit, the game's handler does not get the event; the canvas itself is `pointer-events:none`. `IsMouseOver` becomes arithmetic.
  - A real `<input>` or `<textarea>` is placed over an EditBox only while it has focus, so that the IME, the caret and the selection stay native. Hyperlinks have hit areas per text segment.
- **Models, portraits, the minimap:** into textures or, for the duration of the migration, DOM canvases with caveats about z-order.
- **Removes:** the JS of DOM syncing (3.4 ms per second plus spikes), 1–3 ms of style, layout and paint per long frame, ~15.5 thousand nodes and ~110 thousand listeners, the raster price of `mix-blend-mode: plus-lighter`, SVG filters, `clip-path` and the conic-gradient of cooldowns (INFERENCE).
- **Adds:** ~0.2–0.5 ms of CPU per frame and atlas uploads.
- **Risk.**
  - Parity of Cyrillic fonts, outlines and shadows.
  - Without an ARIA mirror the accessibility tree is lost.
  - The UI audit fixtures need a new way of inspection.
  - Line wrapping and ruRU declensions, EditBox and IME, scroll frames, `FrameXmlAccessibility.ts` and the 182 KB `style.css` are affected.
- **A 2-day check.** First a DevTools Performance trace in Electron in a city. Rejected if style, layout and paint together cost less than 1.5 ms per frame.

**ARC-8. WebGPU — defer.**
- **The shader edits do not carry over.** `WebGPURenderer` has no `onBeforeCompile` at all, so each of the ~34 shader edits would have to be rewritten in TSL. `CascadedShadows`, `FloatUniformSetters` and `ProgramWarmup` exist only for WebGL.
- **Bundles are limited.** `BundleGroup` is static: any change requires re-recording the bundle, and for the WebGL backend it, according to its own source, "gives no performance improvement".
- **The control profile** cannot be kept byte-exact on a different shader and rasterization path, so two renderers would have to be maintained.
- **The public page.** `navigator.gpu` needs a secure context (INFERENCE), so only the slower WebGL2 fallback backend would work there.
- **A 2-day check.** A separate page in Electron with 1500 meshes: CPU per frame of `WebGPURenderer` with and without `BundleGroup` against `WebGLRenderer`. Rejected if without bundles it is less than 2 times faster.

**ARC-9. Separate Electron processes for rendering and UI — not recommended.** The isolates are the same as with a worker, but the link is IPC. A transparent UI view will not let the mouse through to the world view, and two views are not composited synchronously. On the public page it is impossible altogether.

**ARC-10. Lua and layout in a worker** — UI-20, after ARC-4 and ARC-7.

**ARC-11. The protocol in a worker** — NET-17, not needed now; first NET-3, NET-7…NET-9 and NET-14.

## 5. The owner's decisions

- **MEM-1:** the baseline browser is ES2022 (Chrome 94+, Firefox 93+, Safari 16.4+ — three.js class static blocks; corrected 29.09). No restrictions for Electron.
- **MEM-4:** V8 flags (`--max-semi-space-size`), a diagnostic session with `--trace-gc`.
- **MEM-5:** frame pacing: `--uncapped` or a 72 Hz limit as a setting.
- **MEM-6:** the WebGL context-loss policy, if CPU copies are freed.
- **MEM-8:** the experiment with the ANGLE backend.
- **UI-22:** patching or vendoring fengari.
- **ENV-6:** grass by sectors — the field boundary and the instance order change.
- **ENV-16 / ARC-6:** compressed textures — pixels change (authored mips, as in the original client). Only as a separate profile.
- **RND-4b:** the Lambert base — touches the control profile, needs a proof of byte-for-byte equality.
- **RND-11:** the middle cascade every other frame — a quality trade-off.
- **NET-5:** the AutoQuality knobs. Lowering the lighting 2 → 1 contradicts the owner's instruction, so only with auto-quality turned on by them.
- **NET-21:** a 500 ms heartbeat — after comparing with the original and the server settings.
- **ARC-2:** DOM overlays a frame behind the world for the duration of the transition.

## 6. How to measure

- **MEM-1 first**, otherwise the stand and the game run code of different shapes. Then:
  - rendering, environment and units — a strict A/B on the test stand;
  - FrameXML, packets, DOM and GC — a live v2 recording: `frameXml.stepMs/onUpdateMs/seamTickMs`, `syncs.layout`, `syncsOutsideStep`, `packets.byOpcode`, heap checkpoints, a histogram of intervals in periods of 6.94 ms;
  - offline — `bench/framexml-probe.mjs` and the `FrameXmlBoot` + `CannedWorldSeam` pair.
- **Missing telemetry proposed for adding** (06.11: everything listed exists — the `visuals.*` and `units.*` sub-phases in a detailed recording, `poseWorker` and `shadow` in the recording, `netMs`/`frameXmlMs` in the frame clock, `doodadsPosed`, `--heap-profile=promoted`, the budget sum sensor `FrameBudgetProbe`, the scenes `bench/city-riders.json` and `bench/city-spells.json`):
  - the sub-phases `visuals.rigs/effects/particles` (UNT-2);
  - `poseWorkerStats` in the recording (UNT-3);
  - `shadowCascadeStats` (RND-6);
  - the `net` and `framexml` sections in the frame clock (NET-3);
  - `doodadsPosed` (ENV-12);
  - the `--heap-profile=promoted` mode (MEM-4);
  - a sensor for budgets adding up (ARC-5);
  - a test stand scenario with a crowd of riders (UNT-6);
  - a mass-effects scenario (UNT-4).
- **Picture equality:**
  - for "the picture does not change" items, a byte-for-byte comparison of test stand frames;
  - for items with a "pixel risk", a pixel comparison with a threshold and a look at the frame.

## 7. What was checked while compiling the catalog and what was not

Checked against the code and the build on 28.09:
- MEM-1: `vite.config.mjs:217–236` without `target`; all chunks of `dist/web/assets` and `dist/electron/.../web/assets` from 28.09 19:38 contain the "read from private field" helper; the main chunk has 873 `new WeakMap`; `bench/build.mjs:63` — `target: 'es2022'`.
- `src` has no compressed textures (there is only an `isCompressedTexture` check in `ResourceAccounting.ts:590`) and no `onUploadCallback`. The gateway serves `image/png`, the client decodes through `createImageBitmap` (`TextureLoad.ts:202–209`).
- `CollisionSource.ts:79`: `BUILD_BUDGET_MS = 4`; `:663`: `await response.json()`.
- Two permanent rAFs: `Loop.ts:825`, `FrameXmlWorldMount.ts:4124` (plus 3804, 4401); a separate rAF in `CharacterAtlas.ts:714`.
- `LiveWorldSeam.ts:3291–3308`: a string signature of the 144-slot bar on every tick and the cooldown signature `round(remainder/250)` with two events.
- `FrameXmlRuntime.ts`: `notifyMutation` defaults to `"layout"` (:1025), `SetText` calls it without a kind (~2716).
- `GlueLua.ts:264–275`: `next` recomputes `_arrayLength` on every call.
- `WorldView.ts:117–180`: `showWorldState` unconditionally updates the native frames, walks all objects and sorts once every 250 ms.
- `src/browser/input/Movement.ts:54`: `MOVEMENT_HEARTBEAT_INTERVAL = 200`.
- `AnimatedModel.ts:1342` and `ParticleRender.ts:314`: `frustumCulled = false`; `PoseEngine.ts:577` (`pagePoseEngine`): 1 worker without `?poseworkers=N`.
- `Gateway.ts:1116, 2289, 2537, 3508`: SHA-1 of the body for every response, `max-age=0, must-revalidate`.
- `WorldRenderer3D.ts`: `delete` on fields of units and placements (~5089–5112, 7660, 7700, 9464–9465).
- `VegetationWind.ts:280`: the program cache key has the wind profile appended.
- `WorldRenderer3D.ts` (~4123): `checkShaderErrors = rendererDebugShaderErrors()`; `bench/build.mjs` has no `define` for `import.meta.env`. The consequence "the checks are on at the stand" is an inference from the code.

Not checked:
- all the effect estimates;
- everything marked INFERENCE in the reports;
- the reviewers' counts from data and profiles: 85,855/16,543 placements, garbage shares from `bench/results/2026-09-28T03-33-25-798Z`, the call and program censuses.

The figures from profiles and censuses are taken from saved artifacts, but I did not repeat their computation.

## 8. Corrections from the detailed design (29.09)

Waves P1 and P2 of stage 12 are laid out by slices: [line-P.md](implementation/line-P.md), [P1](implementation/line-P-P1.md), [P2](implementation/line-P-P2.md). Nine authors reread the catalog's hypotheses against the tree and the recordings of 29.09. The method was reading code and analyzing saved recordings; the stand and the game were not run, so except where an artifact is named these are still **ESTIMATES and INFERENCES**. The full texts with evidence are in the "Corrections to the catalog" sections of parts P1 and P2 and in the [overview §11](implementation/line-P.md). If a number in §1–§7 disagrees with this section, the number here is right.

**Goal, milestones, ceiling (§1, §3.5, §3.6).**

- By the raw recording of 27.09 only **9%** of frames fit in 2 refresh periods at 144 Hz (13.9 ms). In **14.4%** of frames the callback's CPU does not exceed two periods, but the interval it runs in is 3 periods or more (the pair "callback → next interval", corrected by the review of 29.09; it was 16.7%); the callback starts 5.1 ms after the rAF timestamp at the median: part of the frame lies outside the callback (the FrameXML step, DOM, packets, GC, waiting for the GPU). For ≥ 95% of frames to become two-period frames, the callback's CPU p95 must be ≲ 8 ms; now it is 21.9 ms in the open world and 43 ms in a crowd.
- So the §3.6 rows "quick fixes + shadows + environment: thread 12.5–16.5 ms, on the 48/72 boundary" and "WebGL2 S1+S2 and quick fixes: 72 in most frames" are an **upper estimate**, not an expectation. By slices, wave P1 gives ≈ −0.8…−4 ms, and wave P2 another ≈ −3…−8 ms on loaded scenes (the sum of the upper bounds). The goal "≥ 95% of frames in 2 periods" is out of reach by the end of P2; what is reachable is "0 frames > 100 ms" and a shift of the open world toward 2–3 periods (overview §3). The estimates of the stack's ceiling (§3.5, §3.6, "a steady 72") remain hypotheses until the verdicts of prototypes P2-10…P2-12.
- **The gap "test stand ↔ live" is not explained:** the `city` stand has 8.4 ms of CPU, while live in a crowd the callback takes about 30 ms of CPU; the E-cores account for ×1.7, the rest is unknown. Crowd frames cannot be promised from the test stand; the breakdown is the new slice P1-00e and a DevTools trace in recording No. 1.
- Shadows in §1: "3.7 ms" is a JS profile figure. In the 27.09 recording `shadowDraws + shadowOther + shadowSkeletons` = 2.54 + 2.73 + 0.02 = 5.29 ms (sampled once every 500 ms, with instrumentation). The decision thresholds are set relative to recording No. 1 with one and the same tool (P1-22, P2-13).
- 12.02: the figure "first portrait 90.7 ms" was not found in the artifacts. In the 27.09 recording `render.portraits` in 240 slow callbacks is ≤ 0.2 ms; in the night hand-off, 14.8 → 1.19 ms (Node).

**Rendering (RND).**

- **RND-1 (shadows inside three).** The goal "shadow re-parameterizations → 0" is out of reach: three's shared `_depthMaterial` remains; the ceiling of sub-slice (a) is about 1.1 ms of `renderObject` self time. The shadow pass does not descend into bones; "10–28 re-parameterizations" is already the state after step 21; three does not copy `colorWrite`; three overwrites `customDepthMaterial` on every call; 166 of 459 batches are solid, 140 are alpha-key, so sub-slice (c) is split into c1 and c2 (P2-01).
- **RND-4a (wind).** Confirmed by recordings: wind programs 60 → 5 (crowd-64: 144 → 89, city 124 → 92) (P1-08).
- **RND-5.** (a) −0.03…−0.15 ms; (b) the uniform array setters do not reproduce: `flatten` is 0.0 ms in 9 of 9 profiles, the slice is reduced to a census; (c) two-pass siblings occur only in motion — NO-GO by default (P1-07).
- **Test stand.** "`checkShaderErrors` is on at the stand" is confirmed: `programEvents[0].checkShaderErrors: true` in `bench/results/2026-09-28T03-45-09-740Z.json`; in the game it is off (in the main chunk of `dist/web` `import.meta.env` is replaced with `{DEV:!1}`).

**Units and effects (UNT).**

- **UNT-1.** The body's passes differ not only in the texture: the two-sided pass of hair and cloak causes the alternation, and `sameBatchMaterial` excludes two-sided ones. Merging "by texture only" gives 3 → 3 calls for a human; 192 → 64 is reachable only at the `merged` level (the slot also carries the face side, P2-03a-4). Expectation for crowd-64: −0.15…−0.85 ms on the stand, not −0.6…−1. The city's 462/294 are from before edit 12 of step 21; 9.3 µs per call includes material switches (a call without a switch ≈ 1.6 µs); HumanMale is 953 KiB of vertices, not 346.
- **UNT-3.** `poseWorkerStats()` already exists; on the stand the effect is ≈ 0, acceptance is only live: −0.2…−0.8 ms (P1-06).
- **UNT-5.** Skinned meshes already have a rest sphere; in a dense crowd the gain is ≈ 0 (all casters are inside cascade 1), "−30…45%" is an upper bound. The main gain for units in the shadows is sub-slice P2-01b (P1-05).

**Environment and caches (ENV).**

- **ENV-1(a)** ("only in its own tile") is safe only for WMO doodads (99.6% of the extra copies) and only by the generator's guarantee: the local corpus has one violation per ~100 thousand copies. It is not introduced on the client; it was moved to the deferred P2-04x (a gateway restart window). The reselect pool is ≈ 10–12 thousand, not 85,855; six per-frame traversals of `#environment`; the bucket keys and lists are already reused (step 21); the live "12.1/17 ms" are single quanta of the profiler (P2-04…P2-08).
- **ENV-2, ENV-7, ENV-21.** In the city `commitPins` = 111.6 KB/frame, all of `#evictWmoResources` = 150 KB/frame, `#updateWmoGroups` 25 KB/frame; the `objectsAround` footprint is 11–16 tiles. `Set.clear()` does not save sets that are filled every frame; the "frame mark" was replaced by a per-touch counter, the eviction order does not change (P1-10…P1-13).
- **ENV-11.** 67 `delete` in `WorldRenderer3D.ts`; `exactOptionalPropertyTypes` forces `delete`, and five tests pin it by its text; the slice goes ahead only if the baseline has > 0 dictionary records (P1-09).
- **`doodadsPosed` already exists** (`#doodadsPosed`, reset in `#resetFrameCounters`, shown in the status line); only the export to `telemetry` is missing (P1-04).

**FrameXML (UI).**

- **UI-4/5/6.** The UI-5 numbers were taken before step 21. The seam already has the cooldown start and end edges — the "/250 buckets" block only adds 4 Hz. Proposal A2, taking the array length through `rawlen`, is not equivalent to the shift; "17 ms" is one profiler quantum; "128" = 64 × 2 sides (P1-14…P1-16).

**Network and diagnostics (NET).**

- **NET-1.** The raid grid and the boss/arena frames are not turned off by the replacement class; the stock tot/focus/pet/party frames borrow portraits from the native ones, so `showUnitFrames()` cannot be skipped entirely. The `creatureModels.request` loop is the only path for model requests (P1-20).
- **NET-6/7/9.** The `out` option of `unzlibSync` truncates silently; `state` in the recordings is 0.43–0.48 ms (not 0.72); NET-7: 7–8 hops and 7–8 promises per packet; 454 opcode comparisons (not 425). Packet headers are encrypted with stream RC4, so the message task has to do the framing (`tryReadPacket`, P1-21b).
- **NET-22 (RND-21, MEM-15).** The hooks are installed not for the whole recording but for one pass every 500 ms; the direct price of installing and removing them averages 0.06 ms per sample (117 samples; MEASURED). Nobody has checked the inference "deoptimization overstates JS time": P1-02b starts by measuring the mechanism.

**Memory, GC, build (MEM).**

- **MEM-1 is broader than the catalog.** The Vite build lowers not only `#private` but also public class fields (`__publicField`: 58 places in the main chunk, the helper is also in `PoseEngine.worker-*.js`) and the `x.#y++` wrappers (146 places). The main chunk: 3784 reads, 781 writes, 883 `new WeakMap`; 18 of the 26 JS chunks of `dist/web/assets` contain "read from private field". `build.cssTarget` defaults to `build.target` (Vite 6.4.3), so `target: "es2022"` alone would also change the CSS lowering — P1-01 pins it. MEASURED: 1.5% of the non-empty samples of the live recording are inside esbuild's helpers.
- **Tools.** `bench/run.mjs --heap-profile` is a boolean flag: the form `--heap-profile=promoted` silently starts a run without a profile (P1-03a). `.runtime/perf-step21/series.mjs` writes its log and result to a hard-coded folder and does not read `--capture-abba` results. `bench/analyze-live.mjs` takes two positional arguments (`<capture.json> <report.json>`); there is no histogram of intervals in refresh periods anywhere (P1-00c).

**Architecture (ARC).**

- **ARC-5.** The sum of the budget constants inside the callback is ≈ 19 ms (15–17 in the catalog), the table was missing six limiters; "declensions 3 ms" is a one-off dictionary build (P2-09).
- **ARC-4 (Lua 5.1 in WASM).** The prototype of 29.09 (`.runtime/perf-step23/arc4/smoke`, wasi-sdk 34.0, Lua 5.1.5, `node:wasi`): pure Lua in WASM is 3.8–20× faster than fengari, memory 15 MB. The JS↔Lua bridge was not measured — that is the job of P2-12. Lua 5.1.5 has no `lua_absindex`, `lua_pushglobaltable`, `luaL_traceback`; LuaBitOp is not available locally; the system Node 20.18 does not compile the exnref build, Node 22.23.2 does.

## 9. Comparison with the analysis of the original client (29.09)

A static analysis of the renderer of `Wow.exe` 3.3.5a — [CLIENT_RENDER_OPTIMIZATIONS.ru.md](https://github.com/MrGreenCheezz/tswow-web-client/blob/a6ea642fe3d524aa127bfb4d2795ab2ddad7a70f/docs/archive/CLIENT_RENDER_OPTIMIZATIONS.ru.md), §10 "Applicability". Its borrowings were compared with the catalog, the measurements in [PERF_STATUS.md](PERF_STATUS.md) and the code. The analysis adds no new major directions; it confirms the chosen ones and removes one.

**Already in the catalog.**

| Borrowing (§10 of the analysis) | Catalog item | Note |
| --- | --- | --- |
| 1. Merging batches into a shared VB, one call per group | RND-16, RND-3, UNT-1 | Instances of one model are already in an `InstancedMesh` here. Merging materials was measured (step 18): FPS +4.2%, CPU −5.9%, rejected |
| 2. A shared IB and a queue of dynamic geometry | UNT-4(a) | Particles: one buffer and call per (blend, fog, texture) — the same scheme as the original's `BatchDoodad`/`M2BatchParticles` |
| 3–4. A shadow copy and a journal of device states | ARC-1 | three already caches GL state (`WebGLState`); GL calls are 0.64 of the 8.9 ms of `render` on the stand, the price is in the per-object JS wrapping. There is no point in copying the D3D9 scheme |
| 7. Fading in instead of popping in | is in the code | Fade copies of materials, `cloneMaterialFaded` in `WorldRenderer3D.ts` |
| 8. A bone palette at most once per frame by a dirty flag | UNT-12, UNT-3 | The pose worker and a shared palette texture |

**Removed or demoted.**

- **RND-17 (outdoor occlusion).** The original does not apply GPU queries to the world (the consumers are the sun, the moon and halos). Our frustum + WMO portals are the same path as the client's.
- **Selecting terrain triangles by the hole mask on the CPU.** A technique of the D3D9 era; not needed on the GPU path.
- The number of calls by itself is not the main price of a frame (see row 3–4), so read the wording of §10 of the analysis, "directly hits our 2000+ calls", through ARC-1 and step 18.

**New.**

**RND-23. `antiportal` WMO groups.** Quick · new · conformance to the original rather than speed.
- **In the original.** A group named `antiportal` does not register portal geometry (`0x007D82E0` → `0x007D81C0`, `notes/portal-occlusion.md`).
- **Here.** The name does not occur in `src/` and `tools/`; `WmoModel.ts`/`WmoOcclusion.ts` do not distinguish it.
- **To do.** Find such groups in the client's corpus, check whether we draw them and whether they take part in portal selection; bring this to the client's behavior.
- **Effect:** not measured; possibly extra calls and wrong visibility in individual WMOs.

**ENV-23. Range corrected for the field of view.** Quick · new.
- **In the original.** `farclip / cos(fov/2) − farclip` (`0x0079A870`) is an addition to the range so that the corners of the frame are not cut off before the center.
- **Where it is here.** The streaming and far-object distances; `far` in `WorldRenderer3D.ts` (~3643).
- **Effect:** quality at the edges of the frame, not speed; first check whether we have such a cut-off.

**Small things without an effect estimate:** an 8×8 LUT texture rebuilt only on a color change (modeled on `CWorld::shadowMod`) instead of rebuilding materials; hard limits at peaks (weather ≤ 0x95 records, minimap ≤ 4 units and 40 marks).
