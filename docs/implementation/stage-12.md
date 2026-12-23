# Stage 12. Performance

> Part of the [implementation plan](https://github.com/MrGreenCheezz/tswow-web-client/blob/a6ea642fe3d524aa127bfb4d2795ab2ddad7a70f/docs/archive/IMPLEMENTATION_PLAN.ru.md). The items of the stage are in the [work plan](../WORK_PLAN.md).
>
> **The detailed slices of waves P1 and P2** (order, files, tests with mutations, measurements, gates, schedule, the owner's decisions) are in [line-P.md](line-P.md) (overview), [line-P-P1.md](line-P-P1.md), [line-P-P2.md](line-P-P2.md). The milestones below are a framework; where numbers and order differ the slices are right: they were checked against the code on 29.09 and take the corrections to the catalog into account.

Common to the stage. The specs are in the [optimization catalog](../OPTIMIZATION_CATALOG.md), by ID; here there are only the milestones, the order, the acceptance and the ownership. The measurement method is catalog §6.

**The acceptance rule of a perf item.**
- A strict A/B on the stand: `node bench/run.mjs` with matching fingerprints of the code, resources, browser, GPU and settings.
- For "the picture does not change" items — byte-identical stand frames. For items with a "pixel risk" — a comparison with a threshold and a look at the frame.
- Live confirmation — by a v2 recording (`webclientRecordFreezes()`), by the histogram of intervals in periods of 6.94 ms and CPU ms against the 13.9 ms boundary.
- A gain in stand FPS without a live recording does not close an item.

**MEM-1 goes first** (12.03): without it the stand and the game run code of a different shape (catalog §2), and comparisons made before it do not carry over.

### 12.01 — A new live baseline and one frame target
- **Approach.**
  - Record the P0 scenes: entering the world, moving through Goldshire, Stormwind (a crowd), a WMO interior, the first fight. 3 × 60 s each, 1920×1080, DPR 1, a visible Electron window with 144 Hz vsync, the stock HUD, the owner's settings.
  - A v2 recording plus one DevTools Performance trace in the city.
  - Reduce the targets to one line: p95 ≤ 13.9 ms (2 periods of 144 Hz) and p99 ≤ 20.8 ms in the P0 scenes, 0 frames > 100 ms in 60 s. The owner approves the threshold, and it is recorded in `CLIENT_PARITY_PLAN.md` §6. The five former targets are marked outdated.
- **Acceptance.** A report in `docs/PERF_STATUS.md` (step 22), with the build fingerprint and the source hash.
- **Dependencies.** Better after 12.03, so that the baseline is on the ES2022 build. Keep the first recording made before MEM-1 as a point of comparison.
- **Size and files.** M; `bench/analyze-live*.mjs` (no changes), `docs/PERF_STATUS.md`.

### 12.02 — Live confirmation of steps 20–21
- **Approach.** From the v2 recording of 12.01 check: ProgramWarmup "units first" (the share of waiting for linking in the freeze windows), the pose worker against `?poseworker=0`, portraits (the first one — 90.7 ms), streaming, the deferred FrameXML layout (0+1 DOM pass a frame), the lookdev shadow casters.
- **Acceptance.** Every statement of steps 20–21 in `PERF_STATUS.md` gets the mark "confirmed live" or "not confirmed" with a number.
- **Size.** S (analysis of recordings).

### 12.03 — The package of quick changes of catalog §3.1
- **Approach.** 13 catalog items, the picture does not change. The order:
  1. MEM-1 — `build.target: "es2022"` in `vite.config.mjs`.
  2. NET-22 — the recording hooks are installed once; `import.meta.env` in the stand's bundle.
  3. UNT-5, UI-5, UI-6, UI-7, UI-11, UI-12, UI-4, NET-1 (UI-24 dropped, slice P1-20 [line-P](line-P.md)), UNT-3, RND-5, RND-4a.
  4. MEM-2, ENV-2, ENV-7, ENV-21, ENV-11.
  5. NET-6, NET-7, NET-9.
  - MEM-4 (V8 flags) — separately, decision 0.4i.
- **Acceptance.** For each — the stand A/B from the catalog. For the whole package — a live v2 recording afterwards (compared with 12.01).
- **Dependencies.**
  - UI-5…UI-12 touch `FrameXmlRuntime.ts`, `LiveWorldSeam.ts`, `GlueWidgets.ts` — hot files of lines A1/A2. Do them in a wave where the perf line owns those files, or hand them over as mini-slices.
  - NET-1 overlaps with 3.01 (the combat log with the stock chat).
- **Size and files.** M (13 small slices); `vite.config.mjs`, `bench/build.mjs`, `AnimatedModel.ts`, `FrameXmlRuntime.ts`, `LiveWorldSeam.ts`, `FrameXmlCurrency.ts`, `GlueWidgets.ts`, `GlueLua.ts`, `WorldView.ts`, `EnterWorld.ts`, `PoseEngine.ts`, `FloatUniformSetters.ts`, `VegetationWind.ts`, `Terrain.ts`, `WorldMaterialCache.ts`, `WorldRenderer3D.ts` ⚑, `SessionProtocol.ts`, `WorldConnection.ts`, `PacketReader.ts`, `WorldSubmissionCapture.ts`.

### 12.04 — The shadow pass
- **Approach.** RND-1 (a flat list of casters, culling per cascade, depth BatchedMesh for statics, `colorWrite=false`), RND-6 (the far cascade periodically), RND-7 (no full walks for the sake of flags). Lighting quality 2 is kept.
- **Acceptance.** Live 3.7 → ≤ 2.2 ms a frame in the city (`worldSubmission.partsMs.shadow*`), `parameterDerivations.byPass.shadow` → ~0. Frames of the enhanced profile — a comparison with a threshold (shadow bits at sub-texel edges); the control profile without changes.
- **Size and files.** L; `CascadedShadows.ts`, `WorldRenderer3D.ts` ⚑.

### 12.05 — Managing the environment
- **Approach.** ENV-1 … ENV-5, ENV-10 (a tile's arrival without rebuilding the footprint, eviction without a full rebuild of the pins, reselection without a full scan, fewer walks over the retained, `#updateInstances` without a full rebuild of the buckets, the demand of `EnvironmentClient`). ENV-6 (grass by sectors) — after decision 0.4i.
- **Acceptance.** Tile arrival hitches 8–17 → 1–2 ms; `render.env + render.evict` −1–3 ms; garbage −0.3 MB a frame (catalog §3.2 item 2).
- **Size and files.** L; `WorldRenderer3D.ts` ⚑, `EnvironmentClient`, `GroundCover.ts`.

### 12.06 — One frame scheduler
- **Approach.** ARC-5: a common frame clock for rendering, FrameXML (now it has its own rAF: `FrameXmlWorldMount.ts:4124`), packets and streaming in. Also here: the warm-up budget RND-18 and the limit on holding programs up to 30 frames (`WorldRenderer3D.ts:710-725`).
- **Acceptance.** The budget addition gauge (catalog §6) shows that the sum of the budgets ≤ the frame. In a live recording packets and FrameXML are visible to the frame clock.
- **Size and files.** L; `game/Loop.ts`, `FrameXmlWorldMount.ts`, `ProgramWarmup.ts`, `WorldRenderer3D.ts` ⚑.

### 12.07 — Draw calls of unit bodies
- **Approach.** UNT-1 (one body draw call per pass — a material with texture slots), UNT-12 (one palette texture), UNT-8 (shared vertex buffers).
- **Acceptance.** −1.2–1.8 ms a frame for a crowd live; world-crowd-64 — the number of unit draw calls; character frames byte-identical or within a threshold.
- **Dependencies.** Overlaps with 6.01, 6.02 (NPC equipment adds draw calls). First 12.07, or a measurement of the price of 6.01/6.02 before and after.
- **Size and files.** L; `AnimatedModel.ts` ⚑, `ModelBuild.ts`, `CharacterAtlas.ts`.

### 12.08 — Effects and particles
- **Approach.** UNT-2 (pose spell rigs like units, do not pose hidden ones), UNT-4 (batched particle draw calls, simulation in a worker), UNT-13 (units with emitters are culled).
- **Acceptance.** `render.visuals` on average 3.4 → ≤ 2 ms, at worst 14.1 → ≤ 6 ms (the mass effects scenario of the catalog).
- **Dependencies.** Overlaps with 6.12–6.15 (missiles, beams, particles). The order is 12.08 first, or new effects on the batched scheme from the start.
- **Size and files.** L; `Particles.ts`, `ParticleRender.ts`, `SpellVisuals.ts` ⚑.

### 12.09 — FrameXML layout without reading the DOM
- **Approach.** UI-2: our own anchor layout engine, the renderer does not read the DOM; then UI-9, UI-21.
- **Acceptance.** Layout synchronization on average 2.5 → < 0.5 ms, maximum 5.7 → ~1 ms (a live v2 recording, `syncs.layout`); the MPQ vertical window tests without changes.
- **Size and files.** L; `ui/framexml_compat/FrameXmlDomRenderer.ts`, `FrameXmlRuntime.ts`.

### 12.10 — Environment draw calls
- **Approach.** RND-3 (WMO rooms in one multi-draw per model and material), then RND-16 (texture arrays, batched M2 statics).
- **Acceptance.** Environment draw calls in the city 371 → ~165 → ~40; a pixel comparison of the coplanar runs.
- **Dependencies.** ⚑ The parallel session is changing `WmoOcclusion.ts` and the choice of rooms — build RND-3 on top of its `setVisibleAt`. After 7.03 (the distance of doodads and rooms).
- **Size and files.** L; `WmoGeometry.ts`, `WorldRenderer3D.ts` ⚑.

### 12.11 — The resource pipeline
- **Approach.** ENV-8 (the worker owns the decode), ENV-14 (the splat is a shared texture array), ENV-15 (textures outside the submission), ENV-18 (collision off the main thread and without a repeated load), UNT-9 (the character atlas without copies), MEM-6 (CPU copies after the upload — decision 0.4i).
- **Acceptance.** No frames > 30 ms on a tile's arrival and texture loading on the "Goldshire — Stormwind" route (a live recording); `texSubImage2D` outside the freeze windows.
- **Size and files.** XL — slices by ID; `EnvironmentTileDecode*`, `TerrainSplat.ts`, `TextureLoad.ts`, `CharacterAtlas.ts`, `game/CollisionSource.ts`.

### 12.12 — Packets and events
- **Approach.** NET-2 (the SPELL_GO work outside the packet task), NET-4 (the fan-out of store events), UI-14 (unit events in the seam), UI-8 (polling the seam → revisions).
- **Acceptance.** Spikes in combat and when a crowd appears: `packets.byOpcode[].ms` by the profile, not by wall time. The city-arrival scenario — the worst CPU frame 40.8 → ≤ 20 ms.
- **Dependencies.** M-8 (the combat log, 3.01) adds the processing of combat packets — design it outside the packet task from the start.
- **Size and files.** M; `WorldClient.ts`, `WorldStore`, `LiveWorldSeam.ts`.

### 12.13 — Riders, strafing, animated doodads on the worker
- **Approach.** UNT-6, ENV-12.
- **Acceptance.** −1–1.4 ms with 20 riders in the city (a new stand scenario from the catalog).
- **Size and files.** M; `PoseEngine.ts`, `AnimatedModel.ts` ⚑.

### 12.14 — Test prototypes of the rewrites
- **Approach.** Catalog §3.3: each prototype takes 1–3 days with a rejection criterion written down in advance.
  - ARC-1 S1 — shadows in raw GL; rejected if the CPU per cascade falls less than 3 times.
  - ARC-2 — the stand in a DedicatedWorker; rejected if the worker's CPU is higher by 15%.
  - ARC-4 — PUC Lua 5.1.5 in WASM, loading the stock FrameXML in Node; rejected if it is less than 3 times faster or takes more than 150 MB.
  - ARC-3 — selection in flat arrays on the Stormwind tiles; rejected if the saving is less than 1 ms.
  - ARC-6 — a binary tile against JSON, 200 PNG textures against compressed ones; rejected if the gain is less than 3 times.
  - ARC-7 — a trace of the DOM cost in Electron; rejected if styles, layout and paint are less than 1.5 ms.
  - WebGPU (ARC-8) is deferred.
- **Acceptance.** For each prototype — a record of the result (accepted or rejected, with a number) in `PERF_STATUS.md` and the owner's decision on the rewrite.
- **Size.** XL (a series of prototypes); the branches A/B/C — catalog §3.4.

### 12.15 — AutoQuality
- **Approach.** NET-5: look at the frame interval and the GPU, not only at CPU p95 > 26 ms; do not lower the scale below 100% if it brings no speed-up. Now the ladder goes down to 40%, while the render floor is 50% (`AutoQuality.ts:27`, `WorldRenderer3D.ts:7885`). Lighting 2 → 1 only when the owner has turned auto quality on. The default value is decision 0.4d.
- **Tests.** `tests/auto-quality*.test.mjs`: with a CPU-bound frame the scale does not go down; with a GPU-bound one it goes down by steps; the mutation — return the condition on CPU p95.
- **Size and files.** S; `AutoQuality.ts`, `ui/SettingsModel.ts:67`.

### 12.16 — GC
- **Approach.** MEM-4: first `--trace-gc` in a diagnostic Electron session and `--heap-profile=promoted`, find the trigger of full collections. Then an A/B of `--max-semi-space-size` (decision 0.4i). The remaining garbage of ≈0.8 MB a frame — by NET-12, NET-13, UNT-10, UNT-11, MEM-9.
- **Acceptance.** Full collections on a 60-second route — their number and duration before and after.
- **Size and files.** M; `electron/main.cjs` (flags), hot paths by ID.

### 12.17 — The formal loop and the baselines
- **Approach.** Approve the replay fixtures (`BenchmarkManifest.ts:119-154`, now all `pending`): Goldshire, Stormwind, an interior, combat. Run the A/B of atlas anisotropy R1 (`WorldRenderer3D.ts:3465, 7803-7806`). Update `bench/baseline*.json` (from 20.09) — one baseline, a record in `bench/README.md`. Add the missing telemetry of catalog §6.
- **Size and files.** M; `BenchmarkManifest.ts`, `bench/*`.

### 12.18 — The GPU gap between the stand and the game
- **Approach.** Live 9–14 ms at 1045×900 against 4.8–5.3 ms on the stand at 1920×919. Separate the CPU waits from the pure GPU time (`gpuRollingMedianMs` includes the waits). Check the influence of the Parsec capture (a virtual 144 Hz display) — **without touching Parsec**: compare with a recording on the owner's physical monitor, if there is one, or with the window in the background and in the foreground.
- **Acceptance.** An explanation of the gap with numbers in `PERF_STATUS.md`.
- **Size.** S (diagnostics).

### 12.19 — The FrameXML mount
- **Approach.** Measure `bench/framexml-probe.mjs` again: the cold and warm mount (24.09: 49.2/11.3 s; the 28.09 fixture: 20 s) and the idle HUD after PetPaperDollFrame, EquipmentManager, TotemFrame, CombatFeedback and the new files of stage 3 were added.
- **Acceptance.** Numbers in `PERF_STATUS.md`. If the mount has grown by more than 20% — an item in stage 3 (lazy LoD, UI-10).
- **Size.** S.
