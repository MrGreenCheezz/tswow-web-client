# Line P — Performance: overview, schedule and decisions (waves P1 and P2)

> Part of the [implementation plan](https://github.com/MrGreenCheezz/tswow-web-client/blob/a6ea642fe3d524aa127bfb4d2795ab2ddad7a70f/docs/archive/IMPLEMENTATION_PLAN.ru.md), line **P** = stage 12 of the [work plan](../WORK_PLAN.md). This file holds what the design work showed, the frame target, the measurement protocol, lanes and schedule, gates, the expected effect, the owner's decisions, risks and an index of slices. The slice specs: [wave P1](line-P-P1.md) and [wave P2](line-P-P2.md). Ideas and first estimates are in the [optimization catalog](../OPTIMIZATION_CATALOG.md) (corrections to it in §11), milestones in [stage-12](stage-12.md).
>
> Compiled on 29.09.2026 from the code and recordings of that day by nine parallel authors (their areas are in the header of [wave P1](line-P-P1.md)) and assembled by the orchestrator. **Nothing is implemented**; no tests, test stand or builds were run during the design. The only exception is the compiler check for the ARC-4 prototype (§7, "Done with the owner's permission"). Labels: **RECORDING / MEASURED** — a number from an artifact; **COMPUTED** — calculated from a recording or the code; **ESTIMATE** — a calculation before measuring; **INFERENCE** — from the code, not checked by running.

## 1. What this document is and how to read it

**Mapping to the milestones of stage 12.**

| Milestone | Slices | File |
| --- | --- | --- |
| 12.01 live recording, frame target | P1-00, P1-22, P2-13, §3 | P1, P2 |
| 12.02 confirmation of steps 20–21 | P1-00d (table), recording No. 1 | P1 |
| 12.03 package of quick fixes | P1-01 … P1-21 | P1 |
| 12.04 shadow pass | P2-01, P2-02 | P2 |
| 12.05 environment | P2-04 … P2-08 | P2 |
| 12.06 frame scheduler | P2-09 | P2 |
| 12.07 unit body calls | P2-03 | P2 |
| 12.14 prototypes of the rewrites | P2-10 (ARC-1 S1), P2-11 (ARC-2), P2-12 (ARC-4) | P2 |
| 12.16 GC | P1-03 | P1 |
| 12.18 the gap "test stand ↔ live" | **P1-00e** (new, §5.2) | overview |

Not part of these waves: 12.08–12.11, 12.12 (except NET-1/NET-6…9 in P1), 12.13, 12.15, 12.17, 12.19 and everything the catalog assigns to P3 (the thin WebGL2 path S2, rendering in a worker, flat arrays, FrameXML in WebGL, compressed textures, WebGPU).

**Boundaries.** Work only in WebClient; auth/world/MySQL and the gateway are not started or restarted (the owner does that); no commits without a request (the edits lie in a shared uncommitted tree, so a "rollback" = restoring one's own file from the snapshot `.runtime/perf-step22/before/` or `variant-<slice>/`); sound and chat are out of the plan (decision of 29.09); building and launching Electron only at the owner's request (the app connects to their servers). Lighting quality 2 is not lowered; the control profile stays byte-for-byte the same; lowering the animation rate is a quality trade-off, only by the owner's decision.

**The slice process** (complements [IMPLEMENTATION_PLAN §2](https://github.com/MrGreenCheezz/tswow-web-client/blob/a6ea642fe3d524aa127bfb4d2795ab2ddad7a70f/docs/archive/IMPLEMENTATION_PLAN.ru.md)).
1. Reread "Verified" by symbols (line numbers drift); if the code has diverged, fix the spec first. Take the snapshot `snap <slice> <files>` **immediately before the edit** (other lines edit the hot files too).
2. Write the "Expectation (before measuring)" (template 2, §10) into `expect/<slice>.md`.
3. Write a test and make sure it **fails** on the current code; implement (a new module instead of growing a hot file).
4. Only named tests, one at a time (`--test-concurrency=1`, `NODE_OPTIONS=--max-old-space-size=4096`), `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit`; a mutation check on one's own files.
5. Measure by the slice's class (P / F / D, §4): a strict test stand A/B, a Node probe or a live recording; pixels.
6. Verdict: accepted / neutral (class F only) / rejected — in that case the implementer reverts **their own** edit and records the hypothesis in the "Rejected" section of `PERF_STATUS.md` (step 22 — wave P1, step 23 — wave P2).
7. A stage 12 item is closed with `[x]` only after live confirmation (recording No. 2 or No. 3): a gain on the test stand without a live recording does not close the item.

## 2. What the design work showed (the main points)

Nine authors rechecked every hypothesis of the catalog on the tree of 29.09. The result is a plan more honest and more modest than the catalog. The full lists of corrections are at the start of each part of the specs; the summary is §11.

**2.1. Goal and reality (by the owner's raw recording of 27.09, MEASURED).**
- Only **9%** of frames fit in 2 refresh periods at 144 Hz (13.9 ms); interval p50/p95/p99 is 20.9 / 41.7 / 55.6 ms; 0% in the crowd of the first 20 s, 15% in the open world of the last 30 s.
- In **14.4%** of frames (325) the callback's CPU does not exceed two periods, while the interval the callback runs in is 3 periods or more: part of the frame lies outside the callback (the FrameXML step, DOM, packets, GC, waiting for the GPU; the callback is matched with the interval it runs in (the next row of the recording); corrected by the review of 29.09 — the earlier numbers took the interval that ended before the callback). The callback itself starts 5.1 ms after the rAF timestamp at the median (p95 9.2 ms), the largest measured price outside the callback. For ≥ 95% of frames to become two-period frames, the callback's CPU p95 must be about 8 ms or below; now it is 22 ms in the open world and 43 ms in a crowd. **The 12.01 goal is out of reach by the end of P2**; what is reachable is "0 frames > 100 ms" and a shift of the open world toward 2–3 periods (milestones in §3).
- **The gap "test stand ↔ live" is not explained:** the `city` stand has 8.4 ms of CPU, while live in a crowd the callback takes 30 ms of CPU (the E-cores account for ×1.7, the rest is unknown). Crowd frames cannot be promised from the test stand; the breakdown is slice P1-00e and a DevTools trace in recording No. 1.

**2.2. The quick fixes give less than in the catalog.**
- UNT-5 (shadow culling of units): in a dense crowd the gain is about zero — all casters lie inside cascade 1; the catalog's "−30…45%" is an upper bound; the main gain for units in the shadows is sub-slice P2-01b.
- RND-5(b) (uniform array setters) does not reproduce: `flatten` is 0.0 ms in 9 of 9 profiles — the slice is reduced to a census; RND-5(c) (two-pass siblings) occurs only in motion — NO-GO by default; RND-5(a) −0.03…−0.15 ms.
- UNT-3 (a head start for the pose worker): ≈0 on the stand, acceptance is only live. UI-6: the seam already has the cooldown start and end edges — the "/250 buckets" block only adds 4 Hz.
- In total wave P1: **≈ −0.8…−4 ms** by the authors' lower and upper bounds, of which ≈ −0.5…−2.5 ms is in the game callback and the rest is the FrameXML step and DOM; it is more noticeable in the tails: the maximum layout pass inside the step (5.7 → ≤ 2 ms), hitches from garbage and from cache touches, blocking of the packet queue on login.

**2.3. Premises that turned out to be wrong.**
- **UNT-1:** the body's passes differ not only in the texture: the two-sided pass of hair/cloak causes the alternation, and `sameBatchMaterial` excludes two-sided ones. Merging "by texture only" gives 3 → 3 calls for a human; the claimed 192 → 64 is reachable only if the slot also carries the face side (level `merged`, sub-slice P2-03a-4). Expectation for crowd-64: −0.15…−0.85 ms on the stand, not −0.6…−1.
- **ENV-1(a)** ("only in its own tile") is safe only for WMO doodads (99.6% of the extra copies) and only by the generator's guarantee: the local corpus has one violation per ~100 thousand copies. It is not introduced on the client; it was moved to the deferred P2-04x (a gateway restart window).
- **RND-1:** the goal "shadow re-parameterizations → 0" is out of reach within P2-01 (three's shared `_depthMaterial` remains); the ceiling of sub-slice (a) is about 1.1 ms of `renderObject` self time.
- **ARC-5:** the sum of the budget constants inside the callback is ≈ 19 ms (catalog: 15–17), the table was missing six limiters; "declensions 3 ms" is a one-off dictionary build.
- **NET-1:** the raid grid and the boss/arena frames cannot be turned off by the replacement class; the stock tot/focus/pet/party frames borrow portraits from the native ones — `showUnitFrames()` cannot be skipped entirely.
- **MEM-1 is broader than the catalog:** the Vite build lowers not only `#private` (883 `new WeakMap` in the main chunk) but also public class fields; `build.cssTarget` defaults to `build.target`.
- **Tools:** today `--heap-profile=promoted` is silently ignored (the flag is boolean); step 21's `series.mjs` writes its log to a hard-coded folder; there is no "periods per frame" histogram anywhere (P1-00c adds one).

**2.4. What the author's measurements confirmed.** MEM-1: 1.5% of the non-empty samples of the live recording are inside esbuild's helpers; the test stand is built with `es2022`, the game is not. The ARC-4 prototype: pure Lua 5.1.5 in WASM is 3.8–20× faster than fengari, memory 15 MB (§7); the JS↔Lua bridge was not measured — that is the job of P2-12.

## 3. A single frame target and milestones

A proposal by the author of the measurements; it needs the owner's approval (decision D1, §7). Below is their text; the metric for the share of two-period frames is called **K2**.

**The proposal (one line).** In every P0 scene (Electron, 144 Hz, 1920×1080, DPR 1, stock HUD, the owner's settings) at least 95% of frames fit in 2 refresh periods (13.9 ms), the interval p99 is ≤ 20.8 ms (3 periods) and there is not a single frame longer than 100 ms in 60 s; the worst of three passes counts.

**How to read it.** The period P = 1000/144 = 6.944 ms; `k = round(interval / P)`; **K2** is the share of frames with k ≤ 2, "p95 ≤ 13.9 ms" ⇔ K2 ≥ 95%. Rounding to a period is mandatory: a 2-period frame is 13.9 ± 0.5 ms. The data is `frames[].intervalMs` of a v2 recording (`summary.intervals` has the same p50/p95/p99 in ms, nearest-rank, as in `FrameClock.snapshot`). In the 27.09 recording 99.1% of intervals lie within 0.7 ms of a multiple of the period, so the rounding is reliable; if the share is < 90%, the display's rate is not 144 Hz and the tool prints a warning. The 12.01 numbers (p95 ≤ 13.9, p99 ≤ 20.8, 0 frames > 100 ms) are kept; K2 as the main indicator and the "worst of three" rule are added. The "entering the world" scene counts from the first frame after the loading screen, without exceptions (an exception for the first seconds of streaming in is the owner's decision).

**Five earlier targets.**

| Earlier target | Where | Fate |
| --- | --- | --- |
| p95 ≤ 16.7 ms, p99 ≤ 33.3 ms, 0 frames > 100 ms | `CLIENT_PARITY_PLAN.md` §6 | replaced: at 144 Hz intervals are multiples of 6.94 ms, the "2 periods" boundary is stricter than 16.7 and includes it |
| 120 FPS, p95 ≤ 8.33 ms | §6, `PERFORMANCE_120FPS.ru.md` | not a gate; the next step, "1 period", after P3 |
| p95/p99 at 1920×1080 "to be agreed" | §6, 12.01 | the scenes and conditions stay, the numbers are the single target |
| "0 frames > 30 ms in motion, ≥ 60 FPS with 200 characters" | `PERF_STATUS.md` "What remains" | 200 characters is a stress scene of the test stand, not a gate |
| 13.9 ms at 144 Hz | step 21, 12.01 | becomes the single target |

**Is it realistic (recording of 27.09, MEASURED).** The whole clip: K2 9.0%, p50/p95/p99 = 20.9 / 41.7 / 55.6 ms (3 / 6 / 8 periods), 40 frames > 50 ms, 4 frames > 100 ms (111, 111, 111, 125 ms). Histogram (period → frames): 2 → 204, 3 → 1056, 4 → 391, 5 → 354, 6 → 150, 7 → 63, 8 → 21, 9+ → 19. By time: 5% of wall time passes in frames of ≤ 2 periods, 37% in 3-period ones, 18% in 4-period ones, 41% in frames of 5 periods or more. The first 20 s (a crowd, 64 units): p50/p95/p99 = 5 / 8 / 10 periods, K2 0%, callback CPU p50/p95 = 30.0 / 43.2 ms; the last 30 s (open world, 13 units): 3 / 4 / 5, K2 15%, CPU 14.7 / 21.9 ms. The relation between callback CPU and interval:

| Callback CPU, ms | frames | share ≤ 2 periods | median of periods |
| --- | ---: | ---: | ---: |
| 8–10 | 8 | 88% | 2 |
| 10–12 | 108 | 45% | 3 |
| 12–14 | 409 | 30% | 3 |
| 14–17 | 679 | 4% | 3 |
| 17–21 | 302 | 0% | 4 |
| 21–28 | 325 | 0% | 5 |
| ≥ 28 | 427 | 0% | 6 |

The pair "callback → interval": the callback is matched with the interval it runs in (the next row of the recording); corrected by the review of 29.09 — the earlier numbers took the interval that ended before the callback (they were 63/39/19/9/5/1/0%).

Not one frame of the recording had callback CPU ≤ 6.94 ms, while 14.4% of frames (325) had CPU ≤ 2 periods and an interval ≥ 3 periods: part of the frame lies outside the callback (the FrameXML step, DOM, packets, GC, waiting for the GPU), and the delay of the callback's start from the rAF alone is 5.1 ms at the median. Frames with CPU of 8–10 ms fit in 2 periods in 88% of cases (there are only 8 of them), 10–12 ms in 45%, 12–14 ms in 30%, from 14 ms in less than 4%. So **K2 ≥ 95% requires a callback CPU p95 of about 8 ms or below** (with the median start delay of 5.1 ms the callback is left with ≈ 8.8 ms of 13.9) (now 21.9 in the open world and 43 in a crowd; ESTIMATE — the recording has no frames below 8 ms). Hence 12.01 as it stands is hardly reachable by the end of P2. What is reachable: "0 frames > 100 ms" (the causes are a full garbage collection, linking, tile arrival) and a shift of the open world's median toward 2–3 periods. Milestones on one metric (ESTIMATE; based on the table above and the catalog's total gain in §3.6, "quick fixes + shadows + environment: thread 12.5–16.5 ms"):

| Milestone | K2 | p95 (periods / ms) | p99 | frames > 100 ms |
| --- | --- | --- | --- | --- |
| Now, the whole clip | 9% | 6 / 41.7 | 8 / 55.6 | 4 |
| — open world (last 30 s) | 15% | 4 / 27.8 | 5 / 34.7 | 2 |
| — crowd (first 20 s) | 0% | 8 / 55.6 | 10 / 69.4 | 2 |
| End of P1 (G-P1) | not below recording No. 1; no more frames > 100 ms | | | |
| End of P2 (G-P2, ESTIMATE) | open world ≥ 40%, city ≥ 10% | ≤ 4 / 27.8 | ≤ 6 / 41.7 | 0 |
| Target (after P3) | ≥ 95% | ≤ 2 / 13.9 | ≤ 3 / 20.8 | 0 |

Until the gap "8.4 ms on the test stand against 30 ms of live callback CPU in a crowd" is explained (12.18), crowd frames cannot be promised from the test stand.

**Recording the target.** After the owner's approval: `CLIENT_PARITY_PLAN.md` §6 (replace the paragraph "Proposed first threshold"), one reference line each, "the earlier targets are obsolete", in `PERFORMANCE_120FPS.ru.md` (the header), `PERF_STATUS.md` ("What remains / readiness criteria"), `WORK_PLAN.md` 12.01 and `implementation/stage-12.md` 12.01. Until the owner answers, the gates go by the metric "no worse than recording No. 1 plus the fields claimed by the slices".

## 4. Measurement protocol

Common to all slices of waves P1 and P2. A slice names its class and metrics in its "Expectation"; deviations from the protocol are recorded in PERF_STATUS.

**What proves what.**
- **Node / offline** (tests, probes, call counters, allocation bytes): correctness, the number of calls, garbage. It does not prove FPS.
- **Test stand** (`bench/run.mjs`, strict): CPU time of the render thread's frame on the P-cores, headless Chrome 153, without vsync, FrameXML and packets. After P1-01 and P1-02a it runs code of the same shape as the game, but the environment is different: the stand's FPS is not comparable with live; milliseconds of CPU and relative changes are.
- **A live v2 recording** (the owner's Electron, 144 Hz): the only one that sees vsync, FrameXML, DOM, packets and GC. It decides gates G-P1 and G-P2 and the items whose effect the test stand does not see (frame interval, FrameXML, packets, GC).

**Slice classes** (declared in the "Expectation").
- **P (performance).** A/B acceptance: an average over the pairs of ≥ 5% in `cpu` (or FPS), or the same sign in all pairs plus a named secondary gain (`maxCpu`/`p999Cpu` better by ≥ 5%; garbage lower by ≥ 10% in MB per frame; fewer calls or programs by the claimed number). Otherwise the implementer rolls back their edit and enters the hypothesis in "Rejected".
- **F (fidelity).** Removes a known discrepancy between the stand and the game or a distortion by the recording tool. Acceptance: tests with mutations; an A/B that is "no worse" (`cpu` is not worse by > 3% in two pairs in a row); the A/B numbers are recorded for reference. It is not rolled back by the "< 5%" rule: without such an edit later comparisons are not reliable.
- **D (diagnostics).** The result is a decision or a tool; no FPS effect is claimed.

**A strict test stand A/B.**
- **Sides.** `base` is `--variant .runtime/perf-step22/variant-<slice>` (the `src/` files before the edit, path `<dir>/<path from src>`). For edits outside the bundle (`--target`, `--bench-env`, V8 flags) both sides are the working tree and the difference is in the side's `extra`. `cur` is the tree with the edit.
- **Pairs.** The order of sides changes every round (`base,cur` / `cur,base` / `base,cur`); ≥ 3 pairs for an effect < 5%; two pairs are allowed if |Δ| ≥ 8% in both and the sign is the same. Tool: `.runtime/perf-step22/series.mjs <plan.json>` (a copy of step-21's, edits in P1-00a); summary: `node .runtime/perf-step19/summarize.mjs <series.json> --pixels --json <out>`.
- **Scenarios.** `city`, `movement`, `world-crowd-64`; `city-arrival` for loading and linking, `world-crowd-200` for units. Always with `--settings .runtime/perf-step20/owner-settings.json`.
- **Conditions.** Without `--allow-load`, `--trace`, `--diagnostic`, `--heap-profile`, `--links`, `--js-flags`, `--headed`, `--cpu-class none`, `--no-isolation`: such runs are separate (`valid=false`) and do not enter the acceptance tables (a run with `--variant` is also `valid=false` by the runner's definition, but it is a regular A/B side and `series.mjs` accepts it). External load ≤ 2.0 cores (the runner waits for two measurements in a row). One test stand or lookdev run at a time; tests and `tsc` do not run in parallel. Do not start the gateway and servers: the stand reads `bench/cache`, and a cache miss makes the run invalid.
- **Pair fingerprint.** `assetHash`, `configHash`, `browser.version`, `scenarios[].hardware.gpu`, `host.cpuPolicy.mask`, `bundle` (P1-01) are the same; `sourceHash` differs only by the variant's files (`variant.files`). Otherwise the pair does not count and is rerun.
- **Metrics** (fields of a `series.mjs` record): `cpu` (average frame CPU, the main one), `fps` (1000/interval, the second one), `cpuP50`, `maxCpu`, `p999Cpu`, `cpuOver20`, `over30`, `calls`, `programsLast`, `gpu`, `low1`.
- **Noise.** The `cur↔cur` spread is taken in P1-00b; an effect < 2% is not claimed. **Pixels:** "the picture does not change" = `changed` ≤ the `cur↔cur` noise over all frames and the maximum delta not above the noise; otherwise look at the frame.
- **Garbage.** `bench/run.mjs --heap-profile` (P1-03a: `=all|promoted`), one scenario and the same settings for both sides; MB per frame = the sum of `selfSize` / `summary.frameCount`.

**Live recordings.**
- **Build.** A frozen tree → `PATH=.runtime/node:$PATH npm run build && node electron/build.mjs` (≈30 s; port 5173 is free, `WoWWebClient.exe` is not running; `tsc` overwrites `dist/code`, so the owner's running gateway becomes "stale", which is their business). Copy `dist/sourcemaps` and `dist/web/assets` into `.runtime/perf-step22/live-N/build/` right away: the maps and LoAF positions are correct only for this build. Build and launch only at the owner's request.
- **Conditions and scenes.** Window 1920×1080, DPR 1, stock HUD, settings as in `owner-settings.json`; the P0 scenes (12.01): entering the world, Goldshire (movement), Stormwind (a crowd), a WMO interior, the first fight; 3 × 60 s each. The file `webclient-performance-<UTC>.json` in Downloads is copied (not moved) into `live-N/`.
- **Counting.** `node bench/live-periods.mjs` over `frames[].intervalMs`, period 6.944 ms. The target is judged by the worst of three passes, recordings are compared by the median of three. A difference counts only if it is larger than the spread of the three passes of one recording.
- **Limits of the fields.** `cpuSections` stores the 240 slowest callbacks (averages over them are overstated); `worldSubmission` is one sample every 500 ms with instrumentation; `gpu` is a moving median and includes waits for the CPU; the JS profiler samples once every 16 ms; the world's time of day does not get into the recording (the owner names it in a note).

**Discipline.**
- **Before the edit:** a "before" snapshot of the slice's files (P1-00a) and the "Expectation (before measuring)" (template 2) in `.runtime/perf-step22/expect/<slice>.md` and in the plan's `expected` field; numbers labeled MEASURED/ESTIMATE/INFERENCE.
- **Checks:** `NODE_OPTIONS=--max-old-space-size=4096 node --import ./tools/register-test-sources.mjs --test --test-concurrency=1 --test-timeout=240000 tests/<file>.test.mjs` — named files only; `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit` (not `npx`); a mutation is a copy, an edit, the test fails, a restore with a hash check, only on one's own files; the full run belongs to the orchestrator, once at a gate, under the memory guard.
- **Forbidden:** commits without a request; starting or restarting auth/world/MySQL/gateway; building and launching Electron without a request; Parsec; edits outside WebClient.
- **Storage:** `.runtime/perf-step22/` (wave P1) and `.runtime/perf-step23/p2/` (wave P2). Layout: `before/`, `variant-<slice>/`, `expect/`, `plan-*.json`, `series-*.json|log`, `summary-*.json`, `baseline/`, `live-1|2/` (`*.json`, `reports/`, `build/`), `gc/`.

## 5. Lanes, file order and schedule

### 5.1 Assumptions

- Estimates are in person-days (an ESTIMATE by the orchestrator from the authors' slice sizes). **No more than 4 implementers** work on line P at the same time (the rule of the [implementation plan](https://github.com/MrGreenCheezz/tswow-web-client/blob/a6ea642fe3d524aa127bfb4d2795ab2ddad7a70f/docs/archive/IMPLEMENTATION_PLAN.ru.md) is no more than 3–4 across all lines; the owner decides the actual number). A slice on a hot file waits for the file's current holder; only the hook-up point goes into a hot file.
- Gates and live recordings need the owner's time (≈ 1–1.5 h per recording, three recordings: No. 1 before the edits, No. 2 after P1, No. 3 after P2) and their request to build Electron.
- One test stand run at a time; A/B series wait for a "quiet" machine (external load ≤ 2.0 cores). While the owner is playing or another session is measuring, the series run at night or yield.

### 5.2 Lanes of wave P1

| Lane | Slices (order) | Main files | ≈ d |
| --- | --- | --- | --- |
| **A. Fidelity and tools** (S1) | P1-00a → P1-00b ∥ (Electron build, copy of the maps) → P1-00c → P1-00d; P1-00e; P1-01; P1-02a → b → c; P1-03a → b → (c after the decision); P1-04; P1-22 | `vite.config.mjs`, `bench/*`, `tools/check-dist-target.mjs`, `WorldSubmissionCapture.ts`, `PerformanceCapture.ts`, `ShaderProgramTrace.ts`, `electron/main.cjs` (experiment only) | 12 |
| **B. Renderer, the hot `WorldRenderer3D.ts`** (S2, S3) | (small telemetry edits P1-04/P1-02b) → P1-09 → P1-06a → P1-05 → P1-07a (one line) → P1-10c → P1-12b → P1-13b | `WorldRenderer3D.ts`, `AnimatedModel.ts`, `PoseEngine.ts` | 7.5 |
| **C. Caches, terrain, shaders without hot files** (S2, S3) | P1-10a → P1-13a → P1-10b → P1-11 → P1-12a → P1-07a (the `TextureLoad.ts`/`CharacterAtlas.ts` part) → P1-08 → P1-07b → P1-06b (by the recording) | `Terrain.ts`, `TerrainStreaming.ts`, `BuiltModelCache.ts`, `WorldMaterialCache.ts`, `TextureLoad.ts`, `VegetationWind.ts`, new `RecencyStamps.ts`, `WmoGroupRange.ts` | 11 |
| **D. FrameXML and UI** (S4) | the stand `bench/framexml-lua-bench.mjs` → P1-14c → 14a → 14e → 14f → 14b → (A2-0) → 14d → 14g (gated) → P1-19; P1-18 → P1-15a → (15b/c gated); P1-16 + P1-17 in one pass over `LiveWorldSeam.ts` | `GlueLua.ts`, `GlueWidgets.ts`, `FrameXmlBoot.ts`, `FrameXmlRuntime.ts`, `FrameXmlDomRenderer.ts`, `LiveWorldSeam.ts`, `FrameXmlCurrency*.ts`, new `glue/Lua*.ts` | 10 (+4 gated) |
| **E. Network and native HUD** (S5) | P1-20a → b → c → (d gated); P1-21a → c → b1 → (b2 gated, deferred to P2-09 by default) | `Loop.ts`, `EnterWorld.ts`, `WorldView.ts`, `UnitFrames.ts`, `SessionProtocol.ts`, `WorldConnection.ts`, `PacketReader.ts`, `WorldClient.ts` (pinpoint edits) | 5 (+3 gated) |

In total ≈ 45 person-days of the core and ≈ 8 gated. Implementers: E1 = A, E2 = B then E, E3 = C, E4 = D → the critical path is ≈ **12–13 working days**, ≈ 15 with the gated slices.

**P1-00e — breaking down the gap "test stand ↔ live" (12.18) · S · class D** (a slice added by the orchestrator, not laid out by the authors).
- **Goal.** Explain why the callback's CPU in a crowd is ≈ 30 ms live against 8.4 ms on the stand, and what fills the 14.4% of frames with CPU ≤ 2 periods and an interval ≥ 3 periods (including the delay of the callback's start from the rAF: 5.1 ms at the median).
- **Input.** Live recording No. 1 (`frameExtra` from P1-04, if it already exists) and the DevTools trace of Stormwind `3-stormwind-devtools.json` (P1-00c, step 7).
- **How.** Break the trace down (Chrome trace format; start with `bench/analyze.mjs`, and if it is incompatible, a short script over the events `RunTask`, `UpdateLayoutTree`, `Layout`, `Paint`, `Commit`, `MajorGC`/`MinorGC`, `GPUTask`) into a table "ms per frame": game callback, FrameXML step, style + layout, paint + compositing, GC, waiting for the GPU, idle. Compare with the stand's phases and with the E-core factor of 1.7, the 1045×900 window against 1920×919, and the recording's instrumentation.
- **Result.** A section "The gap test stand ↔ live" in `PERF_STATUS.md`. It counts as explained if the named parts cover ≥ 80% of the difference. Until it is explained there are no promises about crowds, and rule R1 (§5.5) picks the scheduler and pacing ahead of CPU slices.

### 5.3 Order over the hot files (wave P1)

One implementer per file at any moment; tests read the sources as text (11 tests extract methods of `WorldRenderer3D.ts`, 13 read `Loop.ts`) — run the named ones after every edit.

| File | Slice order | Notes |
| --- | --- | --- |
| `WorldRenderer3D.ts` | (P1-02b, P1-04: telemetry lines) → P1-09 → P1-06a → P1-05 → P1-07a (1 line) → **one pass** P1-10c + P1-12b + P1-13b | P1-09 is a wide mechanical diff (67 `delete`), done first; A7a/A7b/A9/A10 edit the same file — reread the [night hand-off](https://github.com/MrGreenCheezz/tswow-web-client/blob/a6ea642fe3d524aa127bfb4d2795ab2ddad7a70f/docs/archive/parity/handoff-2026-09-28-night.ru.md) §3 before starting |
| `Terrain.ts` | P1-10a ∥ P1-13a (one implementer) | P1-13a leaves the merge body of `objectsAround` for P2-04 |
| `TextureLoad.ts` | P1-10b → P1-11 → P1-07a | one lane, C |
| `Loop.ts` | P1-13a (`updateTerrainActiveTiles`), P1-20a (the `state` sections) | different functions; 13 text tests |
| `EnterWorld.ts`, `WorldView.ts` | P1-20b, P1-20c (one insertion each) | hot, pinpoint edits |
| `WorldClient.ts` | P1-21a (three places) → (P1-21b2 atomically, if GO) | queue A4-1 → A9 M-7-0 → A3 → A6-3 → the rest |
| `GlueLua.ts`, `GlueWidgets.ts` | 14c → 14a → 14e → 14f → 14b → **A2-0 (3.27)** → 14d → 14g → P1-19 | A2-0 edits `SetScript`/`HookScript`, `strsplit`/`next`; point 3 of 3.27 is dropped in favor of 14g |
| `FrameXmlRuntime.ts`, `FrameXmlDomRenderer.ts` | P1-18 → P1-15a → (15b/c) | a shared reset channel by `ResizeObserver` |
| `LiveWorldSeam.ts`, `FrameXmlWorldMount.ts` | P1-16 + P1-17 (one pass); P1-14f, P1-17, P1-20d — one line each | A1/A2/A3/A5 edit other regions; an integrator for the hook-up lines |
| `PoseEngine.ts` | P1-06a (getter) → P1-06b | the single `count` line overlaps with A6-10.18 |
| `CascadedShadows.ts`, `ProgramWarmup.ts`, `NativeHudReplacement.ts`, `FrameXmlCurrency*.ts` | — | **outside git** (`??`): a snapshot in `before/` is mandatory |

**The list of wave P1 files for the "before" snapshot** (`wave-files.txt` from [P1-00a](line-P-P1.md); assembled from the "Hot file maps" of parts 1–5, existing files only; new modules are not in the snapshot, tests go by slice; for the files outside git — `CascadedShadows.ts`, `ProgramWarmup.ts`, `NativeHudReplacement.ts`, `FrameXmlCurrency*.ts` — the snapshot is mandatory):

```
bench/analyze-heap-profile.mjs  bench/analyze-live.mjs  bench/build.mjs  bench/framexml-probe.mjs  bench/run.mjs
electron/main.cjs  package.json  vite.config.mjs
src/browser/models/AnimatedModel.ts  BuiltModelCache.ts  CascadedShadows.ts  CharacterAtlas.ts  FloatUniformSetters.ts
src/browser/models/ModelBuild.ts  ModelPlacementTint.ts  PoseEngine.ts  ShaderProgramTrace.ts  Terrain.ts  TerrainStreaming.ts
src/browser/data/TextureLoad.ts  VegetationWind.ts  WetSurfaces.ts  WorldLighting.ts  WorldMaterialCache.ts
src/browser/render/WorldRenderer3D.ts  WorldSubmissionCapture.ts  app/EnterWorld.ts  bench/Harness.ts  lab/LabReport.ts
src/browser/framexml/{FrameXmlBoot,FrameXmlCurrency,FrameXmlCurrencyLive,FrameXmlWorldMount,FrameXmlWorldPerf,LiveWorldSeam}.ts
src/browser/game/{Loop,PerformanceCapture}.ts  src/browser/glue/{GlueLua,GlueWidgets}.ts
src/browser/ui/{NativeHudReplacement,UnitFrame,UnitFrames,WorldView}.ts
src/browser/ui/framexml_compat/{FrameXmlAccessibility,FrameXmlDomRenderer,FrameXmlRuntime}.ts
src/protocol/{PacketReader,PacketWriter}.ts  src/transport/{ByteQueue,PacketPump,WebSocketByteStream}.ts
src/types/fengari.d.ts  src/world/{EventBus,Fields,SessionProtocol,WorldClient,WorldConnection,WorldCrypt,WorldStore}.ts
```

### 5.4 Calendar of wave P1 (4 implementers; working days)

| Days | E1 (lane A) | E2 (B, then E) | E3 (C) | E4 (D) |
| --- | --- | --- | --- | --- |
| Day 1 | P1-00a, P1-00b (test stand ≈ 45 min unattended), the Electron build and a copy of the maps (at the owner's request) | reading the specs, `snap` | the same | the same |
| Days 2–5 | P1-00c (the periods tool; recording No. 1 is the owner's), P1-00d, P1-01 + A/B es2020↔es2022, P1-02a/b | P1-04 (telemetry edits in the renderer), P1-09 | P1-10a, P1-13a, P1-10b | the `framexml-lua-bench` stand, P1-14c, 14a, 14e, 14f |
| Days 6–10 | P1-00e, P1-02c, P1-03a/b, P1-04 (the rest) | P1-06a, P1-05, P1-07a, P1-10c + 12b + 13b | P1-11, P1-12a, P1-08, P1-07b | P1-14b, 14d, P1-19, P1-18, P1-15a |
| Days 11–14 | P1-03c (after the decision), preparing P1-22 | P1-20a → b → c, P1-21a → c → b1 | P1-06b (by the recording), P1-07a (the `TextureLoad.ts` part), support | P1-16 + P1-17, 14g (go/no-go), 15b/c (go/no-go) |
| Day 15 | **Gate G-P1**: one full test run under the memory guard (orchestrator), `tsc`, `npm run build`, `check-dist-target`; Electron build, recording No. 2 (owner), analysis, rules R1–R10 | | | |

With fewer implementers the duration grows in proportion to the total person-days (≈ 45); the limit is the critical path of lane D.

### 5.5 Gate G-P1 and choosing the P2 slices

The G-P1 checklist, the table of rules **R1–R10** (what to start, drop or reorder in P2 by the numbers of recording No. 2) and the pass conditions are in [P1-22](line-P-P1.md) (part 1). In short: in recording No. 2 K2 is not below recording No. 1 in any scene beyond the spread of three passes; no more frames > 100 ms; heap growth is no higher; new programs outside `prepare/warm` — 0. Rule R1: if the hidden price H (frames with CPU ≤ 13.9 ms and an interval ≥ 3 periods) is ≥ 15% in the open world, the scheduler and pacing (P2-09, MEM-5) go first: CPU work alone will not move frames into 2 periods.

### 5.6 Lanes of wave P2

| Lane | Slices (order) | Main files | ≈ d |
| --- | --- | --- | --- |
| **W. Integrator of `WorldRenderer3D.ts`** | (P2-02b step 1 — the `shadowCascadeStats` telemetry, together with P1-04) → P2-02a → P2-01d → P2-04a → P2-01a → P2-04b → P2-06a → P2-01b → P2-04c → P2-01c1 ⇄ P2-07 → P2-06b → P2-05b → P2-05a (conditional: by re-measuring what remains after P1) → P2-08 → P2-02b steps 2–4 (conditional: P2-01c2) | `WorldRenderer3D.ts` (call sites), `CascadedShadows.ts`, `Terrain.ts` | 15 |
| **M. New modules without hot files** | `ShadowCasterList`, `SceneryShadowFlags`, `ShadowOnlyInstances`, `EnvironmentFootprint` + a probe on real tiles, `EnvironmentAdmission`, `BorrowLedger`, `EnvironmentRecordLists`, `InstanceBuckets` with parity tests; W integrates them in ≤ 1 d per module | new files, `tests/*` | 17 |
| **U. Units** (S7) | P2-03a-1 (census, gate G1) → a-2 → a-3 → a-4 → P2-03b-1 | `ModelBuild.ts`, `SlotMaterial.ts`, `SharedModelBuffers.ts`, `AnimatedModel.ts`, `ProgramWarmup.ts`, `PortraitRenderer.ts`; `WorldRenderer3D.ts` — one line | 12 |
| **F. Frame** (S9) | P2-09a (sensor) → P2-09c → P2-09d (after P1-21b1) → P2-09b (**only after gate a and after P2-01…08**, which rewrite `#updateEnvironment`/`#updateEffects`) → P2-09e (by the owner's decision) | `Loop.ts`, `FrameXmlWorldMount.ts`, `PacketPump.ts`, `WorldClient.ts`, `ProgramWarmup.ts` | 11 |
| **R. Prototypes (no `src/`)** | P2-11 (ARC-2) ∥ P2-12 (ARC-4, after P1-14…P1-19) → P2-10 (ARC-1 S1, after the skeleton of the caster list P2-01a or a copy of it) | `.runtime/perf-step23/p2/`, `.runtime/perf-step23/arc4/` | 9 |

In total ≈ 64 person-days. The critical path is lane W's `WorldRenderer3D.ts` chain and P2-09b, which depends on it.

**The P2 cut line** (what to cut if time runs short; cut from the end; recommendations of authors S8 and S6):
1. **Do not cut:** P2-02a, P2-01d, P2-01a, P2-01b, P2-04a, P2-04b, P2-06a, P2-05b (except for the outcome "evictions < 1% of frames"), P2-03a-1/2 (the census and gate G1), P2-09a (the sensor), prototypes P2-10/11/12.
2. **By rules R1–R10 of recording No. 2:** P2-01c1, P2-02b, P2-03a-3/4, P2-06b, P2-04c, P2-07, P2-09c/d; P2-05a only if re-measuring what remains after P1 gives `evict.mean` ≥ 0.08 ms or ≥ 30 KB/frame (the likely outcome is "closed by P1").
3. **Optional:** P2-08, P2-01c2, P2-03b, P2-09b/e, P2-04x.

### 5.7 The order over `WorldRenderer3D.ts` in P2

Chain W was written by authors S6 and S8 and agreed so that one visit to the file closes a slice completely:

`P2-02b` step 1 (telemetry of the far cascade; counters inside `CascadedShadows.ts`, the field name is agreed with P1-04) → `P2-02a` (shadow flags when a node is attached; a shared list of "shadow-only" ones) → `P2-01d` (`colorWrite`, only `CascadedShadows.ts`) → `P2-04a` (`objectsAround` without merging, the head of `#updateEnvironment`) → `P2-01a` (the caster list) → `P2-04b` (radius by class) → `P2-06a` (membership by events; the first of P2-02a/06a/05a introduces the `#trackEnvironment`/`#untrackEnvironment` hooks) → `P2-01b` (rejection by cascade; `CascadedShadows.ts`) → `P2-04c` (admission in one pass) → `P2-01c1` + `P2-07` (a shared `#instancesDirty`) → `P2-06b` → `P2-05b` (freeing evicted models) → `P2-05a` (conditional: re-measuring what remains after P1) → `P2-08` → `P2-02b` steps 2–4 (the far cascade: on change, deferral, slices).

Before every visit: reread the function and the related text tests (`environment-visibility-admission`, `environment-membership-cache`, `scenery-build-budget`, `legacy-world-residency`, `wmo-geometry-residency`, `render-replay-time` and others); do not change the order and adjacency of the methods between `#updateEnvironment` and `#disposeEnvironment`; do not touch or rename the reference functions (`environmentCandidatesInRange`, `selectEnvironmentAdmission`, `environmentAdmissionTier`, `environmentDrawRange`).

### 5.8 Calendar of wave P2 and gate G-P2

It does not start before G-P1: the composition and order depend on rules R1–R10. A guide for 4–5 implementers (W, M, U, F, R), weeks after G-P1:

| Week | W (+ M) | U | F | R |
| --- | --- | --- | --- | --- |
| 1 | P2-02a, P2-01d, P2-04a (the probe on tiles comes first) | P2-03a-1 (census, G1), a-2 | P2-09a (sensor) | P2-11, P2-12 (measured after P1-14…19) |
| 2 | P2-01a, P2-04b, P2-06a | P2-03a-3 (by G1) | P2-09c | P2-10 |
| 3 | P2-01b, P2-04c, P2-06b | P2-03a-4 (gate by GPU), P2-03b-1 | P2-09d | — |
| 4 | P2-01c1, P2-07, P2-05b | — | P2-09b (only on GO from a) | — |
| 5 | P2-05a (conditional), P2-08, P2-02b | — | P2-09e (after an A/B of two recordings and the decision) | — |
| 6 | **G-P2**: a full run, a build, recording No. 3 (owner), prototype verdicts, tables No. 1 → No. 3 and No. 2 → No. 3, the decision on P3 | | | |

≈ 5–6 weeks at full load; the cut line shortens it to ≈ 4. **Gate G-P2** is like G-P1, plus: the "Prototypes" table is filled with numbers; `PERF_STATUS.md` "Step 23" has the tables No. 1 → No. 3 and No. 2 → No. 3. The go/no-go rules for wave P3 (by branch: WebGL2 S2, rendering in a worker, flat arrays, Lua in WASM; the common stop) are in [P2-13](line-P-P2.md) (part 5).

## 6. Expected effect by slice

All numbers are the **authors' ESTIMATE before measuring** unless marked otherwise; every slice writes its "Expectation" in numbers before the edit (template 2) and is rolled back if it misses. Class: P — performance, F — fidelity, D — diagnostics.

### 6.1 Wave P1

| Slice | Expected effect | Class | Threshold / rule |
| --- | --- | --- | --- |
| P1-01 MEM-1 | 1.5–4% of main-thread JS (MEASURED: 1.5% of samples in the helpers) + the garbage of the `#x++` wrappers; the stand and the game run code of the same shape | F | A/B es2020 ↔ es2022; helpers ≈ 0 in the profile of recording No. 2 |
| P1-02, P1-03, P1-04, P1-00 | fidelity of recordings; GC diagnostics; telemetry for P2 | F/D | tests with mutations; no FPS effect is claimed |
| P1-05 UNT-5 | ≈ 0 in a dense crowd; the catalog's −0.15…−0.4 ms is an upper bound | P | NO-GO if the units' `shadowDraws` change by < −15% in at least one scenario |
| P1-06a/b UNT-3 | −0.2…−0.8 ms live (stand ≈ 0); b — 2 workers only if `(stolen+overridden)/jobs` > 2% | P | acceptance is live |
| P1-07a/b/c | a: −0.03…−0.15 ms; b: a census of arrays, probably closed; c: NO-GO by default | P | c — owner's decision |
| P1-08 RND-4a | wind programs 60 → 5 (crowd-64: 144 → 89; city 124 → 92); fewer links; CPU −0.05…−0.1 ms | P | wind `programKeys` ≤ 6 / ≤ 5 |
| P1-09 ENV-11 | −0.1…−0.4 ms in forests and crowds | P | only if the baseline has > 0 dictionary records |
| P1-10 MEM-2 | garbage −16 KB/frame (movement), −9 (city); 10b −7.6/−3.1 (city); 10c −25…28 KB (city); env −0.03…−0.08 ms | P | `(native set) ← #touchModel` −90% |
| P1-11 ENV-2 (part 1) | city: `commitPins` 111.6 → ≤ 6 KB/frame; `evict` 0.327 → 0.05–0.10 ms (≈ −2.5% CPU) | P | the sign of `cpuMs` is not negative in all pairs |
| P1-12 ENV-7 | city: 25.2 → ≤ 2 KB/frame; env −0.05…−0.15 ms | P | `recomputes/frames` ≤ 0.25 |
| P1-13 ENV-21 | −9 KB/frame (city), −15 (movement); CPU below the noise | P | a joint series P1-10…13 |
| P1-14 UI-4 | OnUpdate 1.137 → ≤ 0.80 ms (−30%, the catalog's lower bound), less garbage | P | the `framexml-lua-bench` stand + a live recording; g — go/no-go (high risk) |
| P1-15 UI-5 | layout passes −50…−70%; maximum inside the step 5.7 → ≤ 2 ms (ESTIMATE; the result depends on the census of causes, step 0) | P | 15a — go/no-go of step 0: if < 50% of `SetText` layout notifications move to `paint` (or their share among the causes is < 30%), do not do 15a; b/c — go/no-go after a and the recording |
| P1-16 UI-6 | −0.15…−0.3 ms/frame in combat (events at 4 Hz → by edges) | P | the number of event pairs per episode ≤ 2 |
| P1-17, P1-18, P1-19 | −0.02…−0.05; 0.1–0.5 ms on frames with the mouse; 0.01–0.02 (up to 0.3–0.6 on a listing) | P | by counters |
| P1-20 NET-1 | party −0.02…−0.06 ms, raid −0.3…−1 ms, solo 0 | P | d — go/no-go |
| P1-21 NET-6/7/9 | a: −50…−300 ms of packet-queue blocking on login; c: µs per GUID; b deferred by default | P/F | b1: ≥ 1.0 µs/packet and −30% of allocations |

**P1 total:** ≈ −0.8…−4 ms altogether (§2.2), plus the tails; the K2 milestone after P1 is "no worse than recording No. 1".

### 6.2 Wave P2

| Slice | Expected effect | Condition / rejection |
| --- | --- | --- |
| P2-01 shadows | live `shadowDraws + shadowOther` 5.2 → ≤ 3.1 ms (−2.1): (a) −0.8…−1.4, (b) −0.3…−0.5, (c1) −0.35…−0.9 (forest; city ≈ 0), (c2) −0.1…−0.2 (conditional), (d) GPU −0.05…−0.3 | stop P2-01 if the gain of (a) is < 15% → P2-10 |
| P2-02 | −0.1…−0.3 ms; the 0.3–0.8 ms spike once every 30 frames goes away; renders of the far cascade per minute −85…−90% | step 4 (+32 MB) — by decision |
| P2-03 UNT-1/8 | crowd-64 −0.15…−0.85 ms, city −0.6…−1.7 ms on the stand (−1…−3 live in a city); UNT-8: −4.2 MiB (city), −0.3…−0.8 ms in an appearance frame | rejection rule: calls fell, CPU < 3% and GPU > +0.15 ms → roll back to `sameSide`/`off` |
| P2-04 | tile arrival 8–17 → ≈ 5 ms (1–2 ms only with P2-04x); reselect ≈ 8 → 2 ms; admission 1.5–3 → ≤ 0.4 ms; garbage −95…−100 KB/frame | the probe gives ≥ 3× on real tiles |
| P2-05 | (b) peak `phasesMs.evict.max` ≈ 15–16 ms → ≈ 0.1–0.5 ms, garbage −20…−40 KB/frame (INFERENCE); (a) after P1-11 and P1-10c only ≈ 15–25 KB/frame and ≤ 0.05 ms remain — a conditional slice, the likely outcome is "closed by P1" | (b) drop if evictions are < 1% of frames and dispose < 0.05 ms; (a) do it when `evict.mean` ≥ 0.08 ms or ≥ 30 KB/frame, roll back on any discrepancy of the verifier |
| P2-06, P2-07, P2-08 | −0.4…−1; −0.3…−1 (turning frames); −0.1…−0.3 ms | thresholds by the `env`/`visuals` phases |
| P2-09 | the worst `city-arrival` frame 40.8 → 28–32 ms; the FrameXML step inside the loop −0.1…−0.3 ms; packet work outside the callback ≤ 0.5 ms in ≥ 99% of periods; 72 Hz pacing — three-period intervals disappear at CPU ≲ 12 ms | the sensor's rejection criterion: < 2% of frames with ≥ 2 budgets > 4 ms |
| P2-10/11/12 | prototypes; verdicts | ARC-1 S1: CPU per cascade lower by < 3× → stop; ARC-2: worker CPU +15% or pacing no better → stop; ARC-4: bridge < 3× or > 150 MB → stop |

**P2 total:** ≈ −3…−8 ms on loaded scenes (the sum of the upper bounds). K2 milestones after P2 (an ESTIMATE by the author of the measurements): open world ≥ 40%, city ≥ 10%, p95 ≤ 4 periods, p99 ≤ 6, frames > 100 ms — 0; the full target only after P3 and an explanation of the gap.

## 7. The owner's decisions

The full wording is at the end of each part; here is a summary with **safe defaults** (until the owner answers, slices go by the default).

| No. | Decision | Blocks | Default |
| --- | --- | --- | --- |
| D1 | A single frame target (§3) and five obsolete targets | writing the targets into the documents | gates by the metric "no worse than recording No. 1 + the claimed fields" |
| D2 | Building and launching Electron for recordings No. 1/No. 2/No. 3 and the time (≈ 1–1.5 h each; No. 2 may be done in a minimal set) | P1-00c, P1-22, P2-13 | at the owner's request; without a request use the current `dist/electron` |
| D3 | MEM-1: the baseline browser ES2022 (0.4i) | P1-01 | apply (Electron 40 — yes; the public page — Chrome 94+, Firefox 93+, Safari 16.4+ (three.js class static blocks stay in the bundle as they are; review of 29.09)) |
| D4 | `package.json`: a `postbuild` with the `tools/check-dist-target.mjs` check (together with 0.3) | automatic build check | do not edit, check by hand at the gates |
| D5 | V8 flags: a `--trace-gc` session and an A/B of `--max-semi-space-size=64` (+≈ 100 MB) | P1-03b/c | a smoke test without `--no-sandbox`; a permanent value only after the A/B |
| D6 | Copying recordings from Downloads into `.runtime/perf-step22/live-N/` | analysis | yes, only these files |
| D7 | P1-06b: the threshold for two pose workers (`hardwareConcurrency ≥ 12` and a condition by the recording) | a default of 2 | 1 worker; 2 only if the recording shows `(stolen+overridden)/jobs` > 2% |
| D8 | P1-07c: siblings of two-pass materials; the alternative "one pass for flat cards" changes pixels | P1-07c | NO-GO; a census first |
| D9 | P1-14f: in the live build the call accounting of answered C APIs becomes a "touch count" (unanswered ones are counted as before) | the `touch` mode | turn on only in the production mount after confirmation on the test stand |
| D10 | P1-16: the GCD sweep on the stock buttons will appear (closer to the original) | a visible change | keep |
| D11 | P2-01b: the middle cascade's map and the near cascade's depth change (enhanced profile; shadow edges are sharper) | P2-01b | accept by the pixel threshold and a look at golden hour and sunset |
| D12 | P2-02b step 4: +32 MB of video memory | step 4 | do not do it without a recorded spike |
| D13 | P2-03: the overlay order of back faces of two-sided passes in transitional frames (the 400 ms fade-in, stealth, ghost); settled frames are byte-for-byte the same | P2-03a | accept |
| D14 | P2-04x: a gateway restart window (the `visual-tile-v5` package + regenerating 424 tiles); model cache limits 256 → 1024 | P2-04x | do not schedule; do not change the caches |
| D15 | P2-09e: a 72 Hz limit as a setting, and whether it is the default (MEM-5) | P2-09e | the setting exists and is off; decide by an A/B of two recordings |
| D16 | P2-10/11: after the verdict, whether to go into S1 (2–3 wk); a browser window for ARC-2 if headless gives no rAF in a worker | P3 | no; do not open a window |
| D17 | P2-12: whether to keep a copy of Lua 5.1.5 (MIT, `third_party/`) and a `.wasm` of ≈ 540 KB with a build manifest in the repository; the 150 MB threshold on the absolute sum | the production port | commit nothing until the verdict "accepted"; if it misses because of shared objects, reject |
| D18 | Grass 130/4 → 80/2 (the owner allowed lowering the grass settings) | — | do not change; one `movement` A/B with two settings files takes its price — on request, not part of the slices |

**Done with the owner's permission (29.09.2026).** The owner allowed downloading a compiler for the ARC-4 prototype. **wasi-sdk 34.0** was downloaded once (`wasi-sdk-34.0-x86_64-windows.tar.gz`, 590.3 MB, the official WebAssembly/wasi-sdk release; SHA-256 `cccb5c323a9b34f0349a9b09e8804a0a7632c68c3310f4b5f437ed57d7e71d8f` matched the published one) into `.runtime/tools/wasi-sdk-34.0-x86_64-windows` (1.45 GB; the `.runtime/` directory does not go into git). Checked: Lua 5.1.5 (`CPPClientExample/wowee/extern/lua-5.1.5/src`, unmodified) builds in 2.7 s into a 537 KB module and runs in Node 22.23.2 (`node:wasi`); both forms of exceptions (legacy and exnref), errors through `pcall` (that is, `longjmp`), coroutines and `string.format` are correct. **Pure Lua is faster than fengari:** fib(30) 20×, 2 million field reads 8.9×, 100 thousand `string.format` 10×, concatenation 3.8×, 1 million closures 18.8×; the Lua heap is ≈ 9 MB, linear memory 15.4 MB. fengari's integers are 32-bit and overflow (13,534,000,000 → 649,098,112); Lua 5.1's numbers are `double`, as in WoW. This is pure Lua: the cost of FrameXML is the JS↔Lua crossings, so the subject of prototype P2-12 is the bridge. The recipe and files are in `.runtime/perf-step23/arc4/smoke/`. **The permission covers only this download**: any other download or installation of packages or tooling is a separate question to the owner.

## 8. Risks of the waves

| Risk | What it threatens | What we do |
| --- | --- | --- |
| The catalog's estimates are too high (§2) | false promises, "accepted" slices without an effect | every slice has an "Expectation (before measuring)", a threshold and a rollback rule; class F/D claims no FPS; a gain on the stand without a live recording does not close an item |
| The test stand ≠ the game | the stand's improvements do not carry over | MEM-1 and P1-02a first; a live recording is the only judge of the gates; the gap — P1-00e |
| Memory during tests (the incident of 28.09: 101/131 GB) | a crash of the machine and the application | tests one file at a time, `--test-concurrency=1`, `NODE_OPTIONS=--max-old-space-size=4096`; the full run once at a gate, under the memory guard (stop at node RSS > 24 GB, timeout 40 min) |
| Hot files and the parallel lines A1–A10 | lost edits, mixed versions | one implementer per file; `snap` before every edit; reread the symbols; an integrator for the hook-up lines; a mandatory snapshot for files outside git |
| Guard texts in the tests (11 read `WorldRenderer3D.ts`, 13 read `Loop.ts`, others read the shadow and environment sources) | new identifiers in extracted methods mean a `ReferenceError` | editing rules in the parts; run the named tests after every edit; do not rename methods |
| A three update | breaks the `renderObject`/`getDepthMaterial` anchors | the `three-shadow-anchors` test (P2-01a) |
| The GPU price of the slot material (P2-03) | GPU > +0.15 ms, loss of early depth | test stand pairs by GPU; rollback to `sameSide`; a table of levels |
| Live recordings depend on the owner | the gates stand still | a minimal set for recording No. 2 (11 files); A/B series at night; a spare `dist/electron` |
| The test stand is taken by another session or a game | invalid pairs | `series.mjs` waits for an external load ≤ 2.0 cores; at night |
| A live recording and the "stale gateway" | `tsc` overwrites `dist/code`, the owner's running gateway becomes "stale" | warn the owner before a build (the restart is theirs) |
| High risk: P1-14g (`next`/`pairs`), P1-21b2, P2-03a-4, P2-05a (freeing a live resource) | distorted Lua semantics, packet order, wrong textures | go/no-go, the rollback options `legacyIteration`/`legacyFormat`/`legacyScan`, references in the tests, an immediate rollback on a discrepancy |
| The 1.45 GB toolchain | disk space (F: has 88 GB free) | not part of the repository; for a rebuild — by permission |

## 9. Index of slices

Size: S ≤ 1 d, M 2–4 d, L 5+ d. "Part" is a section of the wave's file.

### Wave P1 ([line-P-P1.md](line-P-P1.md))

| Slice | What | Size | Catalog | Part | Condition / gate |
| --- | --- | --- | --- | --- | --- |
| P1-00 (a–d) | the "before" snapshot, the stand's baseline set, recording No. 1, the 12.02 table | S/M | 12.01, 12.02 | 1 | goes first; src/ is not edited before a, b |
| P1-00e | the gap test stand ↔ live | S | 12.18 | overview §5.2 | by recording No. 1 and the trace |
| P1-01 | MEM-1 `build.target` | S | MEM-1 | 1 | decision D3 |
| P1-02 (a–c) | recording tools | M | NET-22 | 1 | b — go/no-go |
| P1-03 (a–c) | GC diagnostics | M | MEM-4 | 1 | c — decision D5 |
| P1-04 | telemetry for P1/P2 | M | §6 of the catalog | 1 | needed by P2-02b, P2-09a |
| P1-05 | culling units by cascade | S | UNT-5 | 2 | NO-GO < −15% |
| P1-06 (a, b) | a head start for the pose worker; 2 workers | S | UNT-3 | 2 | b — by the recording |
| P1-07 (a, b, c) | a package of edits in three's path | M | RND-5 | 2 | b — census; c — NO-GO |
| P1-08 | wind into uniforms | M | RND-4a | 2 | — |
| P1-09 (a, b) | `= undefined` instead of `delete` | M | ENV-11 | 2 | b — GO by the shape probe |
| P1-10 (a–c) | an in-place use stamp | M | MEM-2 | 3 | — |
| P1-11 | early exit from `commitPins` | S | ENV-2 (1) | 3 | after P1-10b |
| P1-12 (a, b) | `#updateWmoGroups` | M | ENV-7 | 3 | after P1-10b; 12c deferred |
| P1-13 (a, b) | terrain keys | M | ENV-21 | 3 | — |
| P1-14 (a–g) | hot spots of the fengari bridge | L | UI-4 | 4 | g — go/no-go; f — D9 |
| P1-15 (a–c) | `SetText` without a layout pass | M | UI-5 | 4 | a — by the census of step 0; b, c — go/no-go |
| P1-16 | cooldown events by edges | S | UI-6 | 4 | D10 |
| P1-17 | currencies by revision | S | UI-7 | 4 | — |
| P1-18 | the pointer without reading layout | S | UI-11 | 4 | before P1-15 |
| P1-19 | GameTooltip without the quadratic cost | S | UI-12 | 4 | after 14a/14d |
| P1-20 (a–d) | the native HUD under the FrameXML UI | M | NET-1 (UI-24 dropped) | 5 | d — go/no-go |
| P1-21 (a, b1, b2, c) | account data, promises, GUIDs | M | NET-6, 7, 9 | 5 | b2 — deferred by default |
| P1-22 | recording No. 2, gate G-P1, rules R1–R10 | S | 12.01, 12.03 | 1 | owner, D2 |

### Wave P2 ([line-P-P2.md](line-P-P2.md))

| Slice | What | Size | Catalog | Part | Condition / gate |
| --- | --- | --- | --- | --- | --- |
| P2-01 (a–d) | shadows: caster list, rejection, bucket, `colorWrite` | L | RND-1 | 1 | c2 conditional; D11 |
| P2-02 (a, b) | shadow flags by events; the far cascade | M | RND-7, RND-6 | 1 | b: step 4 — D12 |
| P2-10 | the ARC-1 S1 prototype | M | ARC-1 | 1 | the 3× criterion on E-cores |
| P2-03 (a-1…a-4, b-1) | a slot material for the unit body; shared vertex buffers | L | UNT-1, UNT-8 | 2 | G1 by the census; D13 |
| P2-04 (a–c), P2-04x | a footprint without merging, radius by class, admission; the generator's guarantee | L | ENV-1b, ENV-3, ENV-1a | 3 | 04x — D14 |
| P2-05 (b, a) | the eviction tail: freeing models without a rebuild (b); pin counters (a) | M–L | ENV-2 | 3 | a — by re-measuring what remains after P1 |
| P2-06 (a, b) | membership and category lists | M | ENV-4 | 3 | — |
| P2-07 | dirty buckets | S–M | ENV-5 | 3 | — |
| P2-08 | demand per model | S | ENV-10 | 3 | optional |
| P2-09 (a–e) | the frame scheduler | L | ARC-5 | 4 | a — the rejection criterion; e — D15 |
| P2-11 | the ARC-2 prototype | M | ARC-2 | 4 | the criterion +15% CPU / pacing |
| P2-12 | the ARC-4 prototype | M | ARC-4 | 4 | bridge < 3× or > 150 MB → stop; D17 |
| P2-13 | recording No. 3, verdicts, the decision on P3 | S | 12.01, 12.14 | 5 | D2, D16 |

## 10. Templates and storage

**Template 1 — an entry in `docs/PERF_STATUS.md`** (a new section goes above step 21; "Step 22" is wave P1, "Step 23" is wave P2; the style of steps 19–21: conditions, numbered edits, measurement tables, rejected, remaining).

```
## Step 22 — DD.MM: <wave name> (P1)

**Conditions.** Machine (i7-12700KF, RTX 5070 Ti, Win10), test stand: P-cores, Chrome 153 headless, strict
(external load ≤ 2.0 cores, without --allow-load); live recordings: Electron 40.9.3, window, 144 Hz.
Tree: SHA256SUMS of the snapshot `.runtime/perf-step22/before/`, git HEAD, number of changed files.
Tools: series.mjs, summarize.mjs, live-periods.mjs, plans plan-*.json (where they are).

**Starting point.** What recording No. 1 and the baseline showed (144 Hz periods, K2, CPU against 13.9 ms).

### Edits
N. **<Slice> (<ID of the P slice> / <catalog ID>) — accepted | rejected | neutral.**
   What: files, functions. Expectation (before the A/B, `plan-<name>.json`, date): numbers with labels.
   Measurement: series, pairs, scenarios, metrics, secondary gain. Pixels: changed/max against the noise.
   Tests: file, number, mutations. Live effect: recording No., field, number.

### Measurements
Table "Strict A/B series": Scenario | Pairs | FPS | CPU, ms | maxCpu / p99.9 | Pixels cur↔base.
Table "Allocation profile": Scenario | MB / frames / MB per frame before | after.
Table "Live recordings": Scene | recording | K2 | p50/p95/p99 (periods and ms) | frames > 100 ms | CPU p50/p95 | H.

### Rejected (do not repeat)
### Not done and what is next
```

**Template 2 — "expectation before measuring"** (written before the edit, with the date and the hash of the "before" snapshot in the first line; stored in `expect/<slice>.md` and as `expected` in `plan-<name>.json`; not edited after the measurement, the result is written next to it).

```
Slice: <ID>. Class: P | F | D. Written: <date, time>, tree <sha256 SHA256SUMS>.
Hypothesis (one mechanism, one phrase; how it differs from what PERF_STATUS lists as rejected): …
Metric and scenarios: <result field: cpu / cpuP50 / maxCpu / p999Cpu / MB per frame / calls>; city, movement, …
Expectation: <metric>: A → B (Δ ≈ x %), label ESTIMATE | INFERENCE | MEASURED, grounds (a calculation or a link to a measurement).
Acceptance threshold: ≥ 5 % or the same sign in all pairs + a secondary gain <which, how much>.
Must not change: pixels ≤ the cur↔cur noise; calls; programs; recording fields.
On a miss: roll back your edit | leave it as neutral (class F only).
Live check: v2 recording field, condition, in which recording (No. 2 or No. 3).
```
An example (P1-02c): "Class F. Hypothesis: program fingerprints are computed inside `render.submit.*`; moving them to `drain()` removes them from the measured sections. Metric: a Node micro-measurement of `mark()` on 32 programs (a key of ≈1 KB). Expectation: ≈ 20 µs × N programs → ≈ 1 µs × N (ESTIMATE: `fingerprint` of the key ≈2 µs + `split(",", 64)` with 64 checks ≈15 µs). There is no A/B threshold. Must not change: the `events.shaderPrograms` format (parity with the reference model on 200 sets). Live check: No. 2, the fields `shaderPrograms[].programs[].keyHash/keyFields` are the same".

## 11. Corrections to the optimization catalog (summary)

The authors checked every hypothesis against the tree of 29.09; the full texts with evidence are in the "Corrections to the catalog" sections of the parts of the wave files. The main ones:

**The author of the measurements (S1).**

1. **NET-22 (RND-21/MEM-15).** The hooks are installed not for the whole recording but for one pass every 500 ms (`WorldSubmissionCapture.render`: `#nextAt = at + 500`, `replace()` through `Object.defineProperty`, rolled back in `finally`). The direct price of installing and removing them in the 27.09 recording: `hookSetupRestoreMs` averages 0.06 ms per sample (117 samples; MEASURED). Nobody has checked the inference "deoptimization makes JS time overstated", so P1-02b starts by measuring the mechanism. Fingerprints: `ShaderProgramTrace.mark` computes `fingerprint` inside the measured phases of `draw()` (`mark("prepare"|"warm"|"sky"|"world"|"overlay"|"postprocess")`), not in `drain()`.
2. **MEM-1 is broader than in the catalog.** The build of 29.09 00:30 lowers not only `#private` but also public class fields (`__publicField`: 58 places in the main chunk, the helper is also in `PoseEngine.worker-*.js`) and the `x.#y++` wrappers (146 places in the main chunk). The main chunk (815 K characters): 3784 reads, 781 writes, 894 registrations of private fields, 883 `new WeakMap`, 52 `new WeakSet`; 18 of the 26 JS chunks of `dist/web/assets` contain "read from private field". Besides, `build.cssTarget` defaults to `build.target` (Vite 6.4.3: `cssTarget: merged.cssTarget ?? merged.target`), so `target: "es2022"` alone would also change the CSS lowering — it has to be pinned (P1-01).
3. **`doodadsPosed` already exists:** `#doodadsPosed` (field ≈4017, reset in `#resetFrameCounters`, value in `#poseDoodads` ≈9789, shown in the status line ≈5075). Only the export to `telemetry` is missing (P1-04).
4. **Tools.** `bench/analyze-live.mjs` takes two positional arguments: `<capture.json> <report.json>`. There is no histogram of intervals in periods of 6.94 ms in `analyze-live*.mjs`, `analyze.mjs` or `metrics.mjs` (P1-00c).
5. **`.runtime/perf-step23/` is already taken** by another session (29.09 10:12–10:15: `arc4/smoke` — Lua 5.1.5 → WASM, wasi-sdk 34, Node 22.23.2). Do not recreate the wave P2 folder: work in the `p2/` subdirectory.
6. **Shadow scales.** 12.04 says "3.7 ms (`worldSubmission.partsMs.shadow*`)". In the 27.09 recording `shadowDraws + shadowOther + shadowSkeletons` = 2.54 + 2.73 + 0.02 = 5.29 ms (sampled once every 500 ms, with instrumentation), while 3.7–3.9 ms is a JS profile figure. The decision thresholds (P1-22, P2-13) are set relative to recording No. 1 with one and the same tool.
7. **12.02.** The figure "first portrait 90.7 ms" was not found in PERF_STATUS or the catalog. In the 27.09 recording `render.portraits` in 240 slow callbacks is ≤ 0.2 ms; in the night hand-off it is 14.8 → 1.19 ms (Node). The condition for portraits is in the P1-00d table.
8. **`bench/run.mjs`.** `--heap-profile` is a boolean flag (`args.includes`): the form `--heap-profile=promoted` gives no error but silently starts a run without a profile (P1-03a closes this). `.runtime/perf-step21/series.mjs` writes its log and result to the hard-coded `.runtime/perf-step21/` and does not read `--capture-abba` results (`scenarios` is empty → "invalid", 6 retries).
9. **Confirmed (not a correction).** On the test stand `checkShaderErrors` is on: `programEvents[0].checkShaderErrors: true` in `bench/results/2026-09-28T03-45-09-740Z.json`. In the game it is off: in the main chunk of `dist/web` `import.meta.env` is replaced with `{DEV:!1}`, `qse(){…(s?.DEV)!==!1}`.

**The other authors (briefly).**
- **S2 (rendering and units).** UNT-5: skinned meshes already have a rest sphere, and geometry does not confirm the −30…45% estimate; UNT-3: `poseWorkerStats()` already exists; RND-5(a) is small, (b) does not reproduce, (c) only in motion; RND-4a is confirmed by recordings; ENV-11: 67 `delete` in `WorldRenderer3D.ts`, `exactOptionalPropertyTypes` forces `delete`, five tests pin it by its text.
- **S3 (caches).** In the city `commitPins` = 111.6 KB/frame, all of `#evictWmoResources` = 150 KB/frame; `#updateWmoGroups` 25 KB/frame; the `objectsAround` footprint is 11–16 tiles; `Set.clear()` does not save sets that are filled every frame; the "frame mark" was replaced by a per-touch counter, the eviction order does not change.
- **S4 (FrameXML).** The UI-5 numbers were taken before step 21; the seam already has the cooldown edges; proposal A2, taking the array length through `rawlen`, is not equivalent to the shift; the "17 ms" sample is one profiler quantum; "128" = 64 × 2 sides.
- **S5 (network).** The raid grid and portraits do not allow gating `showUnitFrames()`; the `creatureModels.request` loop is the only path for model requests; the `out` option of `unzlibSync` truncates silently; `state` in the recordings is 0.43–0.48 ms (not 0.72); NET-7: 7–8 hops and 7–8 promises per packet; 454 opcode comparisons (not 425).
- **S6 (shadows).** The shadow pass does not descend into bones; "10–28 re-parameterizations" is already the state after step 21; three does not copy `colorWrite`; three overwrites `customDepthMaterial` on every call; 166 of 459 batches are solid, 140 are alpha-key, so (c) is split into c1 and c2.
- **S7 (unit bodies).** See §2.3; the city's 462/294 are from before edit 12 of step 21; 9.3 µs per call includes material switches (a call without a switch ≈ 1.6 µs); HumanMale is 953 KiB of vertices, not 346; the protection against freeing shared attributes already exists.
- **S8 (environment).** See §2.3; the reselect pool is ≈ 10–12 thousand, not 85,855; six per-frame traversals of `#environment`; the bucket keys and lists are already reused (step 21); the live "12.1/17 ms" are single quanta of the profiler. ENV-2 after P1: P1-11 and P1-10c remove most of the catalog's "−100…150 KB/frame" (≈ 130 of 150 KB), the remainder for P2-05a is ≈ 15–25 KB/frame and ≤ 0.05 ms — a conditional slice; the main thing in P2-05 is the `disposeEvictedBuiltModels` tail (four `Set` per eviction, single windows of 15–16 ms). An S3/S8 discrepancy: P2-02a (S6) closes the traversal of `#syncWmoShadows` and `#shadowOnlyToggle`, P2-06 (ENV-4) does not touch them — decided by the orchestrator.
- **S9 (scheduler and prototypes).** See §2.3; packet headers are encrypted with stream RC4 — the message task has to do the framing (`tryReadPacket`, P1-21b); Lua 5.1.5 has no `lua_absindex`, `lua_pushglobaltable`, `luaL_traceback`; LuaBitOp is not available locally; the system Node 20.18 does not compile the exnref build, Node 22.23.2 does.
