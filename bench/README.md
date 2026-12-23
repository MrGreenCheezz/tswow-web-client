# Local Three.js benchmark

```powershell
npm run bench
npm run bench -- --trace --label diagnosis
npm run bench -- --baseline bench/results/<baseline-timestamp>.json --label candidate
npm run bench -- --scenario world-crowd-50,world-crowd-200 --trace --diagnostic
npm run bench -- --scenario world-crowd-10,world-crowd-50,world-crowd-64,world-crowd-200 --label crowd-lod
npm run bench -- --scenario world-crowd-50 --capture-abba --label capture-abba
npm run bench -- --additive-probe
```

You need the dependencies from the lock file, Node ≥22.15 and Google Chrome. On this workstation
the runner automatically uses `.runtime/node/node.exe` if the system Node is older.
`BENCH_CHROME_PATH` lets you choose another installed Chrome.

The first run prepares the resource cache automatically through the local gateway
(`BENCH_GATEWAY_URL`, `http://127.0.0.1:8090` by default), opening the scenes separately.
Later runs read the frozen bytes and check their SHA-256. The code, resources,
browser version, GPU and parameters are written to JSON. The cache is tied to the chosen client;
another dataset needs a separate baseline and a new cache. The client must not be changed during
a comparison. The render code is built before every run.
The animation Web Worker is built as a separate entry point; the server serves its compiled JS
at the URL the client uses. Its sources are part of the measurement's overall source fingerprint.
If a previously unknown resource is found at the edge of visibility, the runner treats that
pass as preparation and automatically repeats the scenario in a new Chrome (at most three
such retries). The decision does not depend on frame times. Errors are not masked by picking the
"best FPS". Once the cache is frozen, the first full pass without new resources is accepted.

`bench/config.json`: 1280×720, pixelRatio 1, seed 12340, 5 seconds of warm-up after loading
finishes, 20 seconds of measurement. The route is a function of elapsed time, not of the
number of frames, so the speed of movement does not depend on FPS. What is measured is the RAF cadence
in headless Chrome with the FPS limit off; CPU submit and asynchronous GPU queries
are reported separately. This is not a measurement of a physical display's latency.

**Lead-in before the measurement window (12.12, 12.29).** Between preparing the scene and measuring, the runner samples
the external load for about 2.5 s, and the page draws nothing during that time. In such a pause the video card drops its clock
(measured: from 2,010 to 502 MHz, with a return in about a second), and the first 0.85 s of the window in a heavy scene ran 1.3–1.9 times
slower than the rest of the run. So `run()` first draws 1.5 s of frames without recording (time stands still in them, the replay
reset comes after them), and only then starts the window. Results of heavy city scenes taken before 12.12
contain that slow second: it raises the average frame of the real Dalaran by 0.3–0.7 ms (two pairs of
adjacent runs), and frames longer than
50 ms in the first second have nothing to do with the client's code. In the four baseline scenes the effect is 1–3% on the first second; the baseline
of 11.12 was not retaken. `--trace` starts the profile before the lead-in, so the profile is 1.5 s longer than the window.

On Windows `cpu-policy.ps1` picks the fastest `EfficiencyClass` through Win32's
`GetSystemCpuSetInformation` and restricts only the test Chrome's processes to those CPUs
before the warm-up. The topology, the chosen logical CPUs and the affinity are saved to JSON;
the CPU choice is part of the conditions hash. This removes free migration between P- and E-cores
on a hybrid processor. Other processes and the overall power plan are not changed.
The old baseline without CPU pinning (`bench/baseline.json`, step 0) is kept only as history;
there is one baseline for comparisons, `bench/baseline-pcores.json` (see "One baseline" below). A change of conditions
must not be counted as a speed-up of the source code.
Before starting Chrome and around every measurement the runner samples the external CPU load,
excluding its own processes. More than 2 busy CPU cores make the run invalid;
the result keeps the reason and the most active processes. This is protection against competing
load, not an attempt to pick the best FPS automatically. This check does not
rule out competition for the GPU: heavy applications must stay out of a comparison run.

- `movement`: the real `WorldRenderer3D`, map 0, local terrain/splat/grass/scenery,
  10 characters, crossing x=-9600. Only the start of the route is warmed up in the browser;
  new tiles and models must go through ordinary streaming in the measured section.
- `crowd-10/50/200`: exactly that many animated HumanMale, real textures,
  228 bones on the current client, independent Stand/Run phases. The shipping
  `AnimatedModel`/`ModelBuild` are used. This is a separate laboratory scene: the game's
  `WorldRenderer3D` has a limit of 64 and does not exercise 200 models at once.
  There is no HUD, network simulation, varied equipment or server behavior.
- The additional `world-crowd-10/50/64/200`: the real world with the player and 9/49/63/199 NPCs;
  the character walks around a square crowd in a circle, admission remains limited to 64.
  The preparation goes through eight directions to exercise the retained hidden rigs as well.
  This is a separate profile for world/units/shadows, not a replacement for the laboratory's 200 visible models.
  In the 10/50/64/200 series the first three cases show how the cost changes within
  the admission limit, and 200 checks the cost of hidden NPCs under the same limit of 64.
`--diagnostic` is allowed only together with `--trace`: it saves data even under external
load and adds counters of bone updates and of skipped hidden NPCs. It is always marked
valid=false/comparable=false; neither the FPS nor this instrumented code serves for an A/B.

`--capture-abba` runs four consecutive 20-second passes of
`world-crowd-50` in one Chrome: the world submission recording is off, on,
on, off. No other diagnostic instrumentation is turned on.
Every pass saves FPS, CPU, GPU, the JS heap peak, the load conditions and the raw frames
in `captureAbbaResult.runs`; external load above two cores and new resources make the
result invalid. This is a separate experiment with the overhead of recording,
`comparable=false` for the ordinary render baseline.

A live recording through the diagnostics window `O` → "Record freezes (60 s)" («Записать фризы (60 с)») now saves
`events.checkpoints[].renderer.worldSubmission`. One world pass every 500 ms
is split into `matrices`, `mainSkeletons`, `mainDraws`, `shadowSkeletons`,
`shadowDraws`, `shadowOther`, `other`. These are non-overlapping CPU intervals:
their sum equals `totalMs`; the GPU and the work between callbacks are not included.
`mainDraws`/`shadowDraws` in `calls` are the actual draw calls from renderer.info,
and `ageMs` is the age of the sample at the checkpoint. `hookSetupRestoreMs` accounts for
installing and removing the hooks; the additional timer calls inside the pass remain
in the measured intervals. Such a profile locates the cost but does not serve as an FPS A/B.
Without an explicit recording this tool is off. In `--diagnostic` the same data is
in `scenarios[].worldSubmissions`; that is a check of the tool, not a recording of the game client.

The same recording is started by the DevTools console command `webclientRecordFreezes()` (F12 in Electron): 60 seconds
or until it is called again, and the file saves itself. This way it can also be made with the original FrameXML
interface, where the `O` key opens the friends window.

Since version 2 the freeze recording contains what the test stand does not have: `jsProfile` — JS stack samples from the
Self-Profiling API for the whole minute, including work between frames (packet handlers, continuations of
loads) and the FrameXML interface step, which runs in its own `requestAnimationFrame` and is not part of `cpuMs`;
`frameXmlSteps`/`frameXmlSyncs` — HUD steps and repaints between frames longer than 4 ms; `packets` —
time of the packet handlers by opcode and by second, `slowPackets` — individual packets longer than 4 ms;
`heap` in checkpoints. The profiler needs the page header `Document-Policy: js-profiling`:
it is set by `vite.config.mjs` (`WEB_JS_PROFILING=0` — without it) and by the Electron shell (`--no-js-profiling`
— without it); without the header the recording works as before, and `entrySupport.jsProfiler` explains the reason.
Chromium on Windows takes a sample every 16 ms (a 100 ms freeze is about 6 samples); there are no GC markers.

`node bench/analyze-live-profile.mjs <capture.json> [--maps dist/sourcemaps] [--threshold 50] [--out report.json]`
breaks down every interval between frames that is longer than the threshold: functions by self and inclusive
time, files, typical stacks, and next to them the sections of the game frame, FrameXML steps, slow packets,
scripts of long animation frames and the heap. Positions of the minified build are translated to the sources by
the maps in `dist/sourcemaps` — `vite build` writes them (`sourcemap: "hidden"`; the maps are moved out of `dist/web`
and do not get into the Electron build or the player's app). The maps must be from the same build that made the recording.
`--js-profiling` of `bench/run.mjs` serves the test stand's page with the same header (`valid=false`),
to measure its price.

`node bench/analyze-live.mjs <capture.json> <report.json>` summarizes a live recording:
full RAF/CPU, 1% low, >30 ms, ten-second sections and the breakdown of the world submission.
`checkpointTimeline` matches the same ten-second sections with the number of characters,
skeletons, draw calls, resources and the cost of the individual stages of submitting the world.
If the recording contains `drawKindsMs`, the summary and `checkpointTimeline` show the time of
`mainSkinned`, `mainNonSkinned`, `shadowSkinned`, `shadowNonSkinned` inside
`mainDraws`/`shadowDraws`.
For old recordings the corresponding distributions have `count: 0` and `mean: null`.
In new recordings `animationLod` shows the number of characters by distance and the number of
full and skipped pose updates; in old recordings these fields stay empty.
The summary clearly distinguishes all frames from the selected slow callbacks and from the GPU rolling windows.

`node bench/live-periods.mjs <capture.json>... [--period 6.944] [--json out.json] [--vs <capture.json>...]`
counts a live recording in refresh periods (144 Hz: P = 6.944 ms, `k = round(interval / P)`):
interval percentiles in ms and periods, the share of intervals within ±0.7 ms of a multiple of P (below 90% —
a warning: the display is not 144 Hz), a histogram of periods, K2 — the share of frames with k ≤ 2 (the frame target,
`docs/implementation/line-P.md` §3), callback CPU against two periods, the hidden price H (callback CPU ≤ 2P while the interval it runs in —
the next row's — is ≥ 3 periods), CPU buckets by the same pair, the delay of the callback's start from the rAF, 10 s windows, the heap (growth by checkpoint, drops ≥ 20 MB and
intervals > 50 ms that ended between the previous checkpoint and this one), warnings when the window is not 1920×1080, summaries of FrameXML, packets, programs and LoAF, the telemetry fields of
P1-04 if present, and the target check (K2 ≥ 95%, p99 ≤ 3 periods, 0 intervals > 100 ms). Several
files are passes of one scene: a row per file, medians, the worst pass (the target is judged by it);
`--vs` is a second group and the difference of medians, marked if it is larger than the spread of the passes.

`--scenario city-arrival` is the same square, but the crowd appears during the measurement: the preparation runs
with the player alone, then 8 units arrive every second (all 127 by the 16th second), as when riding into a
city. The ordinary `city` builds everyone before the measurement and therefore does not see the price of a unit's first appearance: building
the shaders of its materials and of the spawn-fade clones, decoding textures, parsing animations from the worker.
The first measurement, 27.09: 87 FPS on average, but a 1% low of 14.5 FPS and frames of 278/200/135 ms (`--trace`:
7 unit programs were built in `render`).

`--scenario city` is Stormwind, the Trade District (`bench/city.json`): the city's real WMO,
floor 93.95, 128 units within the radius (64 are admitted) from 17 different displayIds — guards, various
races, a child, a wolf; 16 walk in a circle. 1920×919 and the settings of the live recording: lightingQuality 2,
glow, god rays, grass 80/3. The camera orbits the player at 18 yards. The scenario runs alone
(it has its own viewport); the `city` block enters the configHash only of its own runs. This is the stand closest
to a live crowd: ~1300 draw calls, as in the recording of 23.09.

`--city <file>` replaces the square:
- `bench/city-spells.json` — the same square, 8 units are casting;
- `bench/dalaran.json` — Dalaran;
- `bench/city-riders.json` (06.11, 12.13) — the same crowd, but 20 standing NPCs sit on mounts. The mounts have five skeletons: horses, wolf, ram, mechanostrider (the `mounts` block: `displays` and `riders`). The riders are every sixth NPC from the first; the stand hands their models to the renderer as `creatureDisplays`, like the live client's cache. 8 riders end up in the frame.
- a real city (11.12, 12.27) — a file that `bench/real-city.mjs` writes: everything the server shows around a point, every creature and every game object in its place. It has no grid crowd (`population` 1).

**A real city (11.12, 12.27).** The grid crowd stands within 27 yards of the player and contains no game objects, so it does not show what stands beyond 60 yards and what the server's objects add. That is how the test stand missed the minimap floor rays (12.26) and the fact that a populated city does not fit in the model caches (12.28).

```powershell
node bench/real-city.mjs <world dump .sql> --base bench/dalaran.json
node bench/run.mjs --scenario city --city bench/local/dalaran-real.json --settings <settings file>
```

- The input is a dump of the world database as TrinityCore distributes it (`TDB_full_world_335.*.sql`). It is read as a stream; nothing is written to the database.
- The point, map and graphics are taken from the `--base` file; the radius `--radius` is the server's visibility distance (`Visibility.Distance.Continents` in `worldserver.conf`; 100 yards without the key), the height is `--height` (60).
- What remains is the spawns of the ordinary world (`spawnMask & 1`, `phaseMask & 1`) without triggers. Holiday spawns are included only if the holiday's number is given in `--events` (for example, `--events 2` is the Feast of Winter Veil).
- The appearance rows of creatures and objects are requested from the local gateway (`BENCH_GATEWAY_URL`, 127.0.0.1:8090); a spawn whose appearance the gateway does not know is skipped and counted in the output.
- The file is written to `bench/local/` (outside Git): it contains database rows.
- What the scene lacks: creatures stand still (paths and wandering are not reproduced), weapons in hands are not drawn, there are no auras, spawn pools and conditions are not evaluated.
- The center of Dalaran from TDB 335.24081: 165 creatures (143 appearances, 56 models), 228 game objects (49 appearances); with the Feast of Winter Veil, 166 and 284.
- The scene's result has `worldMaterials` (12.12): how many building materials were built and deleted during the measurement window; the same line is printed to the console. The camera stands still, so there should be no deletions: deletions mean that the cache of materials or of their textures is smaller than the city needs.

Development options, always `valid=false`:
- `--allow-load` — do not abort the run on an external load >2 cores (it is recorded anyway).
- `--variant <dir>` — files `<dir>/<path from src>` replace the sources in the bundle, the working tree is not
  touched; for an A/B, alternate runs with the "before" variant and without it. The hashes of the replaced files
  go into `sourceHashes` as `variant:<path>`. A variant can also add a module that is not in
  `src/` (a relative import not found in the tree is taken from `<dir>`; its source hash is
  `variant-only`); this is how a rejected step with a new file is re-measured without returning it to the tree.
- `--links` (11.12, 12.29) — what is behind a long frame; only the renderer is on the page. The scene's result gets:
  - `slowFrames` — frames longer than 35 ms: the driver calls of the frame by name (count, time, the longest, bytes) and draws longer than 3 ms with the name of the object and material. A `getProgramParameter` that waits for a build inside a draw is a shader program being built within the frame;
  - `programEvents` — every creation and destruction of a shader program in the measurement window; `relink` — a program with this key had already been destroyed (the program list is tracked from page load);
  - `programWarmup` — warm-up counters, including `keeperEvictions`: how many times the program keeper was evicted because of the limit;
  - `worldMaterialResidency` and `builtModelResidency` (12.12) — how many building materials and textures, built models, creature appearances and rooms the caches hold at the end of the window. `overflow…` above zero means the cache is smaller than the place needs: every frame it looks for something to delete, and it deletes everything that has left the frame;
  - the earlier `programLinks` and `disposals`. `programLinks` compares the length of the program list between frames and misses a build if a program was destroyed in the same frame.
  - The wrappers cost two clock reads per call, so the frame time in such a run is not compared with an ordinary one.
- `--cpu-class slowest` — pin Chrome to the E-cores instead of the P-cores. On this i7-12700KF/Windows 10
  the city costs 22 ms of CPU against 13 ms on the P-cores (1.7×), which matches the live recording.
- `--cpu-class none` — leave Chrome's cores alone: this is how the page runs for a player in an ordinary browser.
- `--headed` — Chrome with a visible window instead of headless.
- `--vsync` — do not lift the frame rate limit and vsync (`--disable-frame-rate-limit`,
  `--disable-gpu-vsync`, for Electron `--uncapped`): the scene runs at the display's pace, as for a player. Only with
  `--headed` or `--browser electron`; headless has no display. Needed for 12.18: under vsync the video card waits for
  the display and drops its clock, and the same frame is longer in its timer. In the result's `browser.vsync`.
- `--browser electron` — the same scene in the Electron shell `electron/main.cjs` (first `npm install` in
  `electron/`); the shell itself applies `--cpu-class` to its processes and the raised priority,
  and the benchmark connects to it through the DevTools port and rechecks the mask. The comparison "as for a player" and
  "in the shell": `--browser chrome --headed --cpu-class none` against `--browser electron`.
- `--diagnostic` additionally writes `sceneStats` (a census of the scene graph and draw calls by
  branch, materials, two-sided passes) and `textureUploads` (explicit `initTexture`: type, size, ms).
  `mainMaterialSwitches`/`mainProgramSwitches` were added to `worldSubmission.calls`.
- `--target <es2022|modules|list>` — the JavaScript level of the test stand's bundle (`bench/build.mjs`, esbuild
  `target`). The default is `es2022`, the same as the production build with MEM-1 (`vite.config.mjs`
  `BUILD_TARGET`): `#private` and class fields stay native. `modules` is the former level of the production
  build (`es2020, edge88, firefox78, chrome87, safari14`, the Vite 6.4.3 default): esbuild lowers
  `#private` to WeakMap helpers (`__privateGet`/`__privateSet`/`__privateWrapper`) and fields to
  `__publicField`; a list like `es2020,chrome87` is validated. A run at a level other than `es2022` is invalid:
  it is a side of an A/B (`--target modules` against the default), not a baseline. The level is written to the result's `bundle.target`
  and to `sourceHashes["bundle-options"]`; `sourceHash` covers only the sources, so
  it is the same for both sides of such a pair. The production build is checked for the helpers by
  `node tools/check-dist-target.mjs [directory…]` (`dist/web` by default; code 1 — helpers found,
  2 — no such directory).
- `--bench-env <prod|dev>` — what the test stand's bundle replaces `import.meta.env` with (`bench/build.mjs`, esbuild
  `define`). The default is `prod`, as in `vite build`: `{"BASE_URL":"/","MODE":"production","DEV":false,
  "PROD":true,"SSR":false}`, so `rendererDebugShaderErrors()` gives `false` and three does not read
  the shader logs on every link, as in the game (P1-02a, NET-22). `dev` is the former bundle
  (`import.meta.env` is undefined, shader checks are on): only for comparison with results
  taken before P1-02a; such a run is invalid. The value is written to `bundle.env` and to
  `sourceHashes["bundle-options"]`; the `sourceHash` of the two sides of a pair is the same. The side's fingerprint in `--trace` is
  `programEvents[0].checkShaderErrors`. `bench/lookdev.mjs` takes the default `prod` (the frames do not change).
- `--bench-names <plain|keep>` — how the test stand's bundle names functions (`bench/build.mjs`, esbuild `keepNames`).
  The default is `plain` (since 09.10), as in the production build: without `keepNames`, that is, without the `__name(...)` wrapper
  (`Object.defineProperty`) on every closure created; with `minify: false` the names are kept anyway.
  `keep` is the former bundle: only for comparison with results taken before 09.10; such a run is invalid.
  The value is written to `bundle.names` and to `sourceHashes["bundle-options"]`.
- `--js-flags "<V8 flags>"` — Chrome/Electron with these V8 flags, for example
  `--js-flags "--allow-natives-syntax"` to check the element kind of arrays (`%HasDoubleElements`) from a
  variant of the stand. Do the kind check before any code that reads arrays of different kinds in one place:
  such a read by itself moves them to the general kind.

`--settings <file>` runs the test stand with a player's settings: the `settings` object from a freeze recording (or
a file with just those values) is applied to the renderer the same way the page does it
(`src/browser/render/RendererGraphicsSettings.ts`), on top of the scenario's graphics. The settings are part of the config, so
only runs with the same settings are comparable.

`--heap-profile` samples memory allocations (CDP HeapProfiler, a 16 KiB step) over the measured seconds
and writes `<scenario>.heapprofile` next to the result; the run is not comparable, like `--trace`.
`node bench/analyze-heap-profile.mjs <file.heapprofile> [--map bench/build/harness.js.map] [--top 30]`
sums the bytes by function through the map of the stand's bundle; every run overwrites the map, so for an
old profile keep a copy of it. This is the volume of allocations (including those that died young), not retained
memory; allocations in V8's built-in functions are attributed to the outer one.

`--heap-profile=promoted` (P1-03a) samples only what survived minor collections: a sampler without
`includeObjectsCollectedByMinorGC`, the file `<scenario>.promoted.heapprofile`. This is what was promoted to the old
generation plus what is alive at the stop (including what is still young, about the size of the young generation) —
the input to the question "what feeds the old generation and the full collections". `--heap-profile` and `--heap-profile=all`
are the former mode; any other value, or `--heap-profile promoted` with a space, is an error. The mode is written to
the result's `heapProfileMode`. In the analyzer: the caption "MB promoted" for such a file; `--per-frame`
divides by the frames and seconds of the neighboring result (`bench/results/<label>.json`); `--vs <all.heapprofile>`
adds a function's surviving share (promoted / all). A share above 100% is the sampling noise of two different runs.

`node bench/analyze-gc-log.mjs --log <file> | --trace <trace.json> [--json out.json] [--capture <recording>]`
(P1-03b) summarizes garbage collections by isolate: count, pause (sum, maximum), heap, reasons, promoted bytes
and their share of the new space, 10 s windows, and a verdict by the P1-03b rules. `--log` is the output of
`--js-flags=--trace-gc` (lines with a reason) or `--trace-gc-nvp` (`promoted`, without a reason); V8 prints
one of the forms, and with both flags only nvp. `--trace` is the test stand's `--trace` trace: the events
`V8.GCTraceGCNVP` (category `disabled-by-default-v8.gc`) carry the reason, `promoted` and the capacity of the
new space; the main isolate is the thread `CrRendererMain`, the others are workers. The trace is read
line by line (a `movement` trace is larger than 1 GB). A live session in the built Electron without stdout and without
`--no-sandbox` (checked 08.10, Electron 40): `WoWWebClient.exe --trace-startup=v8,disabled-by-default-v8.gc
--trace-startup-format=json --trace-startup-duration=120 --trace-startup-file=<file>.json` — the file is written when
the time expires, with the events of the sandboxed renderer. `--js-flags=--trace-gc` from a sandboxed renderer does not
reach stdout, and stdout redirected to a file is buffered in blocks (lost on `taskkill /F`).
`--capture <freeze recording>` places the first full collection at the recording's first heap drop of ≥ 20 MB and
lists the intervals of ≥ 50 ms that have pauses of ≥ 20 ms inside.

Preparing the resource cache no longer depends on the CPU policy: changing `--cpu-class` does not start it.

The test stand's page, like the dev server (`vite.config.mjs`), is served with `Cross-Origin-Opener-Policy:
same-origin` and `Cross-Origin-Embedder-Policy: credentialless`: without cross-origin isolation there is no
`SharedArrayBuffer`, and the crowd's poses do not go to a Web Worker (`src/browser/models/PoseEngine.ts`, step 17).
`--no-isolation` removes the headers (always `valid=false`); this is how the page is measured without the pose worker.
The pose worker is built as a separate entry point, `PoseEngine.worker.ts`, like the animation one. The result has
`scenarios[].hardware.crossOriginIsolated` and `scenarios[].poseWorker` — the jobs during the measurement and who
computed them (`worker`, `stolen` — the page before the worker, `overridden` — the page took it from a late
worker, `waitMs`/`mainMs`). In the game `?poseworker=0` turns the worker off, `?poseworkers=N` sets 1–4 threads.

`node bench/framexml-probe.mjs [--seconds 10] [--profile] [--hover ActionButton1] [--open CharacterMicroButton] [--label name]`
— the frame cost of the original interface: it opens the dev page `framexml.html?toc=vertical`
(this needs Vite on 5173 and a local gateway; there is no game connection) in headless Chrome without
an FPS limit, and collects rAF intervals, Long Animation Frames and the `sync`/`tick` time of the renderer
and the bridge; `--profile` saves a `.cpuprofile`. The results are in `bench/results/framexml/`.

`--additive-probe` is a separate diagnostic of the double pass of additive materials.
36 instances of six real WVM effects, a fixed seed 12340, 1280×720/DPR=1;
skeletons, particles, ribbons, textures, fog, fade and occluding geometry are on.
The same buffers and poses are compared before and after switching only forceSinglePass.
36 camera angles are compared pixel by pixel; hiding the additive materials serves as a negative
control, so that a match of invisible effects does not count as a visual check.
Draw calls and accesses to customProgramCacheKey inside getParameters are counted;
the two modes alternate in an ABBA scheme for a diagnostic CPU submit. The result and PNGs
are saved in `bench/results/<timestamp>`. This profile is always comparable=false:
it does not measure the FPS of a whole world and does not replace the mandatory movement/crowd scenarios.

Average FPS = 1000 / average RAF interval; 1% low = 1000 / the average of the worst 1% of intervals;
p99 is nearest rank; >30ms is strictly more than 30. The first interval starts after the warm-up.
The JS heap peak is taken on every frame through `performance.memory` with precise-memory-info.
Lost or unavailable GPU samples are not counted as zero.

Screenshots are taken after the measurements, at fixed points and the same animation phase.
For the additional world-crowd scenarios the shots are built in a newly prepared scene: the history of
loading at the edges of visibility during a flythrough depends on the number of frames.
The screenshot policy is written to JSON; a comparison of different policies is rejected.
A comparison with `--baseline` checks the sizes, the number of changed pixels and the channel deltas;
for the world, take into account the nondeterministic order of the asynchronous admission of new objects.
Numeric deltas need a visual review, not an automatic declaration of parity.

Results: `bench/results/<timestamp>.json`, images and the trace in the neighboring directory.
They and the client's resources are excluded from Git. The summary of the accepted baseline is `bench/baseline-pcores.json`.

**One baseline (04.10).** One summary is kept in Git, `bench/baseline-pcores.json`: it was taken under the same
conditions the runner sets now (Chrome pinned to the fastest CPU class). It is the full JSON of a
run without the heavy `assetManifest` and `sourceHashes`, with a `rawResult` field, the path to the full file in
`bench/results/`. `bench/baseline.json` (20.09, without CPU pinning) is history; do not use it
for comparisons. To update the baseline: on a quiet machine `npm run bench -- --label baseline-<date>`; accept the run
only if it has `valid: true` and `comparable: true`; compare candidates with the full file
(`--baseline bench/results/<timestamp>.json`), and write its summary to `bench/baseline-pcores.json`
the same way: without `assetManifest`, `sourceHashes`, the per-frame `frames`/`gpuSamplesMs` and the `busiest` process lists. The summary was taken on 11.12 (12.17, Chrome 158): `movement` 3.08 ms CPU, `crowd-10` 0.41, `crowd-50` 2.95, `crowd-200` 16.69 (06.11, Chrome 156: 3.17 / 0.54 / 3.62 / 19.27; 20.09: 7.09 / 0.72 / 7.46 / 30.36). Judge a scene with a frame of 14–17.5 ms CPU by CPU, not by the tails of the intervals: the headless browser delivers its frames in pairs of "34 ms and 1 ms" for the same work per frame, so its p99, "frames longer than 30 ms" and 1% low are distorted for the worse (`crowd-200`: 216 frames longer than 30 ms at 16.69 ms CPU; PERF_STATUS, step 38).
`--smoke` only shortens the technical check to 3 seconds and never gives a valid baseline;
`--scenario movement,crowd-200` selects a subset; `--prepare` only fills the cache.
Asset errors, a missing route height, a software GPU and new assets in the measured
section make the result invalid. Trace/CPU profile are turned on only in a separate
run: the profiler's overhead is not mixed with a performance comparison.

With `--trace` a scenario additionally writes: `programEvents` (new programs by calls to
`compile`/`render`; the first record has the renderer's `parallelShaderCompile` and `checkShaderErrors`),
`programFirstUse` (the first draw of every new program: how long it took — a program not yet
linked waits for the driver — and the object's chain), `compileCalls` (every warm-up call to
`renderer.compile`: time, number of materials, ms), `benchStartMs` (`performance.now()` at the start of
the measurement: `atMs - benchStartMs` matches `frames[].rafAtMs`) and `debug` — records that a variant
can put into `window.__benchDebug`. The test stand is built without the Vite environment, so
`renderer.debug.checkShaderErrors` is on in it (as in dev): the first draw of a program makes
synchronous log requests that the production build does not have.

## Lookdev: stills of the real world without a server

`bench/lookdev.mjs` draws the same world as the test stand (the real `WorldRenderer3D` on top of an
immutable resource cache) but measures nothing: a chosen time of day, camera, weather and
player settings, and PNGs as output, to compare lighting, shadows, shafts or rain before and after
an edit. Missing resources are taken from the gateway (`BENCH_GATEWAY_URL`) and stay in the cache.

```powershell
node bench/lookdev.mjs --scenario city --settings enhanced --out bench/results/lookdev-city `
  --frame noon=1440,0.6,-0.35,18 --frame golden=2080,1.571,-0.2,20 --frame rain=1500,0.6,-0.3,18,rain:0.9
node bench/lookdev.mjs --scenario movement --settings enhanced --frames 90 `
  --frame sunset=2100,4.712,0.08,3,@-10600/1600
```

- `--frame name=halfMinute,yaw,pitch,orbit[,weather:strength][,@x/y]` can be repeated; the weather is
  `rain`, `snow`, `thunder`, `fog`, `sand`; `@x/y` puts the character at these world coordinates
  (`movement` only, the world streams in around them). `halfMinute` is half-minutes of the game day:
  1440 is noon, 2100 sunset, 840 morning.
- Yaw is given relative to the character, who stands facing west: 4.712 looks west
  (toward the setting sun), 1.571 east. A pitch above ~0.15 with an orbit of more than 3–4 yards lowers
  the camera below the ground: the test stand has no camera collision with the terrain; for a view of the sky use orbit 3.
- `--settings enhanced` is the "Enhanced graphics" («Улучшенная графика») preset on top of the defaults; a path is
  a settings file as for `bench/run.mjs --settings`; `--set key=value` changes one setting.
  `--population` limits the city's crowd (12 by default), `--frames` is how many frames
  pass before the shot (90 by default; rain and haze need ~240).
- `lookdev.json` is written next to the PNGs with the configuration and the statistics of the shadow pass
  (`shadowStats`: draw calls and CPU ms of each cascade). Frames with rain and thunderstorms
  reset the weather sharply before the next frame, so that its fading does not get into a clear sky.
