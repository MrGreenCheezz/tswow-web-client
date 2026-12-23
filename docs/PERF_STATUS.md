# Three.js optimization

## Step 53 — 19.12: a shader's text edit is remembered (12.16); garbage at a material's first show 48 → 4 KB per frame

Result: a new material whose program is already built no longer rebuilds the shader text. The text three receives is the same character for character.

**1. What it was.** three calls a material's `onBeforeCompile` at the first show of each of its programs, even when that program is already built and the finished text will be thrown away (it compares keys, not text). The edit chain of a world material meanwhile searches, cuts and joins the program's text several times, together with the pieces inserted into it. On the test stand's route new materials arrive with tiles and warm-up: 48 KB of garbage per frame (allocation profile, code 10c978e0, `.runtime/perf-1211/heap-below.mjs`). By place, KB per frame: the world light with haze (`WorldLighting.ts`) 26, relief (`ReliefShader.ts`) 11, the fading copy 4, wetness 3, the rest 4.

**2. What was done.**
- `render/ShaderTextMemo.ts`: a wrapper for a pure text edit, with text and plain values in and text out. The answer comes from a table keyed by all the arguments (strings by content, numbers and flags by value). A pure function gives the same answer for the same arguments, so the table changes only the cost.
- The text part of four places was moved into pure functions and wrapped: the world light (`worldLightFragment`: the kind of surface and "opaque" are arguments), the haze (`worldAerialFogTexts`), both halves of the relief (`reliefShapeTexts`, `reliefSunText`: the set's pieces and three's `map_fragment` piece are arguments too), the fading copy, and wetness (`terrainWetnessTexts`). Uniform binding and everything else stayed in the edits themselves and runs at every build.
- The table is cleared entirely when it holds more than 24 million characters. Its size is set by the number of distinct texts, not of materials.

**3. Why the text is the same.**
- Old against new: the versions of the four files from 10c978e0 next to the new ones, 1,516 variants of the chain (three kinds of material, the kind of surface, transparency, relief of two sets with and without the sun, wetness with and without ripples, the fading copy, someone else's edit in front, a text without the light block) on three's real texts, four passes in random order, one of them with a table limit that makes it clear many times. 6,064 comparisons: the text of both shaders, the uniform names, the edits' answers, the error text and the program key all matched.
- `tests/shader-text-memo.test.mjs`: the table answers as the edit itself does for every argument; an empty answer is remembered, an error is not; the four places return the text of their pure edit and take it from the table the second time. The test catches all 21 incorrect copies (of the table and of the places).
- The test stand, the route, a build variant with verification: at every answer from the table the edit is run again and compared. 2,306 calls per measurement, 0 differences. The table at the end of the run: 39 answers, 1.4 million characters.

**4. Measurement.** Allocation profile, two runs within the same hour:

| | Before (10c978e0) | After |
| --- | --- | --- |
| allocated per frame | 383 KB | 335 KB |
| of that under `onBeforeCompile` | 48.3 KB | 4.3 KB |
| program selection (`getProgram`) as a whole | 55.1 KB | 10.5 KB |

| Three pairs in turn ("before" is a build variant where the wrapper calls the edit every time) | Before | After |
| --- | --- | --- |
| heap growth per frame | 379 / 359 / 360 KB | 325 / 322 / 322 KB |
| frame CPU, mean | 5.91 / 5.25 / 5.36 ms | 5.27 / 5.16 / 5.17 ms |
| frame CPU, median | 5.69 / 5.05 / 5.12 ms | 5.08 / 4.95 / 4.96 ms |
| frame CPU, 99th percentile | 11.6 / 9.6 / 10.2 ms | 9.8 / 9.3 / 9.3 ms |
| frames of 10 ms or more | 71 / 32 / 37 | 34 / 25 / 26 |
| frames of 14 ms or more | 11 / 5 / 8 | 6 / 8 / 6 |
| frames in 20 s | 3,157 / 3,562 / 3,488 | 3,530 / 3,622 / 3,608 |

The first "before" run is an outlier; the cause was not worked out. By the second and third pairs the frame is 0.1–0.2 ms shorter. There are no fewer frames of 14 ms or more: those are garbage collections and tile arrivals, not the text edit.

**5. Checks.** Typecheck; 40 test files that import the changed modules (light, haze, relief, fading copies, wetness, ground, water, program warm-up, portraits and others), all passing.

**6. Not verified.** The live game: LIVE_CHECKS "Shader text after 19.12". The Electron build. Rendering in a worker thread (the code is shared, there is no measurement).

**7. What is visible next.** 4 KB per frame are left under `onBeforeCompile`: the ground chain (`TerrainReliefShader`, `TerrainSplat`) and the lamps; it can be converted the same way. The large items of garbage are the same as in step 52: environment admission 13.4 KB per frame, `reaches` 12.3, water geometry steps 11.4, horizon detail requests 10.5, environment ranking 9.8, `shadowDepthFor` 9.1.

## Step 52 — 19.12: a two-sided blended batch does not select its program anew on every call (12.11, 12.16); garbage 520 → 355 KB per frame

Result: on the test stand's route the client allocates a third less memory per frame. The draw order and the driver calls are the same.

**1. What the allocation profile showed.** The test stand, the route, the owner's settings, code f95678fc (`bench/run.mjs --heap-profile`, analyzed with `bench/analyze-heap-profile.mjs --per-frame` and `.runtime/perf-1211/heap-paths.mjs`).
- 1,720 MB in 20 seconds: 520 KB per frame, 86 MB/s.
- 197 KB per frame (38%) is program selection in three (`getProgram`): the record of the material's parameters, the key string, a new uniform list. 171 KB of that are the frame's draw calls, 25.5 KB the program warm-up.
- A probe on every call: in 31.6 of 576 calls three selected the program anew. These are 15.2 batches per frame, two calls each: the cobwebs on trees (the `DuskwoodTree…` models with the texture `DuskwoodTree01_Web`), a blended two-sided batch without depth writes. three draws such a batch in two goes, back faces and then front faces, and marks the material as changed before each (step 51, item 1).
- Next in descending order, KB per frame: environment admission 13.5; doodad shadow admission (`reaches`) 12.1; water geometry steps 10.7; horizon detail requests 10.0; environment ranking 9.9; the depth material for the shadow (`shadowDepthFor`) 9.2.

**2. What was done.** `render/TwoPassProgramMemo.ts` is a wrapper around `renderBufferDirect`, installed when the world renderer is created.
- For each of a material's two faces it remembers the program and the uniform list with which three drew it.
- If only three's own mark has changed since this material's previous call (the previous call was the other face, the version grew by exactly one), the remembered values are put back and the version counts as seen. From there three proceeds as for any material nobody has touched: it compares lighting, fog, the tone curve, instancing and the rest itself.
- The batch is still drawn in two goes in the same order: a single go would change the blending order of the faces.
- The remembered values are dropped whenever they may be wrong: the version changed in another way (a real edit of the material, warm-up, another renderer); the call left three with different program conditions (it selected the program anew for a reason of its own, or both an ordinary and an instanced mesh draw the material); a new program was built for the material; three has a new record for the material (a restored context).

**3. Why the picture is the same.**
- `tests/two-pass-program-memo.test.mjs`: a model of the lines of three that the memo relies on (the lines themselves are checked against the text of three r185, and so is the list of compared fields). 400 random sessions of 60 frames: changes of light, fog and tone curve, real material edits, warm-up, a second renderer, context loss, one material on an ordinary and an instanced object. Each of more than 150 thousand calls takes the same program, the same uniform list and the same light binding as without the memo. The test catches all 11 incorrect copies of the memo.
- Stills: six views of the route, the memo off and on. The clouds are stopped (`input.seconds = 0` in the build variant), so the sun spot from step 51 is absent.
  - Two stills of the same code without the memo: 1–133 pixels out of 921,600.
  - With the memo against a still without it, two sessions: in the first, four views matched pixel for pixel and two had 81 and 106 pixels with a brightness step of up to 2; in the second (the final code, with the counter from the next line) three matched pixel for pixel and three had 29, 52 and 60 pixels with a step of up to 2. The differences are streaming noise: in these views the number of calls differs by 1–2 between sessions without the memo too.
  - The cobwebs are in the stills: a counter in the build variant showed calls with a remembered program in four views out of six (579, 5,453, 5,470 and 10,098 over the time a view was shot); the view with 5,453 such calls matched pixel for pixel in both sessions.

**4. Measurement.** The test stand, the route.

| | Before (f95678fc) | After |
| --- | --- | --- |
| allocated per frame | 520 KB | 355 KB |
| of that program selection | 197 KB | 47 KB |
| allocated per second | 86 MB | 63 MB |
| calls with a repeated program selection | 31.6 per frame | 4 per run |

The remaining 47 KB of program selection: 23 are warm-up, 24 the first show of new materials as they stream in.

| Three pairs in turn ("before" is a build variant without the wrapper, "after" is the working tree) | Before | After |
| --- | --- | --- |
| frame CPU, mean | 5.16 / 5.05 / 5.09 ms | 4.89 / 4.82 / 4.97 ms |
| frame CPU, median | 4.95 / 4.84 / 4.85 ms | 4.66 / 4.62 / 4.72 ms |
| `submit`, mean | 3.42 / 3.35 / 3.40 ms | 3.17 / 3.13 / 3.27 ms |
| frames in 20 s | 3,632 / 3,716 / 3,688 | 3,831 / 3,891 / 3,782 |
| heap growth per frame | 500 / 491 / 496 KB | 345 / 346 / 343 KB |
| garbage collections in 20 s | 53 / 54 / 54 | 39 / 39 / 38 |
| calls per frame | 574–575 | 575–576 |
| frames of 14 ms or more | 3 / 5 / 4 | 4 / 4 / 4 |

Collections are counted by the drops of the heap between frames (each frees about 35 MB). There are no fewer long frames: the route has only 3–5 of them per run anyway. By this hour the machine is faster than in step 51 (there "after" is 5.47 ms): only pairs from the same hour can be compared.

**5. Checks.** Typecheck; `two-pass-program-memo`, `fx11-doodad-fade-depth`, `transparent-single-pass`, `additive-single-pass`, `program-warmup`, `program-warmup-retention`, `check-doc-links`, and also `float-uniform-setters`, `shadow-depth-kinds`, `shadow-depth-only`, `three-shadow-anchors`, `world-submission-capture` (they too wrap or read `renderBufferDirect`): 65 tests.

**6. Not verified.** The live game: LIVE_CHECKS "Cobwebs and other translucent two-sided details". The Electron build. Rendering in a worker thread (the code is shared, there is no measurement). WebGL context loss was checked on a model, not on the video card.

**7. What is visible next.**
- The large items of garbage are now spread thin: environment admission 13.6 KB per frame, `reaches` 12.5, horizon detail requests 10.1, water geometry steps 9.9, `shadowDepthFor` 9.5, environment ranking 9.5; string operations (`replace`, `split`, `includes`) about 35.
- 42 KB per frame is the shader text edit in `onBeforeCompile` for materials whose program is already built: three calls it at the first show of every new material (20 KB in warm-up, 22 in the frame). It can be removed only by knowing in advance that the program exists; that is a separate slice.
- The acceptance of 12.16 is a recording of garbage collections from the app (LIVE_CHECKS §2, "Garbage collections in the app"): the test stand shows the allocation rate, not the pauses of the live game.

## Step 51 — 19.12: a fading copy draws a two-sided batch once per pass (12.11, `submit`); frame CPU 6.45–6.65 → 5.98–6.04 ms

Result: on the test stand's route the frame became half a millisecond (8%) shorter, with draw calls 599 → 575 per frame. The picture of the fading objects is the same.

**1. What the `submit` measurement showed on an idle machine.** The test stand, the route, the owner's settings, code a6ea642f.
- There are almost no long frames: 136.75 fps, frame CPU 6.87 ms on average, median 6.7, 99th percentile 12.4; 5 frames of 14 ms or more in 20 seconds (11 in the run with recording, one of 20 ms or more: 28.7 ms, a full garbage collection, heap −72 MB). The "31% of long-frame time in `submit`" from 12.12 was taken under load and no longer describes the spikes.
- `submit` is a constant cost: median 5.12 ms of 6.95 (71% of frame CPU). It exceeds its own median by 2 ms or more in 42 frames of ~2,800; the driver calls in those take 0.5 ms each.
- Profile, ms per frame: three's `render` 4.33 (main pass 2.44, shadow map 1.03, scene traversal 0.36, matrices 0.25); `setProgram` over all passes 2.2, of which repeated program selection 0.37 (analysis of the material's parameters 0.18).
- A probe on every draw call (`.runtime/perf-1211/patch-prog-probe.mjs`): in 80.8 of 599 calls three selected the program anew. Almost all of them are its two-pass path: a transparent two-sided material is drawn twice (back faces, then front faces) and is marked as changed before each time. 50 of the 80.8 came from the fading copies (15.11, `DoodadFadeInstances`): a two-sided foliage batch was drawn four times, twice in the depth pass and twice in the color pass. The other 30.5 are the blended two-sided materials of the environment (RND-5c).

**2. What was done.** The copy of the material for a fading object is marked `forceSinglePass`; the copy for the depth pass is taken from it and inherits the mark. A two-sided batch is now drawn once per pass without face culling. This is how Wow.exe draws it: in the recording `fadecopies.txt` such batches have culling 1 (none) in both passes, one call each. The order of the faces decides nothing: the depth pass has already left the color pass only the nearest surface of the copy.

**3. Why the picture is the same.** Six views of the route (`bench/lookdev.mjs`, the owner's settings), each with fading two-sided copies: calls 1,028 → 1,021, 468 → 438, 585 → 551, 708 → 694, 424 → 414, 787 → 769. A pixel-by-pixel comparison, two stills each of "before" and "after".
- Noise between two stills of the same code: up to 1,993 pixels out of 921,600, a brightness step of up to 2 out of 255.
- "Before" against "after": in five views within the noise (0–199 pixels, a step of up to 2). In the sixth (n2) there are 2,247 pixels with a step of up to 4, in one spot in the sky; it repeats with any combination of stills.
- The spot is not the fading objects but the sun:
  - the depth pass output as color shows that the fading copies cover 56 pixels in this view, and none of them falls into the spot;
  - the difference does not depend on the opacity of the copies: with 0.5 instead of 0.02–0.9 it is the same, up to 4 steps;
  - the same "after" code shot as the second still of a session differs from itself shot as the first by 2,507 pixels in the same spot, and matches the "before" still to within 11 pixels.
  The cause: the cloud field runs on real time (`input.seconds = performance.now()`) and the sun glare takes the cloud density at its own point, so the brightness of the spot depends on how long the session lasted before the still. With the glare off, 1,245 pixels remain in the spot; what else there depends on the clouds was not worked out.
- `tests/fx11-doodad-fade-depth.test.mjs`: both copies of each batch are drawn once each, including retained copies and a rebuilt mesh; the material of an ordinary (not fading) blended batch is untouched; the splitting rule is checked against three's text. Without the mark the test fails.

**4. Measurement.** The test stand, the route, "before" and "after" in turn.

| Three pairs (both sides are build variants) | Before | After |
| --- | --- | --- |
| frame CPU, mean | 6.51 / 6.65 / 6.45 ms | 6.04 / 6.03 / 5.98 ms |
| frame CPU, median | 6.28 / 6.49 / 6.27 ms | 5.83 / 5.82 / 5.77 ms |
| `submit`, mean | 4.46 / 4.52 / 4.39 ms | 4.01 / 3.97 / 3.94 ms |
| frames in 20 s | 2,896 / 2,838 / 2,921 | 3,104 / 3,111 / 3,140 |
| calls per frame | 598–599 | 574 |
| frames of 14 ms or more | 7 / 5 / 6 | 7 / 5 / 6 |

Repeated program selections: 80.8 → 31.7 per frame. Two more pairs an hour later, where "after" is the working tree without a variant (the run that counts): CPU 6.26 / 5.99 → 5.47 / 5.48 ms, `submit` 4.27 / 4.09 → 3.61 / 3.59 ms, frames 3,006 / 3,137 → 3,429 / 3,417. By this hour the machine had become ~5% faster on both sides.

**5. Checks.** Typecheck; `fx11-doodad-fade-depth`, `doodad-fade`, `transparent-single-pass`, `additive-single-pass`, `program-warmup`, `program-warmup-retention`: 38 tests.

**6. Not verified.** The live game: LIVE_CHECKS "Fading objects after 19.12". The Electron build. Rendering in a worker thread (the code is shared, there is no measurement).

**7. What is visible next.**
- The remaining 30.5 repeated selections per frame are the blended two-sided materials of the environment. A single pass there changes the blending order of the faces, that is, the picture; without loss of quality the only way is a pair of "back / front" materials (P1-07c), which is a large change.
- Garbage: ~630 KB per frame, a minor collection every ~42 frames (+0.6–0.9 ms to `submit` of that frame), one full collection per run: the only frames of 15–29 ms (12.16, MEM-9).
- Test stand stills: the brightness of the sun spot depends on the length of the session. Builds can be compared on views with the sun in the frame only with this in mind.

## Step 50 — 13.12: environment admission by the view frustum reads the planes once per pass (12.11, ENV-3); 0.47–0.54 → 0.38–0.43 ms

Result: the pass that decides every other frame which candidates the camera can see became a fifth shorter and allocates 12 times less memory. The admitted and rejected ones are the same, in the same order.

**1. What it was.** `admitEnvironmentInto` runs every other frame: on the test stand's route 1,450 candidates, 406 admitted, about 1,035 rejected by the frustum; 2,000–2,300 calls per run, 1.1–1.2 s. For each candidate:
- all the frustum planes were checked again for non-numeric values (twice for a sphere), and the square root of the normal's length was taken for each;
- the candidate's sphere was requested twice: for the distance under the camera and for the frustum. For a model not yet built every request created a new object;
- for every WMO beyond the near range the diagonal of its box was computed again.

And on every pass: both result lists were first set to zero length (the array then gives its memory back and grows again), and the admitted ones were sorted by the built-in sort with a comparison function although they already lie in a heap.

**2. What was done.**
- `render/AdmissionFrustum.ts`: the planes are checked and measured once per pass. The answer for a placement is the arithmetic of `environmentObjectVisibleInFrustum`, sign for sign; that function stays as the reference.
- The candidate's sphere is requested once; for the distance under the camera, only where the distance is measured to the sphere (the "as in the original" levels). The sphere of a model not yet built is written into one shared object.
- The lists of admitted and rejected are written from the start and cut to length at the end.
- `BoundedTopK.drainInto` gets the order from the heap itself: it removes the worst one until the heap is empty. The form `drainInto(out, at)` writes from a given position and returns the next one. Shadow admission uses the same heap.
- `environmentFarEligible` remembers its answer on the placement, as `environmentVegetation` does.

**3. Why the result is the same.**
- `tests/admission-frustum.test.mjs`, 5 tests:
  - 600 sets of planes with 120 placements each, sound ones and every kind of faulty one (no planes, non-numeric, a zero normal, an infinite constant, a gap, overflow of the square, extra ones, unnormalized): the answers are those of the reference;
  - setting the planes again; the candidate's sphere is asked for exactly once, and never for a placement with a box; a sphere written into the shared object equals a new one;
  - 300 random scenes with all options (planar and volumetric camera view, the list of rejected, "only this building", the "as in the original" levels, the vertex margin) against a pass written plainly in the test: the admitted and rejected are the same, in the same order. The plain pass without options is checked against `selectEnvironmentAdmission`.
- `tests/render-admission.test.mjs`: 600 rounds of one heap against a stable sort, with two scores for the whole set, with K = 0, 1 and more than the set; writing from a given position.
- Separately, the pass from the previous commit and the new one were compared on 600 scenes: 105,383 admitted and 36,055 rejected matched object for object; sphere requests 176,662 → 106,866.
- Sensitivity: 21 incorrect copies of the new code (the margin of the sphere and of the box, the corner of the box, a late faulty plane, stale planes, a lost sphere, a double request, the sphere's axis, uncut lists, the heap order, the far-WMO answer shared by all placements). The tests caught 20; one is equivalent to the correct code: the planes are reset at the end of the pass, so skipping the setting of an empty set changes nothing.

**4. Measurement.** The test stand, the route, a timer around the call; "before" and "after" in turn, three pairs of the final code.

| Admission | Before | After |
| --- | --- | --- |
| median | 0.47–0.54 ms | 0.38–0.43 ms |
| 99th percentile | 0.71–0.84 ms | 0.63–0.72 ms |
| total per run | 1,097–1,124 ms | 871–939 ms |

Four more pairs were taken before the change to the lists: 0.47–0.57 → 0.40–0.43 ms.

In Node (2,513 candidates, 960 of them not yet built; in turn): a warm pass 0.42–0.44 → 0.26–0.28 ms, with an evicted cache 0.59–0.65 → 0.42–0.49 ms. Memory per pass 318 → 25 KB; what allocates the remaining 25 KB was not worked out.

The test stand's frames show no difference and should not: the expected saving is about 0.05 ms per frame, and the spread between runs is larger (CPU 3.9–4.6 ms per frame over seven pairs).

**5. Checks.** The area's tests, 21 files, 194 tests; typecheck.

**6. Not verified.** The live game: LIVE_CHECKS "The environment at tile borders after 13.12". The Electron build. There is no measurement on the "as in the original" levels.

**7. What is visible next.** Admission remains the most frequent item of the environment: 0.4 ms every other frame. No cheap changes are visible any more without changing how it is built; what remains is the walk over 1,450 candidates itself. Not computing admission for all candidates on every pass is a different design and needs its own measurement.

## Step 49 — 13.12: the environment reselect ranks from tables of numbers (12.11, ENV-3); 2.2–2.4 → 0.64–0.68 ms

Result: the reselect that runs every 4 yards of travel and at every change of the list became three and a half times shorter. The candidates and the retained objects are the same, record for record.

**1. What it was.** `environmentRankInRange` walks the set the index gave it: on the test stand's route 26 thousand placements (9 thousand of them are objects inside buildings), while fewer than 2 thousand end up retained. For each placement the distance and the show range were computed through its object: 2.2–2.4 ms per reselect, 112 reselects per run (80 from walking, 32 from a change of the list), 250–280 ms.

**2. What was done.**
- `environment/EnvironmentRankTable.ts`. For each list that a part of the index is built from, a table is built once: the point or the box of a placement and its show range. The pass reads the tables in sequence and takes the placement object only for a retained one.
- The range lies in the table only where it is decided by the placement itself and the settings (`fixed`). `environmentLeashClass` in `WorldRenderer3D.ts` assigns the rest to two classes:
  - `interior`: the objects of buildings, 60 yards for all until some building has tied its objects to rooms; after that the range is asked for as before;
  - `live`: domes and, on the "as in the original" levels, all free-standing models. The range depends on the model's size, which becomes known only after it is built, so it is asked for every time. The table holds only a ceiling it never exceeds.
- Distant placements (more than 90% of them) are cut off by comparing squares, without the exact distance. The margin of the comparison is a million times wider than the possible divergence of the two formulas; at the boundary the exact distance decides, as before.
- `environment/EnvironmentPoolParts.ts`. The index reports which records of which lists its set consists of. The call `environmentRankInRange(pool, …)` in the renderer did not change: it computes the index's set from the tables and any other array with the previous pass.
- The tables live together with a part of the index: when a tile arrives only the table of its segment is built, and when settings change all of them are rebuilt.

**3. Why the result is the same.** `tests/environment-rank-table.test.mjs`, 5 tests; the reference is the previous pass over a copy of the same set:
- 150 random worlds, 9 sets of settings (both modes, five detail levels, non-numeric values), six points and query sizes each: the same records in the same order, distance and range bit for bit;
- placements within a few units of the last place on both sides of the retention boundary, to a point and to a side of a box;
- model sizes arrive one at a time after the tables are already built: the `live` range changes, the `fixed` one never does;
- a walk in 4-yard steps with changing settings and segments.

Sensitivity was checked separately with five incorrect copies of the pass (a stale range, `<=` instead of `<`, a box by one side only, a lost candidate margin, comparison of squares without the margin); the comparison caught all five.

**4. Measurement.** The test stand, the route, a timer around the call; "before" and "after" in turn, 112 reselects per run. An unrelated process was loading the machine, so the comparison is by pairs.

| Reselect, median | Before | After |
| --- | --- | --- |
| from walking (80 per run) | 2.22–2.43 ms | 0.64–0.67 ms |
| from a change of the list (32) | 2.08–2.39 ms | 0.69–0.71 ms |
| total per run | 248–277 ms | 82–87 ms |

The first version, without the comparison of squares, gave 0.76–0.81 ms. In Node (a set of 27.6 thousand, evicted cache): a walk with nothing retained 0.19 ms, with 2.9 thousand retained 0.27 ms; the previous pass on a set of 11 thousand took 1.14 ms against 0.27.

**5. Checks.** The area's tests, 17 files, 177 tests; typecheck.

**6. Not verified.** Frame numbers on an idle machine. On the "as in the original" levels the gain is smaller: there the range is asked for every free-standing model within reach; there is no measurement on these levels. The live game: LIVE_CHECKS "The environment at tile borders after 13.12".

**7. What is visible next.** Admission by the view frustum (`admitEnvironmentInto`): 0.5 ms per call, a call every other frame, about 1.1 s per run (2,018 calls), four times what the whole reselect cost.

**8. Tools** (outside Git, `.runtime/perf-1211/`): `patch-l3-both.mjs`, `l3-report.mjs` (test stand builds with a timer), `rank-bench.mjs`, `rank-bench-parts.mjs` (Node), `make-rank-mutants.mjs` (checks the test's sensitivity).

## Step 48 — 13.12: the placement list and its index are updated by tile (12.11, ENV-1); a change of the list 6.7–7.2 → 2.0–2.2 ms

Result: when a tile enters or leaves the footprint, the placement list and the renderer's index are no longer rebuilt over the whole footprint. Work is done only on the tile that changed. The list and the index's answers are the same, object for object and in the same order.

**1. What it was** (after step 47). The footprint is 23–27 tiles, about 30 thousand placements. At every arrival or departure of a tile (14 times in 20 s of the route):
- `objectsAround` merged all the footprint's placements into a new table keyed by number and compared it with the previous one: 3.2 ms;
- the renderer built `EnvironmentGridIndex` over the whole list: 2.8 ms, and the first query to it took 0.75 ms.

**2. What was done.**
- `environment/EnvironmentPlacementMerge.ts`. The merge rule is the previous one, moved into the function `mergePlacementsFromScratch`: tiles in footprint order; a placement stands where it is named first, carries what the last tile naming it says, and keeps the previous object when equal to it (7.34). The class keeps the tables by number between calls and edits them only with the placements of tiles that arrived or left. Numbers named by several tiles (about 30 per footprint) are resolved by the same rule one by one.
- The list is made of segments, one per tile, in footprint order. The segment of a tile whose placements nobody else names is the tile's array itself. A segment whose contents did not change stays the same array.
- `environment/EnvironmentSegmentIndex.ts`. The renderer's index holds one `EnvironmentGridIndex` per segment and remembers it by the segment's array. A new part is built only for a new segment; a query collects the parts' answers in sequence, and the parts remember their answer while the query's rectangle of cells is the same.
- When the rule cannot be maintained by tile, it is executed in full, as before: the first list, a change of most of the footprint at once (a teleport), a tile that names one number twice. When the cells in the parts add up almost to the index's limit (262,144 minus 256), the renderer builds one index over the whole list.

**3. Why the result is the same.**
- The merge: the test runs 60 random walks of 250 steps (tiles arrive, leave singly and in batches, load again, share placements both equal and unequal) and after every step checks the list against the rule executed in full: the same length, the same objects in the same places. On the first version of the code this test found a bug (a number that entered the list from two tiles at once); it is fixed.
- The index: 200 random lists cut into segments, 25 queries each: the same set in the same order and the same walk counters as one index over the whole list; the same at the cell limit.

**4. Measurement.** The test stand, the route, the stand's usual settings; timers around the merge, the index build and the query were added to the build. Eight runs, "before" and "after" in turn, with 14 changes of the list in each. An unrelated process was loading the machine at the time (the stand flagged the runs), so the comparison is only by pairs under equal conditions.

| Per change of the list, median | Before | After |
| --- | --- | --- |
| merge | 3.15–3.26 ms | 1.55–1.70 ms |
| index build | 2.69–2.89 ms | 0.21–0.23 ms |
| first query to the index | 0.74–0.77 ms | 0.24–0.27 ms |
| all together | 6.7–7.2 ms | 2.0–2.2 ms |
| worst change per run | 8.8–12.8 ms | 2.5–4.0 ms |
| total per run | 95–105 ms | 27–30 ms |

In Node with an evicted cache, a footprint of 27 tiles: a full merge 2.8 ms, a tile's arrival 0.86 ms, its departure 1.3 ms; index 3.4–3.7 → 0.22 ms; first query 0.45 → 0.14 ms.

Together with step 47: the route had 21 rebuilds of about 7 ms each and now has 14 changes of about 2 ms each.

**5. Checks.** `tests/environment-placement-merge.test.mjs` (6 tests), `tests/environment-segment-index.test.mjs` (4 tests); the area's tests, 15 files. Typecheck.

**6. Not verified.** Frame numbers on an idle machine and on the owner's settings. The live game: LIVE_CHECKS "The environment at tile borders after 13.12".

**7. What is left in the arrival frame.** The object reselect (`environmentRankInRange`, about 2 ms) walks the whole set at every change of the list and every 4 yards of travel; that is ENV-3 of the catalog. The merge costs 1.5 ms: half of it is removing the departed tile's placements from two tables and assembling the flat list.

**8. Tools** (outside Git, `.runtime/perf-1211/`): `patch-l2-probes.mjs` (two test stand builds with timers), `l2-report.mjs`, `l2-detail.mjs`, `merge-bench.mjs`, `merge-parts.mjs` (measurement in Node).

## Step 47 — 13.12: the placement list is not rebuilt until the tiles change (12.11, ENV-1); on the test stand's route 21 rebuilds → 14

Result: a third of the rebuilds of the placement list on the route changed nothing, yet cost the frame about 10 ms. In such cases the previous list is now returned, and the renderer neither rebuilds the index nor reselects the objects. The result is the same object for object. The response bodies, for which step 46 planned the next slice, turned out to be a trifle on the route.

**1. Response bodies between frames: a measurement from the trace of the 12.12 run** (`2026-12-12T11-23-18-949Z`, the owner's settings).
- Tasks of the page thread that contain no frame: 18,037 of them, 356 ms out of 20.1 s. Longer than 1 ms: 25 tasks, 95 ms, of which 21.7 ms is the end of the run. The longest inside the run is 8.5 ms.
- Arrival of bodies in tasks longer than 1 ms: placement tiles (336–750 KB) take 1.1–2.3 ms each, 6.2 ms per run; models take 2.7 ms per run. Tasks shorter than 1 ms add up to 261 ms per run over 18 thousand tasks.
- The seven longest tasks (5–8.5 ms) carry no bodies. By the profile they contain the assembly of the relief layer array after textures arrive and the hand-over of data to the relief worker.
- Conclusion: the longest stall from a body on the route is 2.3 ms; moving the loading of bodies into workers would remove less than 10 ms of such stalls in 20 s. The slice will not be done. The collision tiles (step 46) were an exception: 1.4–1.7 MB of text in one piece.

**2. What the long frames consist of** (six runs of 12.12, frames with CPU time of 20 ms or more: 244 frames, 3,473 ms above the median).

| Phase | Above the median, ms | Share |
| --- | --- | --- |
| `env` (the environment) | 1,444 | 42% |
| `submit` (drawing) | 1,073 | 31% |
| `query` (gathering the placement list) | 444 | 13% |
| `visuals` | 202 | 6% |
| `terrain` | 144 | 4% |

By the profile of the same run, over 20 s: `objectsAround`, 21 rebuilds of the list, 67 ms; the `EnvironmentGridIndex` constructor, 20 times, 60 ms; the query to a new index, 28 ms; `environmentRankInRange`, 113 times, 240 ms (about 80 of them are the reselect every 4 yards). A frame in which the list was rebuilt costs about 10 ms more than an ordinary one: merge 3.2 + index 3.0 + query 1.9 + reselect 2.1.

**3. What the counter showed** (a test stand variant that records every rebuild of the list).
- The footprint is 23–27 tiles, 25.7–30.9 thousand placements; repeats between tiles are about 30 over the whole footprint.
- Of 21 rebuilds, 6–7 read the same tile lists as the previous one. A tile had entered the footprint and been requested but had not arrived yet: the list was assembled again from the same data. 20–50 ms later the tile arrived and the list was rebuilt a second time, this time for a reason.
- The others: 7 are a tile's arrival, 7 a tile's departure from the footprint.

**4. What was done** (`terrain/Terrain.ts`, `objectsAround`). The list is a function of the tile lists of the footprint, in footprint order, and of the previous merge. If those lists are the same, by identity of the arrays and by order, the previous array is returned. A tile that arrived empty or is absent, and the eviction of a tile outside the footprint, are handled the same way. Tile requests, freshness marks and eviction proceed as before.

**5. Checks.**
- `tests/environment-merge-reuse.test.mjs`, 3 tests: a tile in transit and an empty tile do not change the list, a tile with placements does; eviction outside the footprint does not; a random walk of 160 steps with tiles arriving in any order and placements shared by several tiles, where the list equals a merge from scratch every time and equal placements keep their object.
- On the previous code all three of these tests fail, on the array identity checks.
- The area's tests, 10 files: 132 of 132.
- The test stand with the counter after the fix: 14 rebuilds, and the list was kept 7 times (0.3–0.45 ms, the footprint bookkeeping).

**6. Not verified.** Frame numbers: an unrelated process was loading the machine during the runs (the stand flagged them), so only the counters were taken from them. The cost of one rebuild comes from the 12.12 profile. Frames before and after are to be measured on an idle machine.

**7. What is left in the arrival frame.** 14 real rebuilds in 20 s of travel, about 10 ms each on the test stand. The merge and the index are rebuilt over the whole footprint (30 thousand placements) although one tile changes (1–2 thousand). The next slice is to update them by tile (ENV-1(b) of the catalog).

**8. Tools** (outside Git, `.runtime/perf-1211/`): `trace-main.mjs`, `trace-stalls.mjs`, `trace-bodies.mjs`, `trace-window.mjs` (page-thread tasks in the trace), `long-frames.mjs`, `env-phase.mjs` (frames by phase), `profile-events.mjs` (every run of a function in the profile), `patch-merge-probe.mjs` and `merge-report.mjs` (the rebuild counter).

## Step 46 — 13.12: a worker downloads and parses collision tiles (12.11, ENV-18); the page stall on a large tile 5.5–6.3 → 0.3–0.4 ms

Occasion: the owner, 13.12, "Yes, go ahead" (the remaining slices of 12.11). Result: a collision tile is no longer downloaded and parsed in the page thread. On a Stormwind or Elwynn tile the page thread stalled for 5.5–6.3 ms, now for 0.3–0.4 ms; the objects are the same. The test stand does not execute this code, so the measurement was made with a separate page in the stand's Chrome. A finding along the way: reading any response body through `arrayBuffer()` costs the page thread 2–3 ms per megabyte.

**1. What it was.** `CollisionSource.#loadTile` requested `/environment/<map>/<x>/<y>` and read the response through `response.json()` in the page thread.
- The response is JSON with all the placements of the tile. The whole dataset has 2,695 tiles on 62 maps, 1,223,055 placements, 434 MB of JSON.
- Eastern Kingdoms: the median tile has 372 placements, one in ten has more than 1,278, one in a hundred more than 4,438. The Elwynn and Stormwind tiles: 3,850–4,870 placements, 1.4–1.7 MB; the largest tile of the dataset has 5,028 placements.

**2. Measurement of the methods.** Chrome 158 without a window, a separate page, tiles from a local server. "Stall" is the longest gap between adjacent turns of the page's task queue while a tile loads; "total" is the sum of gaps of 0.2 ms or more. Medians of nine loads, five large tiles.

| Method | Stall, ms | Total, ms |
| --- | --- | --- |
| The page itself: `fetch` and `response.json()` (as it was) | 5.5–6.3 | 5.7–6.6; from the browser cache 8.0–9.5 |
| The page downloads, a worker parses, objects come back by structured clone | 3.7–4.3 | 6.8–7.4 |
| Only `arrayBuffer()`, without parsing | 3.8–4.3 | 4.0–4.7 |
| Only `blob()` | 0.3 | 0.3–0.6 |
| A worker downloads and parses, flat arrays come back (done) | 0.3–0.4 | 0.3–0.8 |

- Small tiles (359–1,659 placements): 0.6–2.1 → 0.1–0.2 ms.
- Most of the stall is not the parsing but the response body itself: 1.4–1.7 MB arrive in the page thread in 3.8–4.3 ms, and parsing adds about 2 ms.
- The page reads a structured clone of the objects at almost the same cost as JSON. In Node: `JSON.parse` 6.1–7.4 ms, reading the clone 4.5–5.6 ms, assembly from flat arrays 0.3–0.6 ms.
- The worst values out of nine (5–10 ms) occur in all columns, including an idle page: that is the background of the measurement, not the method.

**3. What was done.**
- `game/CollisionTile.worker.ts` requests the tile from the gateway itself, parses the JSON and lays it out flat (`game/CollisionTilePack.ts`): 14 double-precision numbers per placement, a byte of flags, and the index of the name in the tile's name list. The buffers are transferred without a copy.
- `game/CollisionTileLoader.ts` assembles the objects from them in one pass. The objects are the same as `JSON.parse` gave: a double-precision number carries any JSON number, and the key order is the same.
- A tile that contains anything at all outside the layout (an extra key, a record of another shape) is not laid out and arrives as it was read. Nothing is dropped or corrected.
- The worker answers only for a tile that arrived and for an empty one (204, 404). On a gateway refusal, a broken connection or an unusable response, the page requests the tile itself with the previous code: the error is visible where it was before, and a 409 response goes through the watch for a change of patches.
- A worker that crashed or did not start loses no tile: the page loads those in transit and all later ones itself.
- A tile that arrives after leaving the world is not recorded (previously the check stood only before the body was read).

**4. Checks.**
- `tests/collision-tile-loader.test.mjs`, 12 tests: the layout and the reverse assembly on numbers float32 cannot hold, on −0 and infinities; 21 kinds of unusable records are not laid out; the records of the gateway's `.vmtile` parser are laid out; the worker's answers; the page's fallback path; worker failure; leaving the world; the collision source holds the same tiles by both paths.
- All 2,695 tiles of the dataset: all are laid out, with no differences from `JSON.parse` (`collision-tiles-all.mjs`).
- In Chrome, ten tiles by both paths: the objects match.
- The page through Vite and a real gateway, without entering the game: the collision source at Goldshire gets 4 tiles by both paths and requests the same 30 models, with no errors. The page thread's busy time during the load, against the login screen: 24–31 ms by itself, 6–15 ms through the worker.
- The page's Vite build emits `CollisionTile.worker-*.js`. The previous collision tests pass.

**5. How much this is in the game.** One stall per tile arrival: four tiles on entering the world (under the loading screen) and one or two when approaching a tile border, that is, once per 40–50 s on a mount. Noticeable in Stormwind and Elwynn; in half-empty zones the tiles are small.

**6. Finding: response bodies in the page thread.** `arrayBuffer()` costs the page thread 2–3 ms per megabyte in one piece; `blob()` and loading in a worker cost 0.2–0.3 ms at any size.
- Through `arrayBuffer()` the page reads: terrain tiles, models and animations (`Terrain.ts`), collision models (`CollisionClient.ts`), placement tiles before they are sent to the parsing worker (`EnvironmentTileDecode.ts`), the terrain splat, grass, the horizon, and some of the textures (`TextureLoad.ts`).
- On the test stand's route 22.4 MB are downloaded in the 20 s window: terrain splat 7.5, liquids 3.4 (two responses of 1.7 each), relief layers 3.2, textures 5.2, placements 2.5 MB.
- What this costs the frames is measured in step 47: less than 10 ms in 20 s on the route, so no slice is needed for it.

**7. Not verified.** The live game: LIVE_CHECKS "Collision after 13.12". The built Electron app (the same Chromium; the Vite build is checked). A number on the test stand: the stand does not execute the collision source.

**8. Tools** (outside Git, `.runtime/perf-1211/`): `collision-tiles.mjs` (tile sizes), `collision-decode-node.mjs`, `collision-decode-chrome.mjs` with `chrome-probe/` (the methods in Node and in Chrome), `collision-tiles-all.mjs` (all the dataset's tiles), `ledger.mjs` (what a test stand run downloaded).

## Step 45 — 12.12: a tile recipe that arrives no longer resets the grass cells (12.05); such a reseed in Node 17 → 1.5–4 ms

Occasion: a finding of step 44. A reseed over a new cell cache costs 13–17 ms, and a new cache was started for every tile recipe that arrived. Result: the cell cache survives the arrival of a recipe; the reseed grows only the cells of the tile that arrived. Not taken on the test stand: on the route all recipes arrive before the measurement window.

**1. What it was.** The key of the cell cache was the map and the generation. The generation grows with every recipe that arrives, including the answer "there is no recipe". Each such arrival started a new cache, and the next reseed grew all the cells of the window again and computed their matrices: about 1,500 cells on the owner's settings.

**2. Why this is unnecessary.** A cell depends on its tile's recipe, the effect table, the density and the heights.
- The walk skips a tile without a recipe before it grows a cell: the cache has none of its cells.
- A recipe that has arrived is not replaced: `GroundCoverClient` records a tile once.
- A cell that has no height does not enter the cache.

So the arrival of a recipe makes no cell of the cache stale.

**3. What was done.** The cache key is the map and a counter of the grass settings (density, per-cell reading, source, radius). The generation still triggers a reseed.

**4. Measurement.** Node, the Elwynn recipes, the test stand's route, the owner's settings, memory evicted. The recipe of tile 50/32 "arrives" N reseeds after the window has reached the tile; an ordinary reseed is 1.2–1.3 ms.

| The recipe arrived after | Cache rebuilt, ms | Cache kept, ms | New cells |
| --- | --- | --- | --- |
| 2 reseeds (8 yards) | 17.1 | 1.5–1.7 | 24 |
| 6 reseeds | 16.5–16.6 | 2.8 | 95 |
| 12 reseeds | 17.7 | 3.7–4.2 | 273 |

**5. Tests.** `tests/ground-cover-fade.test.mjs`: after a new generation the renderer reseeds over the same cells, the same objects; a change of setting and another map start a new cache. `tests/ground-cover-matrix-field.test.mjs`: a neighboring tile's recipe arrives in the middle of a walk; at every step the kept cache equals a cache grown anew, the field is the same, and the previous cells are untouched.

**6. Not verified.** The test stand and the live game: the check is LIVE_CHECKS "Grass after 12.12", the item about the tile border. How many such reseeds occur per minute of play was not counted.

**7. Tool** (outside Git): `.runtime/perf-1205/offline-landing.mjs`.

## Step 44 — 12.12: the grass reseed, second step of ENV-6 (12.05); tufts keep their places in the buffer, the grass stage 2.7–3.1 → 1.5–1.6 ms

Occasion: the owner, 12.12, "Yes, do it", in answer to the question about a step after which the order of tufts in the buffer of opaque models is different. Result: a reseed writes 1,336 tufts out of 40,000 instead of all; the grass stage in a reseed frame was 2.7–3.1 ms and is now 1.5–1.6 ms (medians of three pairs). The set of tufts is the same byte for byte; blended models are written in the previous order.

**1. What was done.**
- `terrain/GroundCoverSlots.ts`: a model's buffer where a tuft stays in its place while its cell is in the field. A cell that leaves gives up its places and one that arrives takes them; whatever stays unoccupied is filled with the last tufts, so the first `count` places are always the field.
- Cells cut by the edge of the window or by the budget are written anew at every reseed and lie in the tail of the buffer. On the route this is one cell.
- A blended model shows the order of its tufts (instances are blended in buffer order), so it is written as after step 43: whole, in walk order. The renderer answers which model is which (`#groundCoverKeepsOrder`); a model that has no draw call yet is also written in walk order.
- Only the written range of the buffer goes to the driver. three clears the list of ranges once it has sent them; a mesh that is not drawn accumulates them, and after eight it sends the whole field.
- A cell that stands in the field in full and waits for nobody passes the walk without its models being queried.

**2. Equality of the contents.** `tests/ground-cover-matrix-field.test.mjs`: the same six walks of 50 windows, three times: no model keeps the order; three do; the answer changes along the way. At every step the models and their order, the number of tufts and the counters match the old path; for a model in walk order the bytes match in sequence, for a model with slots the set of 64-byte tufts is the same. Separately: what a reader of the buffer sent by ranges (including not at every reseed) equals the field; two fields over one cell cache; a new cache; an exception in the middle of a reseed. `tests/ground-cover-slots.test.mjs`: 1,600 random reseeds of one model; every holder finds its tufts and no two share a place.

**3. Measurement.** The `movement` route, the owner's settings; "before" is the same tree with the renderer and the field from the previous commit. The machine is busy (someone else's game server and two node processes, about three cores).

| Reseed frame, 87–88 in 20 s | Before | After |
| --- | --- | --- |
| Grass stage, median, ms | 2.74 / 3.10 / 2.90 | 1.60 / 1.47 / 1.52 |
| Grass stage, mean, ms | 2.83 / 3.18 / 2.98 | 1.94 / 1.69 / 1.74 |
| Longer than the median frame, CPU ms | 4.06 / 4.74 / 4.24 | 4.25* / 3.48 / 3.46 |
| Above the median in 20 s, ms | 357 / 412 / 373 | 373* / 303 / 310 |
| Buffer upload, MB | 2.42 / 2.40 / 2.43 | 1.94 / 1.93 / 1.89 |
| Buffer upload, ms | 0.49 / 0.53 / 0.49 | 0.47 / 0.41 / 0.46 |

\* The first "after" run was hit by a spike of unrelated load: 55 intervals longer than 30 ms against 7 in its pair neighbor.

- Two pairs an hour earlier, a quieter machine, the code before the last two edits (a block in one piece, the walk without querying models): the reseed frame is longer than the median by 4.22 / 3.99 → 3.04 / 2.97 ms, the grass stage 2.85 / 2.78 → 1.87 / 1.87 ms.
- Draw calls and triangles by quarters of the window are the same (504–670 calls, 1,207–1,355 thousand triangles); the grass is in place in the stills of the middle and the end of the route.
- In Node on the Elwynn recipes: reseed 2.3–2.4 → 1.2 ms (memory evicted), 1.3–1.4 → 0.8 ms (warm).

**4. What is left in the reseed.** The profile of the run with a trace (before the last edit of the walk), per reseed: the walk over cells 0.51 ms, the window's list by distance 0.37 ms, new cells 0.19 ms, placing into slots 0.10 ms; the whole grass field 2.0 ms against 3.5 ms after step 43.

**5. Measured and not taken.**
- Uploading in pieces. The written places are not scattered over the buffer: 212 pieces making 79 KB per reseed (Node, an exact comparison of buffers), while one range per model sends 1.9 MB. An experiment on the test stand, with twenty pieces of eight tufts per model, about 220 calls and 0.10 MB: upload 0.15 ms against 0.35–0.47. The gain is 0.2–0.3 ms, which is within the noise of the frame; it needs exact bookkeeping of the pieces.
- The window's list sorts all 3,250 cells of the radius, while the budget is enough for the nearest 1,530.

**6. The cost.**
- The first reseed after the models get their draw calls places all the tufts at once: 7–11 ms of the grass stage, once after entering the world (before the change the first reseed of the window took 4.4–5.2 ms). In Node 3.1 ms against 1.2.
- A reseed over a new cell cache (a tile recipe loaded late) in Node: 12.9 → 14.5 ms. This frame is long not because of the slots: all the cells of the window are grown again. Removed by step 45.

**7. Not verified.** Live: LIVE_CHECKS "Grass after 12.12". Drawing the world in a worker (the code is the same). Blended models on the test stand: the route has none, only the test covers them. A quiet machine.

**8. Tools** (outside Git, `.runtime/perf-1205/`): `offline-slots.mjs`, `offline-whole.mjs`, `offline-ranges.mjs` (the reseed in Node: ordinary, whole again, pieces of the write), `ground-series.mjs` (the grass stage by reseeds of a run), `patch-variants-2.mjs` and `patch-variant-pieces.mjs` (the sides of the pair and the experiment with pieces), `prof-top.mjs`.

## Step 43 — 12.12: the grass reseed (ENV-6, item 12.05); the reseed frame is 3.3–3.9 ms shorter, the buffers are the same byte for byte

Occasion: the owner, 12.12, "The grass reseed". Result: the reseed frame was 8.4 ms longer than an ordinary one and is now 4.5–5.1 ms longer; the same numbers in the same order go into the grass buffers. Further along this way memory is the obstacle, not computation; the next step changes the order of tufts in the buffer and waits for the owner's answer.

**1. What the reseed frame consisted of.** The `movement` route, the owner's settings (radius 130, density ×4), the run with a trace from step 42. 88 reseeds in 20 s; by the profile, per reseed:
- the walk over cells and the distribution of tufts among models (`scatterGroundCover`): 2.35 ms;
- recomputing 40,000 matrices (`writeGroundCoverInstanceMatrices`): 1.6 ms;
- the bounding sphere: three walks all the tufts again to take the call's depth for sorting (`computeBoundingSphere`): 1.55 ms;
- buffer upload (`bufferSubData`): 1.6 ms for 4.73 MB, the whole buffer although 2.44 MB are occupied (the capacity is a power of two).

Together 7.1 ms of the 7.4–8.5 ms by which a reseed frame is longer than an ordinary one.

**2. What was done.**
- `terrain/GroundCoverMatrixField.ts`: a cell computes the matrices of its tufts by model once and keeps them while it lies in the cell cache. A reseed copies what is ready: as a block for a cell entirely inside the window; tuft by tuft for a cell at the edge of the window and for the one where the budget ran out. The walk over cells (nearest first, budget, cache) is one for both paths, `visitGroundCoverCells` in `GroundCover.ts`; the previous `scatterGroundCover` stayed as the reference for tests.
- The field's buffer is also the call's instance buffer; there is no second copy. Only the occupied part of the buffer goes to the driver.
- An opaque model's sphere is no longer reset at every reseed. Only three's sorting reads it; for opaque calls depth is compared only between calls of one material, and the grass materials belong to a single mesh. For blended models (13 of 484) the sphere is computed anew, as before.
- The test stand's counter (`bench/GlLedger.ts`) took the upload of a part of a buffer for the whole buffer; fixed.

**3. Equality of the data.** `tests/ground-cover-matrix-field.test.mjs`: 300 windows of six walks: a budget that cuts the field in the middle of a cell; an open field with cells at the edge of the window; a diagonal with equal distances; density read per chunk; heights arriving along the way, a jump and a narrowing of the radius; degenerate parameters. The models and their order, the number of tufts, the matrix bytes, the counters, the cell cache and the recipe requests match the old path. A radius equal to the distance to a tuft, and the adjacent representable numbers, are checked separately.

**4. Measurement.** Three pairs of runs in turn; "before" is the same tree with the renderer and the grass module from the previous commit. The machine was busy (the game and two unrelated node processes, about three cores; the test stand noted this in every run), so the reseed frame is compared with the median frame of its own run.

| Reseed frame, 88 in 20 s | Before | After |
| --- | --- | --- |
| Longer than the median frame, CPU ms | 8.37 / 8.48 / 8.36 | 5.08 / 4.62 / 4.53 |
| Grass stage on average, ms | 4.42 / 4.36 / 4.23 | 3.41 / 3.49 / 3.19 |
| Grass stage, the longest, ms | 9.1 / 10.7 / 8.7 | 5.2 / 5.7 / 5.5 |
| Drawing longer than the median, ms | 3.83 / 3.95 / 3.82 | 1.57 / 1.35 / 1.33 |
| Buffer upload, ms | 1.07 / 0.87 / 0.91 | 0.61 / 0.58 / 0.53 |
| Buffer upload, MB | 4.73 / 4.73 / 4.71 | 2.40 (the third pair; in the first two the counter was not yet fixed) |
| Above the median in 20 s, ms | 737 / 746 / 736 | 443 / 402 / 400 |

- Draw calls and triangles by quarters of the window are as many as before: 505–670 calls and 1,207–1,351 thousand triangles on both sides. The grass is in place in the frame `movement-0.5.png` of the third "after" run.
- Frames longer than 20 ms: 78 / 46 / 46 → 42 / 49 / 31. The mean frame is within the noise of a busy machine (10.6–12.4 ms).
- In Node on the Elwynn recipes from the route: reseed 3.3–3.8 ms → 1.6–2.4 ms (the first number is with warm memory, the second with evicted memory).

**5. Why no more.** After the change the grass stage is 3.5 ms per reseed, of which 2.1 ms is the copying of 2.4 MB of matrices itself. It is limited by memory: the same copies in Node take 0.2 ms when the memory is warm and 1.4–1.7 ms after eviction, however the cell stores its matrices (a block per model, one array per cell, shared pages). Another 0.43 ms is the list of the window's cells by distance.

**6. Memory.** Matrices in the cells: on the route 4.05 MB for 59 thousand tufts in 1,855 cells. The number arrays of the previous field are gone: 1.6 MB for 40,000 tufts.

**7. Noticed along the way, not changed.** At density ×4 the budget of 40,000 tufts runs out at every reseed of the route: the field breaks off at 86–95 yards (median 92) with a radius of 130. This edge has no fade and moves in steps of the reseed.

**8. Not verified, and what is next.**
- Live: LIVE_CHECKS "Grass after 12.12".
- Drawing the world in a worker: the code is the same, it was not measured separately.
- A quiet machine: the absolute frame numbers were not taken.
- The next step of ENV-6 is not started: update in the buffer only the cells that entered the field and those that left it. The contents of the field stay the same, but the order of tufts in the buffer of opaque models becomes different; blended models can be left on the full reseed. An estimate from the profile, not a measurement: the grass stage 3.5 → about 1 ms. It needs the owner's answer.
- Tools (outside Git, `.runtime/perf-1205/`): `profile-phase.mjs` and `under.mjs` (the profile of frames with a long stage and the breakdown under one function), `reseed-frames.mjs` (reseed frames against the median), `draw-counts.mjs`, `offline-final.mjs` and `copy-shapes.mjs` (the reseed and the copying in Node), `patch-variants.mjs` (the sides of the pair).

## Step 42 — 12.12: the asset pipeline (12.11), first slice; the hitches on the route came not from textures but from the programs of the air and weather effects

Occasion: the owner, 12.12, "Yes, go ahead" (12.11). Result: on the test stand's route texture upload costs almost nothing in the long frames; the longest frame came from building a shader program at the first show of leaves in the air. The programs of the air and weather effects are now built in advance. The item's acceptance (a live recording "Goldshire to Stormwind") is not taken, and the other slices are not started.

**1. What was measured before the changes.** The `movement` scenario: Elwynn near Goldshire, 320 yards in 20 s, with tiles and models arriving within the measurement window. The owner's settings. Two runs: `--links` with a record of every frame longer than 8 ms, and a run with a trace.
- Frame: 8.6 ms CPU on average (median 7.6–7.9), longer than 20 ms 27–38 frames, longer than 30 ms 1–5.
- The longest frame in every run is at 1.01 s: 102–112 ms. Inside drawing the main thread waited for a program build (`getProgramParameter` 91–102 ms) for a point cloud of the "small life in the air" (leaves, pollen, fireflies: three layers): one of the layers was shown for the first time. The second such frame is at 13.94 s, another layer: 28–37 ms, waiting 16–17 ms.
- Texture upload: in all frames longer than 20 ms `texSubImage2D` takes 8 ms in total. The largest upload is a relief texture of 4.2 MB, 3.2–3.5 ms, and it already goes through the relief warm-up, one per frame.
- The other long frames are 18–29 ms each, without one dominant function. In the profile 59 such frames are 11 ms longer than ordinary ones: three's drawing +4.6, the doodad stage +3.4, grass +0.6 and its buffer +0.4, texture upload +0.2.

**2. The cause.** The air and weather effects are built hidden and decide for themselves when to appear: leaves, pollen and fireflies, the rain layers and splashes, lightning, zone fog and cave dust, the weather cloud with the enhanced material. They were not given to the program warm-up, and it could not handle point clouds at all. The program was built at the first show, inside the frame.

**3. What was done.**
- The program warm-up knows point clouds (`ProgramWarmup.ts`, the kind `points`).
- `render/EffectProgramGate.ts`: an effect is given to the warm-up as soon as it is created, and again once every 5 s, so that the program of an effect not yet shown stays among the retained ones. An effect's material is not drawn until its program is built, but for no longer than 120 frames. It is the material that is held back: the effect sets the visibility flag of its object itself every frame.
- `AtmosphereEffects` reports by a change number that it created an object or replaced the material of the weather cloud; the renderer walks the effects only on a change and when the interval is due.

**4. Measurement after.** The same route, pairs of runs in turn; "before" is the same tree with the gate off.

| Route | Before | After |
| --- | --- | --- |
| Waiting for a program build in a frame | 93.6 and 16.8 ms / 91.4 and 17.2 ms | none in either |
| The longest frame, CPU ms | 101.2 / 103.8 | 34.6 / 22.9 |
| Frames longer than 50 ms | 1 / 1 | 0 / 0 |
| Frames longer than 30 ms | 1 / 2 | 1 / 0 |
| Frames longer than 20 ms | 23 / 25 | 40 / 18 |
| Mean frame, CPU ms | 9.10 / 9.52 | 10.12 / 8.99 |

Thunderstorm: the same route, with rain and thunder requested at the sixth second of the window (the test stand variant `.runtime/perf-1211/patch-rain.mjs`; the stand has no weather scenario of its own).

| Thunderstorm | Before | After |
| --- | --- | --- |
| Waiting for a program build in a frame | four: an air layer 87–94 ms, the start of the rain 42.5–43.0, the first lightning 24.4–25.1, the second air layer 17–18 | none in either |
| The frame where the rain starts, CPU ms | 60.3 / 61.7 | 40.6 / 24.3 |
| The longest frame at the moment of the first lightning (9.0–9.2 s), CPU ms | 43.5 / 35.8 | 17.5 / 18.2 |
| The longest frame, CPU ms | 98.1 / 105.2 | 40.6 / 35.3 |
| Frames longer than 50 ms | 2 / 2 | 0 / 0 |
| Frames longer than 30 ms | 5 / 3 | 1 / 1 |

- The rain is drawn all the same: after it starts there are 530–531 draw calls and 1,291 thousand triangles in all four runs, with the gate and without it.
- By the start of the window seven more programs are built (107 → 114): these are effects created before their first show. The warm-up builds two more rain programs at the moment the rain starts. There are no evictions of retained programs.
- The frame where the rain starts stays longer than an ordinary one: the rain objects are built in it (the effects stage is 5.8 ms) and two programs are given to the warm-up; in one run of the two a single draw call of the doodads took 16 ms in the same frame, and the cause was not established.
- The mean frame and the number of frames longer than 20 ms are within the spread between runs (the machine was busy: median frame 8.3–9.4 ms).

**5. What is left on the route after the change.**
- The grass reseed: 88–89 times in 20 s in every run (a step of about 4 yards at 16 yards per second). The grass stage in such a frame is 3.9–4.2 ms on average, up to 8–9 ms, plus a buffer upload of 3.9–5.3 MB. Such frames cost 15.7–17.9 ms on average with a median of 8.3–9.4; over 20 s that is 650–750 ms above the ordinary. It is the largest constant item of the route. This is ENV-6 (item 12.05) and does not belong to 12.11.
- A tile's arrival: the `query` step is longer than 3 ms in 13–18 frames (a frame of 20.7–22.7 ms on average), the doodad stage is longer than 6 ms in 25–35 frames (19.6–21.7 ms). This is ENV-1…ENV-5 (12.05).
- Intervals between frames longer than 30 ms: 10–24 per run, 16–17 before the change; most often this is the frame that follows a frame of 15–29 ms (a grass reseed or a tile's arrival).

**6. Not verified and not started.**
- Live: LIVE_CHECKS "The first show of air and weather effects".
- Fireflies at night, snow, zone fog and cave dust were not run on the test stand; the path is the same and is checked by a test (`tests/effect-program-gate.test.mjs`).
- Drawing the world in a worker: the code is the same, it was not measured separately.
- The other slices of 12.11: collision tiles are parsed from JSON in the main thread (ENV-18; the test stand does not execute this code), the character atlas (UNT-9), decoding in a worker (ENV-8), copies in memory after loading (MEM-6). Uploading terrain and doodad textures (ENV-14, ENV-15) costs 0.2 ms per long frame on average on the route, a single upload up to 3.5 ms.
- Tools (outside Git, `.runtime/perf-1211/`): `slow-frames.mjs` (long frames with driver calls), `gate-compare.mjs` (a line per run), `profile-long.mjs` (the profile of long frames against ordinary ones), `patch-slow.mjs`, `patch-gate-off.mjs`, `patch-rain.mjs` (test stand variants).

## Step 41 — 12.12: the two remaining frames in Dalaran (12.29); buildings and creature appearances did not fit into the caches

Occasion: step 40, item 5. The owner, 12.12: "Yes, look into it". Result: the frame at 3.4 s is explained (the first load of a building, not a defect); the stall at the start of a frame did not appear once during the day, and its cause was not established, but it is tied to the moments when models appear; along the way two caches smaller than the city were found and removed.

**1. The frame at 3.4 s is the first load of a building, not an eviction.**
- At 3.38 s of the measurement window the page requests the building `WG_TITANBUILDING09.WMO` for the first time (an ADT placement, 306 KB) and then 21 of its textures; at 4.44–4.6 s come three more doodad textures. During scene preparation the building was not in the frame; it appears as the camera turns.
- The cost: two frames of 38–40 ms, then 34 / 32 / 30 ms against the usual 27 (the doodad stage 13.3 ms, then warm-up 5.1 ms). A little later the far shadow cascade is redrawn once (+680 draw calls in the frame).
- The profile of such a frame (a run with a trace, 46.4 ms against 33.9): the program warm-up batch 3.6 ms, texture binding +3.4, program selection +2.8 and setting it +2.7, the update of light parameters about +4, heights for the horizon 2.0.
- The entry "eviction of 16 textures" in step 40 is wrong. The eviction went on for the whole run (item 2), and this frame does not depend on it: 40–49 ms before the change of limits, 39–42 ms after.
- Each texture of the building is requested twice: by the main thread for drawing and by the relief worker thread. The second response arrives without going to the network. This is by design and was not changed.
- Nothing was changed: this is the cost of a building's first appearance, not a repeating hitch.

**2. Building materials and textures did not fit into the cache.** New counters (`telemetry.worldMaterials`) showed a limit of 256 materials against 418–500 mounted at the same time and 529 needed for one turn of the camera (Stormwind: 235 and 301). The cache stood above the limit in every frame: a material that left the frame was deleted at once and rebuilt on return; its texture, unless another material held it, was destroyed and then downloaded, decoded and uploaded to the video card again. The limits were raised: materials 256 → 1,024, building textures 256 → 1,024, their memory 128 → 256 MiB.

The real Dalaran by day, the owner's settings, four pairs of runs in turn, an unrelated load of about one core:

| | Before: 256 / 256 / 128 MiB | After: 1,024 / 1,024 / 256 MiB |
| --- | --- | --- |
| Materials built / deleted in 20 s | 389 / 389 in all four | 21 / 0 in all four |
| Textures created / destroyed in 20 s | 404–425 / 367–374 | 91–92 / 3 |
| Mean frame, CPU ms | 27.35 / 27.59 / 27.48 / 27.65 | 26.87 / 27.65 / 27.86 / 28.93 |
| Frames longer than 38 ms | 7 / 9 / 9 / 13 | 5 / 4 / 9 / 16 |
| The longest frame, ms | 57 / 47 / 42 / 52 | 51 / 51 / 43 / 51 |

- The real Stormwind, one pair: materials 155 / 155 → 0 / 0, textures +131 / −118 → +14 / −0, frame 10.69 → 10.57 ms, longest frame 28 → 22 ms.
- Occupied at the end of the window: Dalaran 529 materials and 374 textures taking 150 MiB; Stormwind 301 materials and 270 textures taking 83 MiB.
- Conclusion: the repeated building of materials and the repeated upload of textures are gone. The mean frame and the number of long frames are within the spread between runs. The second Stormwind pair was not taken: the machine was busy.

**3. Creature appearances did not fit into the cache.** `--links` now writes the occupancy of the geometry caches (`builtModelResidency`). In the real Dalaran 212 creature appearances are built with a limit of 96 (26 MB of buffers out of 64 MiB). The cache stood 116 above the limit in every frame: every frame the pins of all creatures were gathered to make sure there was nothing to delete, and an appearance left without a wearer was deleted at once. The limit was raised to 512; the memory is still bounded by the byte budget.

Four pairs of runs in turn, an unrelated load of 1–1.9 cores:

| | Before: 96 | After: 512 |
| --- | --- | --- |
| Eviction step, ms per frame | 0.539 / 0.532 / 0.507 / 0.511 | 0.434 / 0.461 / 0.447 / 0.425 |
| Mean frame, CPU ms | 28.69 / 29.47 / 28.68 / 29.31 | 28.04 / 29.65 / 29.11 / 28.70 |
| Frames longer than 38 ms | 3 / 9 / 3 / 6 | 5 / 6 / 7 / 8 |

- The eviction step is 0.08 ms shorter in all pairs; the mean frame is within the spread.
- The creatures in the test stand's scene stand still and do not leave, so the repeated building of appearances was not measured on the stand. In the game, where creatures come and go, it follows from the code: with the cache above the limit an appearance without a wearer is deleted in the same frame.
- The other geometry caches fit in Dalaran: doodad models 621 of 1,024 (12.9 MB), building rooms 115 of 256 (27.3 MB out of 64 MiB). Stormwind fits into all of them: 52 appearances, 218 models, 130 rooms.

**4. The stall of 13–26 ms at the start of a frame: the cause was not established.**
- On 12.12 it did not appear in any of 48 Dalaran runs, including 14 on the old cache limits and 18 with a clock on every line of the step. So it is not connected with the cache limits, and it could not be caught with the clock.
- A census of all runs since 10.12 (the `query` step longer than 10 ms): 9 of 211. They come in groups by hour: 11.12 03–04Z, 4 of 27; 07Z, 1 of 17; 22–23Z, 4 of 31; in the other hours, 0 of 136.
- Eight of the nine lie no further than three frames from the moment when a model appears in the scene or disappears from it; the ninth is between two such moments. The moments are the same in all runs: 7.87 s (geometry, then a texture and more geometry in the next frame), 9.1 s (two geometries leave) and 9.27 s (one arrives), 11.0 s (two textures and a geometry), and the very first frame of the window.
- The frame itself costs differently at these moments: more often like an ordinary one, sometimes 8–24 ms longer, in the doodad stage or in the submission of the scene, and in nine runs in the `query` step.
- In a run with a trace the frame at 7.87 s cost 52.8 ms against 31.7: `ShadowCasterList.beginFrame` 9.7 ms of its own time instead of 0.3, setting a program +4.9, texture upload +3.7, the rest spread over small functions. The main thread was computing, not waiting; the page's other threads were idle.
- Ruled out: the step's own code (in the city scene it does nothing heavy: the camera's position does not change and the doodad list is taken ready-made), a completed full or minor garbage collection (the heap in these frames grows by the usual 2–4 MB), the cache limits.
- Not established: what takes these 13–26 ms in a step that usually lasts 0.1 ms. The test stand variant with a clock on every line of the step is ready (`.runtime/perf-1229/patch-query.mjs`), the census is `.runtime/perf-1229/stall-census.mjs`.

**5. Garbage collection in Dalaran** (four runs with a trace, the new limits).
- Minor collections: 42–44 in 20 s, 74–78 ms of the main thread for all, the longest 2.2–3.2 ms. They free 65–68 MB/s, that is, 2.3–2.4 MB of garbage per frame of a run with a trace (a frame in it is 33–35 ms).
- There was a full collection in two runs of four: 16.9 and 17.7 ms on the main thread, V8 heap 504 → 362 and 512 → 361 MB. The frame with it is 69 and 72 ms against the usual 33–35 (with a trace), and the frame before it 56 and 60 ms. In runs without a trace there is no full collection in Dalaran within the 20 s window; in Stormwind there is one, two frames of 21–28 ms against 10–13.
- Of the 26 long frames of these runs (12 ms or more longer than an ordinary one) nine contain a garbage collection, and in only two is it longer than 3 ms. Garbage collection is not the main cause of Dalaran's long frames.

**6. What is left and what is not verified.**
- The stall from item 4.
- Groups of 2–3 long frames in a row (47–62 ms against the usual 33 with a trace; at 6.05 s of one run and at 13.2 of another) without garbage collection and without new resources, with the same number of draw calls: the main thread is computing and the page's other threads are idle. The cause was not established; the unrelated load in those hours was about one core.
- How much video memory the building textures occupy after leaving the city was not measured: the limit is now 256 MiB instead of 128.
- There is no live check: `docs/LIVE_CHECKS.md`, "Dalaran after 11.12".

**7. Checks.** `tsc --noEmit`: 0 errors. The tests of the material cache, building materials, building range, the test stand's counter and the built-model cache, and the document link check, passed. The full suite was not run.

## Step 40 — 12.12: Dalaran on a quiet machine (12.29); the first second of a run is a pause of the test stand, not the client

Occasion: step 39, item 5. The owner, 12.12: "Yes, when it is free". Result: the program retention limits are confirmed by a series on a quiet machine; the hitches of a run's first second turned out to be a property of the test stand and were removed from the measurement.

**1. The timing series for the retention limits** (the real Dalaran by day, the owner's settings; four pairs of runs in turn, an unrelated load of 0–1.9 cores).

| | Before: 64 / 64 / 32 | After: 512 / 256 / 128 |
| --- | --- | --- |
| The frame at 3.8 s, CPU ms | 90 / 86 / 83 / 89 | absent in every run |
| The longest frame after the first second, CPU ms | 167 / 86 / 83 / 89 | 232 / 62 / 43 / 43 |
| Frames longer than 50 ms after the first second | 11 / 7 / 4 / 3 | 7 / 3 / 0 / 0 |
| Worst 1%, FPS | 11.7 / 13.6 / 14.3 / 14.9 | 9.8 / 18.8 / 15.7 / 18.4 |
| Mean frame, CPU ms | 28.91 / 29.16 / 29.66 / 28.85 | 29.47 / 28.20 / 28.70 / 28.53 |

- In the first pair both runs have one frame each, of 167 and 232 ms. All their time is the drawing of the scene; no programs, textures or geometry appeared in these frames. The other six runs have no such frames. The cause was not established.

**2. The first second of a run is a pause of the test stand.**
- The slowdown is not constant: in eight runs with the same code a frame of the first 0.9 s cost from 1.03 to 1.89 of a frame of the rest of the run.
- Everything slows down at once, by 1.3–1.9 times: both the drawing and the stages without driver calls (creatures, eviction). The number of draw calls is the same.
- The trace of a run with a slowdown of 1.40: the page's main thread is 98% busy on the CPU, as in the rest of the run, so it is not waiting but computing for longer. The GPU process thread spends 29 ms of CPU time per frame against 17 ms later. There are no large garbage collections and no wave of deoptimizations in that second.
- Between the scene preparation and the measurement the launcher measures the unrelated load for about 2.5 s. The page draws nothing during that time.
- Experiment 1: 1.5 s of frames without recording before the measurement window, with the replay reset after them. The first 0.9 s cost 0.97–0.98 of the rest of the run; frames longer than 38 ms are 0 / 0 / 0 against 16 / 15 / 11 in the control runs of the same series. So the replay reset has nothing to do with it.
- Experiment 2: instead of frames the main thread is busy computing for 1.5 s, with no drawing. The slowdown stayed: 1.31–1.51, frames longer than 38 ms 13 / 11 / 13.
- The video card's clock (`nvidia-smi`, every 0.1 s): during the pause it falls from 2,010 to 502 MHz; after drawing resumes it stays at 502 MHz for half a second, then 1,605, 1,867, 2,032, and after 2 s 2,355 MHz.
- Conclusion: this is not the client's code. While the renderer is idle the video card drops its clock, and the first second after the idle time runs slower. Why the stages without driver calls slow down together with the drawing was not established.
- In light scenes there is almost no effect: in the four scenes of the 11.12 baseline the first 0.9 s cost 1.01–1.03 of the rest of the run. The baseline was not retaken.

**3. What was done.** The test stand draws 1.5 s of frames without recording right before the measurement window (`leadIn` in `src/browser/bench/Harness.ts`). Time stands still in them, as during scene preparation; the replay reset comes after them.

**4. The result with the lead-in** (limits 512 / 256 / 128).

| Scene | First 0.9 s relative to the rest of the run | Long frames in the first 0.9 s |
| --- | --- | --- |
| The real Dalaran, three runs | 0.96 / 0.97 / 0.98 | 0 / 0 / 0 (longer than 38 ms) |
| The real Stormwind without the lead-in, three runs | 1.16 / 1.49 / 1.07 | 0 / 6 / 0 (longer than 25 ms) |
| The real Stormwind with the lead-in, the same three pairs | 0.91 / 0.95 / 0.94 | 0 / 0 / 0 (longer than 25 ms) |
| Stormwind, a grid crowd with casters, one run | 0.87 | 0 |

The real Dalaran with the lead-in and the new limits, three runs:

| | 11.12 before the work (step 38) | 12.12 |
| --- | --- | --- |
| Mean frame, CPU ms | 34.93 / 35.64 / 35.24 | 26.28 / 26.44 / 26.90 |
| The longest frame, ms | 251–276 | 51 / 52 / 51 |
| Frames longer than 50 ms | 79–84 | 1 / 4 / 1 |
| Worst 1%, FPS | — | 21.1 / 20.4 / 21.2 |

**5. What is left and what is not verified.**
- Two repeating frames are left in Dalaran. At 3.4 s, 48–50 ms: an eviction of 16 textures, with the doodad stage 12 ms longer. Once per run, at different places of the turn, a stall of 22–25 ms at the start of a frame; it looks like a garbage collection pause with a heap of 1.1 GB, not verified. Worked out in step 41: the frame at 3.4 s is the first load of a building, and the stall is not garbage collection.
- The two frames of 167 and 232 ms from item 1 are not explained.
- On 12.12 an unrelated process was running alongside (about one core). With it the Stormwind scenes came out now at 10.4, now at 12.0–13.0 ms CPU with the same number of draw calls. The test stand lets a load of up to two cores through, so only adjacent runs of one pair can be compared, not the means of different series.
- The driver memory for the retained programs was not measured.
- In the game the first second after drawing has been idle (a minimized window) may run slower for the same reason. Not measured; this is the behavior of the video card, not of the client.
- There is no live check: `docs/LIVE_CHECKS.md`, "Dalaran after 11.12".

**6. Checks.** `tsc --noEmit`: 0 errors. The tests that read the test stand's source, the test of the stand's counter and the document link check passed. The full suite was not run.

## Step 39 — 11.12: hitches when turning the camera in Dalaran (12.29): shader programs were destroyed and built again

Occasion: step 38, item 9. The owner, 11.12: "Yes, go ahead". The cause was found and removed: the long frame at 3.8 s of the run (86–97 ms) is gone. The hitches of the run's first second remained, and their cause was not found (item 5).

**1. The tool.** `bench/run.mjs --links` now writes what is behind a long frame (`src/browser/bench/GlLedger.ts`):
- for every frame longer than 35 ms, the driver calls (program builds, texture and buffer uploads, drawing): how many, how long, how many bytes;
- draws longer than 3 ms, with the name of the object and the material;
- every appearance and destruction of a shader program, marked "built again" if a program with that key had already been destroyed. The list of programs is tracked from the page load.
- The previous counter compared the length of the program list between frames and lost a build if a program was destroyed in the same frame: in one run it showed 16 builds, the new one 19.

**2. What was found** (the real Dalaran, the owner's settings, 20 s of measurement, one turn of the camera).
- All program builds in the measurement window are repeated ones: 16–19 in 20 s, no first builds. Over the same time 20–22 programs were destroyed.
- The longest frame after the first second stands at 3.8 s of every run. In it one call of `getProgramParameter` waited 52–66 ms for a build inside the drawing of a creature (a material without lighting, with a skeleton). There are two or three more waits of 6–10 ms per run (in the run that was analyzed both are game object materials) and two of 3 ms: the shadow material of objects with local light.
- Texture upload causes no hitches: in frames with 10–29 new textures (2–6 MB) the upload calls take 1–3 ms. This corrects step 38, item 9: the frame at 3.8 s was attributed to textures there, but it is actually a program build.
- The cause. The shader warm-up (`ProgramWarmup.ts`) keeps built programs alive through "keepers", empty copies of materials. The keepers held no more than 64 doodad programs, 64 creature programs and 32 shadow variants. A city needs more: the keepers evicted each other (200 evictions per run), and a program without a keeper was destroyed together with the last object that left the frame and was built again when the same kind of object returned.

How many programs the keepers hold without limits (one run per scene):

| Scene | Doodads | Creatures | Shadow variants |
| --- | --- | --- | --- |
| Stormwind, a grid crowd with casters | 84 | 19 | 27 |
| Stormwind, the real population | 79 | 19 | 26 |
| Dalaran, a grid crowd | 151 | 19 | 32 |
| Dalaran, the real population, day | 133 | 87 | 38 |
| Dalaran, the real population, night | 131 | 89 | 38 |
| Dalaran with Winter Veil | 138 | 87 | 38 |

- In the grid scenes the warm-up queue is not empty at the end of the run (about 400 requests), so their numbers are a lower bound.
- The doodad limit of 64 was too small for the grid scenes too. It did not show there: in a grid scene the objects do not leave the frame for long and hold the programs themselves.

**3. What was done.**
- The limits: doodads 64 → 512, creatures 64 → 256, shadow variants 32 → 128 (`PROGRAM_WARMUP_RETAINED_PROGRAMS`, `PROGRAM_WARMUP_UNIT_RETAINED_PROGRAMS`, `PROGRAM_WARMUP_DEPTH_VARIANTS`).
- A counter of keeper evictions (`keeperEvictions`) is written into the page's freeze recording next to the number of retained programs. If it grows while the player stands still, the limit is too small for that place.
- When the world changes the keepers are reset, as before.

**4. Result** (the real Dalaran by day, the owner's settings).

Counters: runs with `--links`, two "before" and two "after" (the second "after" is Dalaran with Winter Veil):

| | Before: 64 / 64 / 32 | After: 512 / 256 / 128 |
| --- | --- | --- |
| Repeated program builds in 20 s | 16–19 | 0 |
| Programs destroyed in 20 s | 20–22 | 0 |
| Keeper evictions per run | 200 | 0 |
| Waits for a build inside drawing | 4–5, the longest 52–66 ms | 0 |
| Programs alive in the measurement window | 260–270 | 290 (with Winter Veil 296) |

Frame time: ordinary runs in turn, three "before" and two "after":

| | Before | After |
| --- | --- | --- |
| The frame at 3.8 s, CPU ms | 86 / 97 / 94 | there is no such frame |
| The longest frame after the first second, CPU ms | 86 / 97 / 94 | 58 / 53 |
| Frames longer than 50 ms after the first second | 4 / 2 / 5 | 3 / 1 |
| Frames longer than 50 ms in the first second | 7 / 5 / 5 | 7 / 7 |
| Mean frame in adjacent runs of one pair, CPU ms | 28.72 | 28.57 |

- The machine was busy while the time was measured: the series launcher waited for quiet before every run, and the median frame wandered between runs from 27.7 to 32.9 ms. The means are therefore compared only within a pair of adjacent runs. The sixth run was not taken.
- The counters do not depend on the load.
- In one "after" run the first frame of the window took 114 ms, 25 ms of it in the visibility query stage, usually 0.1 ms. The other runs do not have this; the cause was not established.

**5. What is not verified and what is left.**
- The first second of the run: 5–7 frames of 50–67 ms, the same before and after. There are as many driver calls in these frames as later (2,371 draws against 2,529, 1,309 program changes against 1,294), so the extra time (13 ms per frame on average in the run with `--links`) is spent by the page's code inside the drawing of the scene, not by the driver. It starts with the replay reset at the beginning of the measurement (`resetReplayEpoch`: every creature and object builds its animation and pose anew). The cause was found on 12.12 (step 40): it is the test stand's pause before the measurement, not the client's code.
- The frames of 52–58 ms later in the run stand at different places of the turn in different runs. The cause was not established: the machine was busy.
- The driver memory for the extra 20–30 live programs was not measured. The upper bound per world is 512 + 256 programs and 128 shadow variants.
- The timing series on a quiet machine was taken on 12.12 (step 40, item 1).
- There is no live check: `docs/LIVE_CHECKS.md`, "Dalaran after 11.12".

**6. Checks.** `tsc --noEmit`: 0 errors. The tests of the warm-up, the freeze recording and the test stand's counter: 74 of 74 (`program-warmup*.test.mjs`, `unit-warm-hold`, `performance-capture-shaders`, `bench-gl-ledger`). The full suite was not run.

## Step 38 — 11.12: measurements on a quiet machine; the real Dalaran on the test stand (12.17, 12.20, 12.21, 12.26–12.29)

Occasion: on 10.12 the owner allowed a series of measurements on an idle machine, and on 11.12 asked to check the test stand on the real Dalaran: "there is clearly something there". There was: three causes that the stand's grid crowd could not show. All three are fixed.

**1. The test stand's baseline (12.17).** `bench/baseline-pcores.json` was retaken: the run is `valid` and `comparable`, Chrome 158, P-cores.

| Scene | 06.11 (Chrome 156), CPU ms | 11.12, CPU ms | Second run of 11.12 |
| --- | --- | --- | --- |
| `movement` | 3.17 | 3.08 | 3.19 |
| `crowd-10` | 0.54 | 0.41 | 0.42 |
| `crowd-50` | 3.62 | 2.95 | 3.02 |
| `crowd-200` | 19.27 | 16.69 | 17.54 |

- `movement`: 298 FPS, 1% low 89.7 FPS, p99 7.82 ms, no frames longer than 30 ms.
- `crowd-200`: p99 44.4 ms and 216 frames longer than 30 ms (on 06.11 it was 32.0 ms and 11). This is not the client's work: with a frame of 14–17.5 ms CPU the headless browser delivers frames in pairs of "34 ms and 1 ms" while the work per frame is the same. Runs on Chrome 156 behaved the same way when the frame fell into this interval. Such a scene is to be judged by CPU; this is written down in `bench/README.md`.

**2. Cities on a quiet machine (12.20).** The owner's settings of 23.10, a grid crowd, 3 runs each, an external load of no more than 1 core.

| Scene | CPU ms (spread) | FPS | Draw calls | Video card, ms |
| --- | --- | --- | --- | --- |
| Stormwind, world on the page | 14.17 (14.07–14.31) | 69 | 933 + 378 shadow | 7.9 |
| Stormwind, world in a worker | 14.50 (14.26–14.75) | 66 | 926 + 378 | 7.9 |
| Stormwind, slow cores | 26.04 (25.11–26.93) | 38 | 933 + 378 | 15.7 |
| Stormwind, default settings | 11.40 (11.37–11.42) | 85 | 895 + 64 | 5.6 |
| Dalaran, world on the page | 25.49 (24.87–26.06) | 38 | 1,875 + 336 | 14.4 |
| Dalaran, world in a worker | 24.96 (24.69–25.36) | 39 | 1,869 + 336 | 14.1 |

- On 25.10 (step 27) the same scenes cost 13.89 and 27.74 ms: Stormwind is the same, Dalaran is 2.3 ms cheaper.
- The frame is limited by the CPU: the video card is 18–25% busy. In Dalaran 17.6 ms of 25.5 go to submitting draw calls.
- On slow cores the same Stormwind is 1.84 times more expensive.

**3. Electron against Chrome (12.21).** Stormwind, the world in a worker, the page drives the frame. The external load during the series was 0.5–1 core.

| Pair | Chrome 158, CPU ms | Electron 44, CPU ms |
| --- | --- | --- |
| 1 (first launch of Electron, one frame of 789 ms) | 14.29 | 18.17 |
| 2 | 15.90 | 16.66 |
| 3 | 15.95 | 17.40 |

- On the warmed-up pairs Electron is 5–9% more expensive (with Electron 40 it was 11%).
- Electron with vertical sync, as in the built app: Stormwind 16.39 and 15.17 ms (59–64 FPS), Dalaran 27.97 and 27.33 ms (35–36 FPS).

**4. The real Dalaran (12.27).**
- The test stand's grid crowd is 127 NPCs within 27 yards of the player, without game objects. The server shows something else in the center of Dalaran: 165 creatures with 143 different appearances and 228 game objects within 100 yards.
- `bench/real-city.mjs` reads the spawns from a dump of the world database (TDB 335.24081) and writes a scene file; the test stand places them in the world as server objects. Holiday spawns (663 of them) are not included unless a holiday is named.
- Before the changes (item 8): 35.2 ms CPU and 27.5 FPS against 25.5 ms for the grid crowd; 1% low 8 FPS, 79–84 frames longer than 50 ms in 20 s, worst frame 251–276 ms. Draw calls: 2,068 + 315 shadow.

**5. The first cause: floor rays for the minimap (12.26).**
- For every object between 60 and 300 yards `FarWmoFloors.ts` (3.13, since 15.11) looks for the floor of a building under it, so that the minimap knows whether it is indoors.
- The CPU profile: 16.2% of frame time in `segmentHitFraction`. Once every 0.2 s one frame lost 40–49 ms.
- The counters: 220 objects in the ring; 129 rays per second; a ray walked 112.7 thousand triangles and cost 1.41 ms; 18.2% of the time in total.
- Why the rays repeated: the renderer's list of buildings changes once every 1.3 s, and every change forced all 220 objects to be recomputed. An object ended up in the ray queue 21,818 times: 17,631 because of a change of the building list, and not once because it had moved.
- Done: a room's triangles are laid out into the cells of a grid across the ray, and the ray checks one cell; an object is recomputed only if the buildings above it changed; a pass stops casting rays after 2 ms.
- After: not a single new ray in 20 s of measurement. All the passes over 67 s of the run cost 72.7 ms, of which 48.7 ms is the building of 33 grids (6.6 MB for 285 thousand triangles). Checking a cell walks 10 triangles on average.
- The ray's answer is the same: a test checks the grid against a full walk on 2,000 rays in five directions and on tilted copies of a building.

**6. The second cause: the cache of parsed models (12.28).**
- The limit of 1,024 models was chosen on 25.10 by the grid scene: Dalaran's doodads are 1,007 models. With creatures and server objects the same point holds 1,129 models (with Winter Veil 1,140).
- Models were unloaded and loaded in a circle: 278 loads in 25 s of the run. This is the same failure that was fixed on 25.10, and the cause of the "10–15 frames in Dalaran" of 04.11.
- Done: a limit of 2,048. Loads per run: 1. Memory is bounded by the previous byte budget (128 MiB); the models of Dalaran's center take 101 MiB, the grid scene 60 MiB.

**7. The third cause: the cache of built models (12.28).**
- A limit of 256 with 580–620 models in the frame. The cache overflowed in every frame: every frame it gathered the pins of all owners, and a model released for a moment by a turn of the camera was deleted and built anew.
- In 15 s of the run 87 built models were deleted and 69 built. The buffers of all models are 12 MB with 64 MiB allowed.
- Done: a limit of 1,024. Deletions 0, eviction passes 0, the eviction step in the frame 0.87 → 0.49 ms.
- Not measured: how many textures stay in video memory for longer after leaving the city. Built models hold their textures, and up to 1,024 of them can now remain instead of 256.

**8. The total on the real Dalaran.** Four variants of the code, 3 runs each, interleaved, the owner's settings, the world on the page. The external load was 1.0–1.5 cores (the owner was at the machine), so the runs are formally not `valid`.

| Code | CPU ms, three runs | FPS | 1% low, FPS | p95 CPU, ms | Frames longer than 50 ms | Worst frame, ms | Model loads per run |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Before the changes | 34.93 / 35.64 / 35.24 | 27.2–27.7 | 7.8–8.4 | 74.0–75.0 | 79–84 | 251–276 | 264–271 |
| + floor rays (12.26) | 30.62 / 28.55 / 28.75 | 31.6–33.8 | 10.3–11.3 | 35.8–39.4 | 10–17 | 200–226 | 271–278 |
| + the cache of parsed models | 27.68 / 27.71 / 27.73 | 35.4–35.5 | 16.4–17.2 | 34.6–36.0 | 7–9 | 89–94 | 1 |
| + the cache of built models (everything, 12.28) | 27.59 / 27.57 / 27.58 | 35.6 | 15.5–17.9 | 33.9–35.5 | 4–9 | 89–101 | 1 |

- Total: 35.2 → 27.6 ms CPU (−22%), 27.5 → 35.6 FPS. Frames longer than 50 ms in 20 s: 79–84 → 4–9. Worst frame: 251–276 → 89–101 ms.
- An ordinary frame (median CPU) is 2 ms cheaper: 28.5–29.0 → 26.7 ms. The rest of the gain is the long frames that disappeared.
- Frame time on the video card by the timer: 23.5–24.0 → 16.9 ms.
- The third change hardly alters the mean frame (27.7 → 27.6 ms). Its gain is the eviction step 0.78–0.84 → 0.55–0.56 ms and the absence of model rebuilds.

**9. What is left in the real Dalaran (12.29).**
- Draw calls: 19.8 ms of 27.6 go to submitting 2,065 calls and 315 shadow calls. This is the same main cost of a city as before.
- The first show when the camera turns. In 20 s of measurement (one turn of the camera) the renderer built a shader program 16 times and destroyed a program together with its last material 23 times; six such frames cost 38–66 ms. Two cases are named: a game object's material is built at the first call, bypassing the warm-up; for a group of objects with local light the shadow material is created anew.
- In the same place are frames of 82–157 ms at seconds 2.7, 3.8 and 9.2 of every run: the textures of creatures and objects seen for the first time are uploaded in one frame.
- Effects: 40 particle sets are drawn, 108 are rejected by the budget. This concerns the picture, not speed.

**10. Notes on the test stand.**
- The first night series gave not one usable run in 6 hours: the stand lacked assets in the cache and the gateway was not running. The series launcher now stops after three failures of one scene that are not due to load.
- The gateway for the test stand is started with `CLIENT_DIR` pointing to an existing client folder: `.env` records a folder that no longer exists.
- The test stand's cache keeps October copies under the same version keys: for two models out of 18 addresses checked the gateway now returns a different flags byte, and the responses of `/dbc/spell-visuals` have new fields. This does not affect the measurement, but the stand draws October data.
- The test stand writes a request failure without the address of the resource (`fetch failed`).

**11. The real Stormwind.** The same check at the test stand's point in Stormwind: 62 creatures (49 appearances) and 79 game objects within 100 yards. One run: 10.4 ms CPU, worst frame 24 ms, no repeated model loads (303 models, 39 MB). The grid crowd with casters is heavier there (14.2 ms); no causes like those in Dalaran are visible.

**12. Mounting the interface on a quiet machine (12.19, 12.25).** The runner of step 37 (`mount-bench.mjs --mode world`), 4 runs each, an external load of about 1 core. "Without deferred building" is the same code with `deferHidden: false` in `FrameXmlWorldMount.ts` for the time of the measurement.

| Measurement | Without deferred building, ms | Current code, ms |
| --- | --- | --- |
| Mount without the game | 2,311 / 2,330 / 2,268 / 2,255 | 2,370 (the first after Vite started) / 1,548 / 1,550 / 1,553 |
| Mount with a game frame of 40 ms | 3,360 / 3,382 / 3,385 / 3,416 | 2,731 / 2,661 / 2,669 / 2,655 |

- With a frame of 40 ms: 3.39 s → 2.67 s. In step 37 this pair was taken on a busy machine (6.8–7.1 s → 5.6–6.3 s) and remained owed.
- There are no Lua errors in any of the 16 runs.
- The game's frame with a light page is still not measured: this test stand has no world.

**13. The cost of each setting (12.20).** The owner's settings with one changed; each variant once in each of two rounds, with the order reversed in the second. Δ is relative to the two runs of the current settings in the same round.

Stormwind, a grid crowd with casters. External load up to 1 core. Current settings: 13.89 and 14.12 ms CPU in the first round, 14.49 and 14.25 in the second; the noise between two baseline runs is 0.23 ms.

| Change | Δ CPU, ms (rounds) | Δ "video card busy", ms |
| --- | --- | --- |
| Scenery shadows off | −1.81 (−1.74; −1.87) | −0.22 |
| "Object distance" («Дальность объектов») 150 → 200 | +1.73 (+1.73; +1.74) | +0.11 |
| Lighting 2 → 1 | −1.22 (−0.93; −1.52) | −0.47 |
| "Object distance" 150 → 100 | −1.04 (−0.95; −1.13) | −0.11 |
| Relief off | −0.50 (−0.51; −0.49) | −0.15 |
| Distance 7.39 (shells and houses 1100 → 750 yards, the client's fog) | −0.47 (−0.23; −0.72) | −0.08 |
| Living spells off | −0.19 (−0.18; −0.21) | −0.03 |
| Far lights, volume, rays, light spots, shadow admission 7.41, far ground 7.44, particles ±scale/2; enhanced models on; zone air on | from −0.22 to +0.17, within the noise | up to 0.10 |

- On 25.10 (step 27) these same single-setting variants were taken while the owner was playing and read 2.5–5 times more expensive: scenery shadows −4.6 ms, object distance −3.7, lighting −3.1, distance 7.39 −2.5. Far ground 7.44 and shadow admission 7.41 then read as −1.9 and −1.6 ms; on a quiet machine their cost is within the noise. The code has also changed since then, so this is not a clean comparison of load.
- The variants do not add up: "Lighting 1" itself removes some of the shadow calls (378 → 160).

Dalaran at night with the real population. The first round and the start of the second were quiet (04:33–05:24 UTC, external load up to 1 core); then the owner started the game and some builds, and the rest of the second round is not usable: the current settings gave 31.3 and 32.0 ms there.

| Variant | CPU ms, first round | CPU ms, repeat in the quiet part of the second |
| --- | --- | --- |
| Current settings, two runs | 29.27 and 28.34 | — |
| "Object distance" 150 → 100 | 25.55 | — |
| Scenery shadows off | 26.50 | — |
| "Object distance" 150 → 200 | 31.06 | — |
| Lighting 2 → 1 | 28.27 | — |
| Shadow admission 7.41 off | 28.67 | — |
| Far ground 7.44 off | 28.59 | — |
| Distance 7.39 off | 29.48 | — |
| Relief off | 27.88 | — |
| Rays off | 27.57 | — |
| Volume off | 27.52 | 27.59 |
| Light spots off | 27.67 | 27.60 |
| Far lights off | 27.49 | 27.69 |
| Living spells off | 28.36 | 27.75 |
| Particles ±scale/2 | 27.62 | 27.36 |
| Enhanced models on | 27.85 | 27.79 |
| Zone air on | 27.44 | 27.49 |

- Three settings are measured: "Object distance" at 100% is 2.8–3.7 ms cheaper than the current 150%, at 200% it is 1.8–2.7 ms more expensive; scenery shadows cost 1.8–2.8 ms.
- The rest is within 1 ms of the baseline, and the baseline itself diverged by 0.9 ms in this series. The series says nothing more precise; it has to be repeated on an idle machine (36 runs, 55 minutes).
- Living spells and particles cannot cost anything in this scene anyway: it has no crowd of casters.
- Of the seven variants repeated an hour later, six agreed to within 0.3 ms and one to within 0.6 ms.

**14. There is no check in the game.** The line "Dalaran after 11.12" in LIVE_CHECKS.

## Step 37 — 10.12: the first building of the page (12.25): a hidden window is built when its element is first needed

Occasion: step 36, item 3. One pass of the renderer took about 1.0 s of the 1.4 s tail of the mount: it created elements for all 24.7 thousand widgets, while 234 are visible after the mount. On 09.12 the owner decided to take it on.

**1. What was done.**
- With the option `deferHidden` the renderer does not build a hidden frame until somebody needs its element. It is built by: the first show; a request for the element by the window's owner (`elementFor`); the anchoring of a drawn frame to a hidden one (`measureSibling`, `indexAnchorTargets`); moving an already built frame into one not built (`SetParent`).
- The order of elements on the page is as before. Each frame gets a number when the walk first meets it, and takes that place whenever it is built (`FrameXmlBuildOrder.ts`). The order decides who is on top at an equal z-index, so it was verified separately (item 3).
- The pictures of frames not yet built are requested in advance, in the page's idle time right after the mount (`FrameXmlPictureWarmup.ts`, `FrameXmlIdleWork.ts`). Previously the building of hidden windows itself requested them. Without this 254 pictures out of 1,711 were missing in the first frame of the first opening.
- The option is on only in the world mount (`FrameXmlWorldMount.ts`). The login screen and the page `framexml.html` build everything at once, as before.

**2. Measurement on the test stand** (`.runtime/perf-1219/mount-bench.mjs --mode world`, "before" and "after" back to back; "before" is the code of step 36).

| Measurement | Before | After |
| --- | --- | --- |
| Mount without the game, quiet machine, 4 runs, first pair | 2,421 ms (2,373–2,498) | 1,624 ms (1,584–1,692) |
| The same, second pair | 2,407 ms (2,360–2,413) | 1,677 ms (1,614–1,705) |
| Mount without the game, machine busy with other work, first pair | 3,481 ms (3,454–3,689) | 2,490 ms (2,388–2,504) |
| The same, second pair | 3,836 ms (3,817–3,880) | 2,556 ms (2,116–2,641) |
| Mount with a game frame of 40 ms, machine busy, 2 runs each | 6,830 and 7,107 ms | 5,568 and 6,293 ms |
| Page nodes after the mount | 30,688 | 2,757 |
| Of them frame elements | 24,716 | 1,394 |
| Passes with a rebuild per mount | 6 taking ≈970 ms, the longest ≈860 ms | 6 taking ≈130 ms, the longest ≈57 ms |
| Picture requests per mount | 641 | 153, another 504 in idle time after the mount |

- The quiet pairs were taken before the picture preloading was added. With it, 2 runs each: 2,423 and 2,428 ms → 1,776 and 1,654 ms.
- The loading of Lua and of files did not change: on a quiet machine ≈1.07 s and ≈0.74 s in both variants. The whole gain is in the tail: ≈1.36 s → ≈0.56–0.61 s.
- In step 36 the same code gave 2,827 ms: another day, another state of the machine. Only values within a pair can be compared.
- With a frame of 40 ms the machine was busy with unrelated processes: the Lua loading itself differed by 0.7 s between the two variants (3.2 and 3.9 s). The tail without it: 3.9 s → 2.4 s. It was not repeated on a quiet machine.
- The picture requests in idle time go out within 0.55–1.1 s after the mount (3 runs, machine busy).

**3. What is on the screen.**
- After the mount there are 235 visible elements in both variants, with 0 differences in style, attributes and text. Between two runs of the old code there are 0 as well.
- Order: 3,500 elements of the new page under 755 parents stand in the same order as on the previous one; so do the 19 strata layers.
- The answers of the window checks at mount matched: 56 lines of 56. The window owners requested elements 795 times during the mount (486 frames) and got all of them.
- The state of 58 scroll frames matched.
- 32 windows opened one at a time, the settled picture: 1,741 elements, 0 differences. 141–145 elements have a different order of properties in the inline style with the same values. There are no new Lua errors.
- The first frame of the first opening: 16 elements are now visible at once and used to appear a frame later; for 2 it is the other way around (the top corners of the friends window). Windows that need another frame for pictures: 10 of 32 before, 4 now.
- Picture requests by address: 657 files against 641. 22 are new: files that Lua assigned after the first pass (the NPC gossip icons, the flight map, the item text background). 6 are no longer requested in advance: the first pass saw them and Lua replaced them later (the four corners of the friends window, two pieces of the auction window). The cause is one: the frame's state used to be taken at the first pass of the mount and is now taken after the mount.
- Opening time, the sum over 32 windows, the better of two runs. The pair without preloading: first opening 416 → 395 ms, closing 103 → 64 ms, second opening 274 → 181 ms. The pair with preloading: 544 → 612 ms, 113 → 91 ms, 320 → 292 ms. The longest first opening is the character window, 48 → 56 ms.
- In the browser, on the test stand's page, the interface came up without errors; the spellbook and the character window opened with backgrounds and icons, and the frame elements became 1,747.

**4. Tests.**
- `tests/framexml-defer-hidden.test.mjs`, 5 tests: the same page and the same Lua on the renderer with the option and without it; after each of 15 steps (show, hide, anchoring to a hidden frame, `SetParent` into one not built, `CreateFrame`, a strata layer) what is drawn matches, order included. Separately: what is built and what is not, a request for an element, a move, the counting of picture references.
- `tests/framexml-build-order.test.mjs`, 7 tests: order, picture preloading, idle work.
- `tests/framexml-world-mount-lifecycle.test.mjs`, 1 new one: the world mount turns the option on, and the preloading runs in idle time and is cancelled on unmount.
- The tests were checked by breaking the code: without placement by number 2 tests fail, without moving the built frame 1, without building the hidden anchor target 2.
- The same 72 window and renderer files as in step 36, and two new ones: 511 tests, 509 passed, 2 skipped, as before. The typecheck is clean.
- The client for the run was taken from `F:\OldWow3.3.5` through `CLIENT_DIR`: the folder `F:\Circle`, to which `.env` points, is not on the disk on 10.12, and without a client 212 of these tests are skipped.

**5. Not verified.**
- Live: entering the world and the first opening of windows (LIVE_CHECKS "Mounting the interface live", step 6).
- The game's frame with a light page. Plan item 12.25 asked to check whether a difference of 24 thousand elements changes it; the test stand has no world.
- The mount with a frame of 40 ms on a quiet machine.
- Picture preloading with a busy game frame and over the network. If a window is opened before the preloading has reached it, the background appears after the gateway's response.
- Memory: a frame not built holds references to its pictures, as a hidden element did. Not measured.

## Step 36 — 09.12: scroll frames (3.70): the rule of the first range was read in Wow.exe, all window checks run as one batch

Occasion: in step 35 four window checks were left with a draw on every change, because with the batch five scroll frames ended the mount in a different state. The question was which of the two states is the original's.

**1. What was read in Wow.exe 12340** (Ghidra, read-only).
- The `OnScrollRangeChanged` script is run from one place. The range recalculation (0x0096b4c0) compares both ranges with those the frame stores and runs the script only if at least one has moved. There are no other calls of the launch (0x0096afd0) in the program.
- A new frame stores zeros (constructor 0x0096b2d0). So the original does not report a first zero range to the frame, just as our renderer does not.
- The recalculation runs in the frame's update (0x0096b5a0) after a request: a change of the frame's size (0x0096b210), `SetScrollChild` (0x0096b3a0), `UpdateScrollChildRect` (0x009727b0).
- The engine itself does not hide the bar's thumb: with an empty range it puts the thumb at the start (0x0096c210). Only the stock Lua hides it, in the range handler.
- Result: in the original a frame that has never overflowed stands with its thumb at the start and its arrows disabled. 42 of our frames in this state are the original, not a gap.

**2. What follows from this.** Five frames got their range from our own check during the mount: it showed the window for a moment with an overflowing page. The original has no such step. With the batch these frames stand as they do in the original before the first opening. The four exceptions are removed, and the rule is written down at `FrameXmlDomRenderer.applyScrollFrame`.

**3. What it gave.** Pairs back to back, the median of four warm runs; "before" is the code of step 35.

| Measurement | Step 35 | After |
| --- | --- | --- |
| Mount without the game, first pair | 4,068 ms (3,689–4,193) | 3,488 ms (3,044–4,026) |
| Mount without the game, second pair | 3,687 ms (3,413–4,042) | 2,827 ms (2,805–2,928) |
| Mount with a game frame of 40 ms | 5,652 ms (5,197–6,127) | 4,645 ms (4,638–4,774) |
| Renderer passes per mount | 815 (17 with a rebuild, 742 layout, 56 paint) | 74 (6, 68, 0) |
| Time in passes | 1.79–2.03 s | 1.13–1.19 s |

Of the 1.1 s in passes about 1.0 s is one pass: the first building of the page. This is the next place in the tail (plan item 12.25):
- by the profile, 1,016 ms of the 1,380 ms synchronous tail of the mount are under `FrameXmlDomRenderer.mount`; the next item is the NPC windows, 131 ms;
- the pass creates elements for all 24,718 widgets (30.8 thousand page nodes), while 234 are visible after the mount;
- there is no hot spot: starting picture requests 96 ms (654 requests per mount), `commit` 89, `setAttribute` 63, `placeFrame` 59, `addEventListener` 59, `applyFrame` 54, `syncFrame` 51, `createFrame` 47, reading sizes 41 ms.

**4. What changed on the screen.**
- The state of 58 scroll frames: 53 matched step 35. Five differ, as intended: in hidden windows the range is 0 instead of 25 (the ignore list), 47 («Кто», "Who"), 290 (the dungeon list), 12 (the letter); in the NPC greeting the thumb is visible.
- 32 windows opened one at a time: the settled picture differs by one element out of 1,741. The thumb on the bar of the NPC greeting is now visible with short text too, as on the other bars.
- The answers of the window checks matched byte for byte; 0 Lua errors.
- Tests: the same 72 files, 498 tests, 496 passed, 2 skipped, as before. On the test stand's page in the browser the gossip window is open: the thumb is at the start of the bar and the arrows are disabled.

**5. Not verified.**
- Live: the windows by eye (LIVE_CHECKS "Mounting the interface live").
- The renderer measures the range on every layout pass, while the original does so only after a request. Where this makes a difference was not looked for.

## Step 35 — 09.12: the tail of the mount (12.19): window checks in one drawing pass, fonts before the page is built

Occasion: after step 34 the mount still had a tail without a single frame, the first building of the page and the window checks ("gates"), about 2.5 s.

**Conditions.**
- The same as in step 34: the machine is not quiet (the owner's local model, about one core), the runner `.runtime/perf-1219/mount-bench.mjs --mode world`, headless Chrome, Vite dev, the gateway without a connection to the game.
- "Before / after" pairs taken back to back are compared; warm runs, the median of four. "Before" is the same runner on the sources without this step's changes.
- New in the runner: `--open-windows` opens 32 windows once each (25 stock ones, the on-demand windows and 4 scenes: the "Who" field, a popup question, a tooltip, a loot roll), and writes the picture right after opening and the picture when nothing more arrives on the page; `--after <file.js>` runs code on the page after the mount.

**1. What was found.**
- A window check runs a piece of Lua: show the window, read, hide. Every change inside the piece was announced to the renderer separately, and it reconciled the page after each: 1,339 passes per mount (35 with a rebuild, 1,105 layout, 199 paint).
- The dictionary of widget types (`FrameXmlWidgetTypeSet.has`) copied the dictionary anew and lowercased its every word for each question whose spelling was not in the dictionary: about a fifth of the FrameXML loading (934 → 734 ms in the quiet pair).
- The interface fonts arrived only after the mount: from their registration to the end of the mount the thread is not yielded. A window opened right after the mount was measured with a fallback font: the tabs of the friends window 72.4 / 55.9 / 78.3 / 75.5 / 63.2 pixels instead of 71.2 / 55.9 / 74.1 / 73.3 / 62.1. In the old variant the cold and warm runs differed in 14 frames by more than 3 pixels.

**2. What was done.**
- `frameXmlSilentProbe` (`FrameXmlGameMenuOwner.ts`): while the interval `beginFrameXmlProbeBatching()` is open, the piece of a check goes as one batch of changes and the page is reconciled once. The world mount opens the interval for its synchronous part. Outside the interval the checks run as before.
- Four checks were left as they were (`FRAMEXML_PROBE_PUBLISHES_SCROLL_RANGE`): friends, the dungeon finder, mail, the conversation with an NPC. The reason is in item 4.
- `FrameXmlWidgetTypeSet.has` remembers the answer for a spelling (`FrameXmlTypes.ts`).
- The fonts are requested right after FrameXML is loaded, and the mount waits for them before building the page, for no longer than 2 s (`FrameXmlInterfaceFonts.ts`); the font loader does not request a file twice. How the wait ended is visible in `frameXmlWorld().fonts`.

**3. What it gave.**

| Measurement | Before | After |
| --- | --- | --- |
| Mount without the game, quiet pair | 3,686 ms (3,653–3,730) | 3,044 ms (2,977–3,144) |
| Mount without the game, pair under machine load | 5,506 ms | 4,303 ms |
| Mount with a game frame of 40 ms | 5,756 ms (5,388–5,902) | 5,242 ms (5,157–5,397) |
| FrameXML loading (`loadMs`), quiet pair | 934 ms | 734 ms |
| Renderer passes per mount | 1,339 | 815 |
| Fonts on the page by the first building | 0 of 5 | 5 of 5, in a cold run too |

- Waiting for the fonts: 11–14 ms without the game, 12–98 ms with a frame of 40 ms (up to two frames). All five files arrive before the building.

**4. The four checks with the previous drawing and what they cost.**
- The renderer reports a scroll frame's range to it (`OnScrollRangeChanged`) only when the range differs from the previous one, and the previous one counts as zero. A first measured zero is never reported.
- The stock code hides the thumb only in this handler. So 42 of the 58 scroll frames stand after the mount with a visible thumb at a range of 0.
- For five frames the check overflows the frame for a moment and the intermediate drawing reports the range: the ignore list and "Who" (friends), the dungeon list, the letter, the NPC greeting. With the batch these five stayed in a different state, so the four checks run as before.
- The cost: with these four also in the batch there are 74 passes instead of 815, time in passes 1.45 s instead of 2.28 s, and the tail of the mount after FrameXML loading 1.92 s instead of 2.46 s. It was not turned on in this step: an answer was needed on whether Wow.exe reports the first range to a frame when it is zero (plan item 3.70). The answer and the switch are in step 36.

**5. How it was verified that nothing changed on the screen.**
- The answers of all window checks (57 lines) matched byte for byte.
- After the mount the 235 visible elements matched; one animated opacity differs, and it also differs between two old runs.
- The state of the scroll frames (range, bar, limits, value, thumb, arrows) matched for all 58.
- 32 windows opened one at a time: the settled picture has 1,740 elements, with no differences in contents, text or frames.
- The picture at the first moment: in the bank, the tabard, the stables, the loot and the item text 13 pictures arrive 18–20 ms later than the window (they used to be requested during the mount). The friends window in the new variant shows at once 41 elements that used to arrive later.
- The first opening of 32 windows in total: 440 / 497 / 535 ms before, 402 / 492 / 524 ms after.
- Tests: 72 files of gates, fonts and the renderer, 499 tests, 497 passed, 2 skipped, as before (no module, no companion model); 0 Lua errors in all the test stand's runs.
- The test stand's page in the browser: the interface is up, the friends window is open, no errors.

**6. Not verified.**
- Live: the owner's number and the windows by eye (LIVE_CHECKS "Mounting the interface live").
- The wait for fonts for a player on a slow connection: it is limited to 2 s and runs under the loading screen, but it is not measured.
- The on-demand windows do not come up on the test stand; their checks run as before, outside the interval.

## Step 34 — 09.12: where the 19 s without an interface on entry come from (12.19): the mount paid one game frame for every 8 ms of its work

Occasion: live, the interface appeared after 19 s, while on the test stand the mount took 4.2 s (step 30). The stand did not see the difference because it has no game.

**Conditions.**
- The machine is not quiet: the owner's local model was running (about one core). Runs taken back to back are compared.
- The same runner as in step 30: `.runtime/perf-1219/mount-bench.mjs --mode world`, headless Chrome, Vite dev, the gateway without a connection to the game; run it with Node 22 from `.runtime/node`.
- New: `--frame-load N`: in every animation frame the page is busy for N ms, as the game's own frame is busy on entering the world (drawing and streaming). The runner counts how many frames passed during the mount.
- Warm runs, the median of three or four.

**1. The cause.** The mount took longer by exactly the number of frames multiplied by the cost of a frame.

| Game frame | Mount | Of it `FrameXmlBoot` | Frames per mount |
| --- | --- | --- | --- |
| none | 4.37 s | 1.80 s | 0 |
| 20 ms | 10.6 s | 4.08 s | 278 |
| 40 ms | 17.7 s | 8.25 s | 300 |

- The loader yielded the thread through `setTimeout(0)` after every 8 ms of work, and the browser drew a frame each time: about 280–300 frames per mount.
- In the middle of the mount 27 files of six stock addons (the clock, the combat log, the trainer, professions, the auction house, the guild bank) went one request at a time, and each request waited three frames: the gateway silently dropped the `Blizzard_*` names from the interface bundle because it knew only the addons in the client's folder, while the stock ones lie in the archives.

**2. What was done and what it gave** (game frame 40 ms):

| State | Mount without the game | Mount with a 40 ms frame | Frames | File requests |
| --- | --- | --- | --- | --- |
| as it was | 4.37 s | 17.7 s | 300 | 27 |
| the thread is yielded through `scheduler.yield()` (`GlueLoadScheduler.ts`) | 3.98 s | 10.6 s | 136 | 27 |
| the stock addons of the entry arrive in the bundle (`InterfaceBundle.ts`, `Gateway.ts`, `FrameXmlLodPreload.ts`) | 4.1–5.3 s (noisy) | 5.05 s | 53 | 0 |

- `scheduler.yield()` continues the loading ahead of the queue's other tasks and without the 4 ms delay that the browser adds to nested timers. About 14 frames are drawn in 2 s of loading instead of 200: the world stutters in those seconds, but the interface appears.
- The number without the game after the second change has to be retaken on a quiet machine: the spread is 4.1–5.3 s with a median of 4.5 s.

**3. What is left in the mount.** The tail is the first building of the DOM and the window gates, about 2.5 s without a single frame (step 30, items of 870 and 1,440 ms). By the owner's decision of 09.12 the loading screen on entry waits for the interface, for no longer than 20 s (`src/browser/ui/LoadingInterfaceRule.ts`): the stutter and the world without an interface stay under it. The owner's live number is not taken.

## Step 33 — 06.11: the measurement setup (12.17): atlas anisotropy costs nothing, the baseline is to be taken later

**A/B of "Character texture sharpness" («Чёткость текстур персонажей»)** (`characterAtlasAnisotropy`, R1).
- The `city` scene (Stormwind, 64 units in the frame), P-cores, 1920×919.
- The owner's settings `owner-settings-23.10.json`, in which the setting is on, against a copy with it off (`.runtime/perf-1217/owner-atlas-off.json`). 3 interleaved pairs.
- During the series the owner started Hearthstone. The runner rejected two runs for external load (`valid: false`): "off" of the second pair and "on" of the third.

| Run | On: CPU / GPU, ms | Off: CPU / GPU, ms |
| --- | --- | --- |
| Pair 1 | 13.91 / 7.75 | 13.88 / 7.92 |
| Pair 2 | 13.56 / 7.63 | (rejected) 16.68 / 9.07 |
| Pair 3 | (rejected) 15.23 / 8.35 | 14.40 / 8.04 |

- Valid runs: on, 13.56–13.91 ms CPU and 7.63–7.75 ms GPU; off, 13.88–14.40 ms CPU and 7.92–8.04 ms GPU.
- The difference is smaller than the spread and favors "on" only through noise. On this video card (RTX 5070 Ti) the setting costs neither the CPU nor the video card anything.
- The default value (off, as in `ComparisonProfile`) is left alone.

**The telemetry of catalog §6** is all there; this is marked in the catalog.

**The baseline `bench/baseline-pcores.json`** was retaken later the same day, when Hearthstone was closed (`bench/results/2026-11-06T09-46-05-069Z.json`, `valid: true`, `comparable: true`; the owner's WoW client was open, the external load was below the runner's threshold):

| Scenario | CPU 20.09, ms | CPU 06.11, ms | GPU 20.09 → 06.11, ms |
| --- | --- | --- | --- |
| movement | 7.09 | 3.17 | 1.97 → 1.73 |
| crowd-10 | 0.72 | 0.54 | 0.11 → 0.12 |
| crowd-50 | 7.46 | 3.62 | 0.63 → 0.63 |
| crowd-200 | 30.36 | 19.27 | 2.70 → 2.65 |

The summary has no `assetManifest`, `sourceHashes`, per-frame arrays or process lists.

**Replay fixtures of the formal measurement** (`BenchmarkManifest.ts`).
- They are recorded in the live client.
- There are no points for the interior, water and rain (`coordinates-not-provided`).

## Step 32 — 06.11: the rider in the pose worker (12.13, UNT-6): **accepted**

Occasion: item 12.13. Since step 17 the "rider + mount" pair had been posed on the main thread through `FastPoseState` (`shareable = mount?.skinned === undefined`). There was nothing to measure with: the test stand's crowds had no riders.

**The test stand.**
- `bench/city-riders.json`: the `city` square, but 20 standing NPCs sit on mounts. The mounts are of five skeletons, 2404, 14337, 247, 2736, 14376: horses, a wolf, a ram, a mechanostrider.
- The test stand gives the mount models to the renderer as `creatureDisplays`, like the live client's cache (`BenchScene.ts`, `benchRiderMount`).
- There are 8 riders in the frame (64 admitted units).
- Settings `owner-settings-23.10.json`, P-cores, a quiet machine.

**The cost of the riders before the change**: 2 interleaved pairs of `city` against `city-riders`:

| | CPU | units | visuals | submit | Calls | Worker jobs per frame |
| --- | --- | --- | --- | --- | --- | --- |
| Without riders | 14.38 / 14.05 | 1.35 / 1.31 | 0.98 / 0.97 | 9.71 / 9.40 | 1,162 | 56.4 |
| 8 riders | 15.43 / 15.38 | 1.90 / 1.88 | 1.10 / 1.12 | 10.09 / 10.11 | 1,210 | 48.4 |

The poses of eight "rider + mount" pairs on the main thread cost about 0.56 ms in the unit phase, 70 µs per pair, as the catalog estimated. The rest is the drawing of the mounts and their shadows.

**The change.**
- The rider is posed in the worker. The mount stays on the main thread and, as before, is posed first. Then the rider's step is published.
- `SharedPose.compose` takes the root's world matrix at that moment, and the saddle bone of a flat mount returns its matrix from the mount's pose (`RenderBone` → `writeFastBoneWorld`). The job therefore gets the saddle of this frame.
- The mount does not go into the worker. The rider would then have to wait for the mount's job, and a gain would appear only with a second pass over the units. That is a separate step.

**A/B**: 3 interleaved pairs, "before" through `--variant` with the previous `WorldRenderer3D.ts`:

| Pair | CPU before → after | units | submit | Jobs per frame |
| --- | --- | --- | --- | --- |
| 1 | 16.23 → 15.57 | 2.05 → 1.60 | 10.56 → 10.40 | 48.4 → 56.4 |
| 2 | 15.14 → 14.37 | 1.88 → 1.58 | 9.84 → 9.45 | |
| 3 | 15.27 → 14.24 | 1.86 → 1.60 | 10.02 → 9.32 | |

- The unit phase is −0.26…−0.45 ms in all three pairs. The worker now writes the rider's palette, so submit is smaller too.
- The CPU total, −0.66…−1.03 ms, is inflated by drift: the external load fell from 1.44 to 0.48 cores over the series.
- The page took 50–158 jobs out of ≈76 thousand away from the worker; waiting for the worker is 0.6–1.7 ms per run.

**Checks.**
- `tests/pose-engine.test.mjs`: a rider on the saddle of a flat mount gives the same palette in the worker bit for bit as the flat pose, and as three within 2e-5. The rider has a billboard bone and the mount is moving. The mutation "the rider's step before the mount's" fails on frame 0 (bone 21: 0.986 against 0.698).
- `tests/bench-riders.test.mjs`: who sits mounted and how the mounts reach the renderer.

**Left:** the mount in the worker (a second pass), strafing (the turn of the legs is on three's path), animated doodads (in Stormwind `doodadsPosed` = 5 per frame).

## Step 31 — 06.11: packets and events (12.12): three of the catalog's proposals do not pay off

Occasion: item 12.12 (NET-2, NET-4, UI-14, UI-8). The catalog's estimates were taken on 28–29.09. Since then the P1 wave has reworked a part of the seam.

**NET-4 and UI-14: the arrival of a crowd.**

The test stand `.runtime/perf-1212/arrival-bench.mjs`: Node, the sources through `tools/register-test-sources.mjs`, the real `WorldState`, `WorldStore` and `LiveWorldSeam` over the world from the tests. A round is 100 create blocks of an ordinary NPC. Each block is reported to the store the way `WorldState.applyUpdate` does it: `objectCreated`, `objectMoved` and 27 slots that arrived. Then one `flush`. 200 rounds, the first quarter discarded, 3 runs of each variant.

| Variant | `flush` for 100 units, median | p95 | Events per round |
| --- | --- | --- | --- |
| The store only | 0.12–0.25 ms | 0.31–0.42 ms | 1,300 |
| The store + the seam | 0.17–0.20 ms | 0.41–0.43 ms | 1,300 |

That is 2 µs per unit. The catalog estimated 10–20 µs, that is, 1–2 ms per 100 units. The difference between the variants is within the noise. Both proposals are dropped.

Besides, NET-4 in the form "only `OBJECT_CREATED` for a new object" would break the seam. On `UNIT_DISPLAY_ID` when an object appears the seam updates the portrait: this is how a frame occupied before the unit appeared gets a face. On `UNIT_HEALTH`/`UNIT_POWER` it updates the party and boss frames. On `OBJECT_CREATED` the seam checks only the target, the target's target, the focus and the pet.

**UI-8: polling the seam.**

`bench/framexml-lua-bench.mjs --scenario cooldowns` (`seam.tick` separately), 3 runs of 3,000 ticks each:
- median 0.0064–0.0072 ms;
- p95 0.19–0.21 ms: these are the ticks with the poll, once every 60 ms;
- 0.026 ms on average;
- maximum 1.25–2.16 ms.

The catalog estimated about 0.2 ms for every frame. The P1 slices have already removed the bulk: the signature of cooldowns and of currencies. The remainder is about 0.03 ms per frame. Dropped.

**NET-2: `SMSG_SPELL_GO` inside the packet task** (live on 28.09: 0.35 ms per packet).
- It cannot be measured offline: the test stand plays casts directly in the renderer (`BenchSpellCasts`), bypassing the parsing of packets.
- The renderer in a worker (ARC-2) is off by default, so the visual is still on the main thread.
- A live recording of combat with the line `packets.byOpcode` is needed (LIVE_CHECKS, "Full performance recording").

The item's acceptance ("the worst frame of city-arrival 40.8 → ≤ 20 ms") does not concern packets. The `city-arrival` scenario runs no packets, and its worst frames, by step 20, are texture uploads in `submit` and full garbage collections.

## Step 30 — 06.11: the FrameXML mount after Lua in WASM (12.19)

Occasion: item 12.19, "remeasure the mount". The previous numbers:
- 24.09: a live mount of 49.2 s with a cold cache and 11.3 s with a warm one;
- 28.09: the fixture, 20 s;
- 12.10 (ARC-4, A5): the whole stock interface loads in 1.8 s against 11.2 s on fengari.

**Conditions.**
- The machine is quiet: CPU load 8%, no games or servers of the owner.
- Headless Chrome 1920×919, Vite dev on 5173, the gateway on 8090 just started; no connection to the game.
- The runner `.runtime/perf-1219/mount-bench.mjs`, with the raw data next to it (`corpus.jsonl`, `world-warm.jsonl`, profiles and traces).
- Each run is a new page. The first run in a browser context is cold for the HTTP cache, the others are warm.
- "Corpus": `framexml.html`, the whole stock TOC, a stand-in world, files one by one through `/client/file`; the numbers are the own timings of `FrameXmlBoot`.
- "World": `.runtime/ui-audit/stock-watch.html`, that is, `index.html` over a fake `WorldClient`, then the real `mountFrameXmlVertical({})` as the game calls it: the interface bundle (10.34), the client's addons, the modules' interface. The time is from the call to the return.

**1. There is no growth.**

| What | Files / widgets | Cold | Warm | Lua errors |
| --- | --- | --- | --- | --- |
| Corpus (`framexml.html`) | 264 / 25,168 | 1.95 s | 1.58–1.64 s (4 runs) | 0 |
| World, the whole mount | 220 / 21,069 | 4.57 s | 4.20–4.29 s (4 runs) | 0 |
| …of it `FrameXmlBoot` (scan + plan + load) | | 2.04 s | 1.69–1.79 s | |

The cold world is the first run after the gateway and Vite were started: the browser cache is empty and Vite has not transformed the modules yet. The warm world runs are without a profile or a trace; under the profiler the mount took 4.51–4.54 s, under the trace 3.96–4.01 s.

The corpus is 10% faster than on 12.10 (1.8 s). The item's criterion ("grew by more than 20% → lazy LoD into stage 3") was not triggered.

The gateway assembles the world's cold interface bundle in 252 ms: 304 files, 7.0 MB, 1.05 MB after compression. The mount makes 38 requests to the gateway, 1.06 MB in a cold run and 36 KB in a warm one.

**2. What the 4.5 s of the world mount consist of** (a warm run, a CPU profile with a step of 250 µs):

| Item | ms |
| --- | --- |
| Loading the TOC: XML and Lua of the stock interface (`GlueLoader.walk`) | 1,120 |
| The first building of the DOM (`FrameXmlDomRenderer.mount`) | 870 |
| The gates of the stock windows, a silent show of the window for a probe (`frameXmlSilentProbe`) | 1,440 |
| …NPC windows (`mountFrameXmlNpcWindows`): taxi 344, gossip 90, registrar 43, tabard vendor 31, others ≈100 | 609 |
| …mail / friends / dungeon finder / auction house / guild bank | 330 / 154 / 89 / 78 / 64 |
| Thread idle time (waiting for fetch and frames) | 660 |

- For the first 2.4 s the thread keeps getting free. For the last 2.5 s (the building of the DOM and the gates) it is busy without a break.
- Forced layout recalculations over the whole trace: 1,281 times, 182 ms. Style recalculations: 1,577 times, 127 ms.
- The structural sync pass walks hidden subtrees too (`reparentExistingSubtree` and `markActiveSubtree`): ≈300 ms of self time per mount.

**3. After the mount the windows are cheap.**
- The first opening of the character window, the spellbook, the quest log and the friends window is 22–36 ms per click.
- A structural pass in the game (the first opening of the quest log, creating the rows) is 31 ms.
- The gates cost as much as opening a window: it is the same show, only at world entry.

**4. The live 19 s are not FrameXML.**
- On 02.11 the owner measured: the interface comes up in 19 s per entry on average (`implementation/html-ui-removal.md`, "Measurement in the game").
- Offline the same mount costs 4.0–4.5 s, and FrameXML itself 1.7 s.
- The rest comes from the live environment: the world loads at the same time, the mount waits for the world clock and the player, and the tab runs on E-cores (×1.7).
- This is not measured. The live line `frameXmlWorld().numbers` is needed: LIVE_CHECKS "Mounting the interface live".
- Offline one item stands out: the gates are a third of the mount and half of the unbroken block at the end. Postponing them to the first opening of a window means moving 30–340 ms to that opening. Without a live breakdown of the 19 s it will not be done.

**Not measured.**
- The built page (`dist/web`) and Electron: the fixture lives only under Vite.
- The mount in parallel with the loading of the world.
- The interface idling: on the fixture the pass counters of `frameXmlWorldPerf()` stayed at zero for 10 s. Why was not worked out.

## Step 29 — 25.10: Electron, "no higher than 40 frames": where the milliseconds went

Occasion: "in the Electron app, where the fast cores are supposed to be used, it is also no higher than 40 frames" (the
owner, 25.10). A 144 Hz screen, steps of 72 / 48 / 36 / 28.8 FPS. On the test stand in quiet conditions Stormwind costs
13.9 ms CPU on P-cores.

**Conditions.** The test stand in the real Electron (`bench/run.mjs --browser electron --vsync`; the window opens without
focus through the new key `--inactive` of `electron/main.cjs`), the scenes `bench/city-spells.json` and
`bench/dalaran.json`, the settings `owner-settings-23.10.json`, 1920×919, the world in a worker at the page's pace as in
the client (`--renderbridge worker --page-pace raf`). The runner `.runtime/lane-electronfps/run.mjs`: under the shared GPU
lock, it samples all of Electron's threads every 5 s during a run: the thread's CPU, the share of time at work by cycles
(`QueryThreadCycleTime`), priorities, the mask, the ideal core (`threads.ps1`). **Everything is under load:** the owner was
playing, first GONEfishing (4.3–7 cores), then Deadlock (3.7 cores and the video card); the external load was 4–8 cores
except in the marked runs. 40 runs, `.runtime/lane-electronfps/runs/`.

**1. Cores and priorities are in order.**
- All Electron processes (browser, tab, GPU, utility ones) are on the mask `FFFF`, 16 logical CPUs of the P-cores, class
  AboveNormal.
- The world's render thread has base priority 11, the GPU main thread 11. The games' threads have 8.
- The EcoQoS state cannot be read on Win10 (ERROR_INVALID_PARAMETER). The power plan is "High performance", so throttling
  is off.

**2. The frame rhythm is not to blame.** A separate probe (`.runtime/lane-electronfps/probe/`): a worker draws into an
OffscreenCanvas and keeps the CPU busy for W ms in every frame. A Chromium trace counts the frames delivered to the
compositor.

| W, ms | Worker rAF: drawn = delivered, fps | Limit 1000/W | Chain without rAF: drawn / delivered |
| --- | --- | --- | --- |
| 5 | 144 | 200 (screen 144) | 144 / 144 |
| 9 | 96 | 111 | 106 / 53 |
| 15 | 64 | 67 | 65 / 32 |
| 25 | 39 | 40 | 39 / 20 |

- The worker's rAF delivers a frame even if it was late for its vsync, within the frame window. The loss against 1000/W is
  2–4%.
- On the test stand: FPS = 1000 / (frame CPU + 0.5…0.8 ms).
- On the screen a frame stays for a whole number of periods: 25 ms is 3 or 4 periods (48 or 36 FPS), 40 on average.
- "Draw at once, without rAF" is **rejected**: a frame outside rAF is delivered only at the next BeginFrame. While the
  thread is busy with the next frame the buffer is overwritten, and half the frames are lost (the table).

**3. The frame is limited by the CPU, and the CPU is shared with the game.** The world thread is busy 98.7–99.1% of the time
by cycles. It does not wait for the GPU or the main thread; it computes slowly. The GPU main thread takes 0.44–0.53 of a
core, the second GPU thread 0.2. The page's main thread on the test stand takes 0.08.

| Scene, Electron, worker, vsync | External load, cores | Frame CPU, ms | FPS | Frames on screen for 2 / 3 / 4 / ≥5 periods |
| --- | --- | --- | --- | --- |
| Stormwind (`b5-sw-worker-vsync-final`) | 1.9–2.4 | 19.5 | 49.9 | 25 / 64 / 9 / 2% |
| Stormwind (5 runs, GONEfishing) | 4.3–7.1 | 23.3–26.6 | 36.4–41.8 | 0–4 / 26–54 / 36–54 / 6–19% |
| Stormwind (3 runs, heavy minutes of GONEfishing and Deadlock) | 4.3–7.6 | 27.3–30.6 | 31.8–35.6 | 0 / 4–22 / 50–57 / 21–46% |
| Dalaran (3 runs, Deadlock) | 1.9–6.6 | 46.2–57.3 | 16.9–21.0 | 0 / 0 / 0–5 / 94–100% |
| Dalaran, Chrome in quiet conditions for comparison (`b6-dal-chrome-worker-2`) | 1.0–1.4 | 28.9 | 33.7 | 0 / 6 / 65 / 29% |

The same frame next to a game costs 1.4–2 times more than in quiet conditions. Stormwind: 13.9 ms in quiet conditions
(Chrome, step 27) → 19.5 ms with 2 cores of outside load → 23–31 ms with 4–8 cores. Dalaran: 28.9 → 46–57 ms. This is
exactly "no higher than 40" and "Dalaran 15".

Why it is so expensive is a hypothesis that was not measured: there are 8 P-cores with two logical CPUs each. The game's
threads settle on the same cores as the renderer and share the core (SMT), the cache and the clock with it. Priority does
not help here: it decides only the queue on one logical CPU (item 5 confirms this).

**4. Electron in itself is 11% slower than Chrome.** Alternating pairs, the test stand without vsync, the world in a worker,
the same load:

| Pair | Chrome 154 (headless), ms | Electron 40.9.3 (Chromium 144), ms | Difference |
| --- | --- | --- | --- |
| b2, 1 | 21.38 | 24.07 | +12.6% |
| b2, 2 | 21.16 | 23.34 | +10.3% |
| b6, 1 | 26.1 | 28.9 | +10.7% |
| b6, 2 | 25.0 | 27.7 | +10.8% |

Almost all of the difference is in submitting calls (`submit` 14.7 → 16.2–16.6 ms), with a little in `env` and `visuals`.
Possible causes (they were not separated):
- Chromium is 10 versions older: the WebGL path and V8;
- the Electron build has no V8 pointer compression;
- Chrome ran without a window and Electron with one (a Chrome window would have taken the focus from the owner's game).

The cure is updating Electron (that is a package installation, a decision for the main session); flags did not help here
(item 5).

**5. What was tried and not taken** (pairs under the same load; the noise between rounds is up to ±3 ms, because the game's
scene changes):
- priority High instead of AboveNormal: 24.1 / 24.0 / 23.3 / 29.1 / 29.8 against 25.2 / 26.6 / 23.3 / 23.5 / 30.6 ms, within
  the noise; not turned on.
- one logical CPU per P-core (`--cpu-class fastest-cores`, mask `5555`): 25.9 and 23.8 against 25.2 and 26.6, within the
  noise. The key is kept for measurements.
- a V8 young generation of 64 MB (`--js-flags=--max-semi-space-size=64`): 33.5 and 31.3 against 33.1 and 30.7, worse by
  0.4–0.6.
- the world on the page against the worker (the setting "Where the world is drawn" («Где рисуется мир»)), three rounds:
  24.3 / 29.8 / 30.5 against 23.3 / 23.5 / 30.6 ms. The CPU is the same and the mode has nothing to do with it; the worker
  also keeps the interface smooth.

**6. What was done.**
- The FPS line now shows what a world frame costs: "world 38 FPS · world CPU 25.1 ms · interface 72 FPS · …"
  («мир 38 FPS · ЦП мира 25,1 мс · интерфейс 72 FPS · …»). In page mode it is "40 FPS · world CPU 24.0 ms · …". This is the
  render time from the start to the end of the frame, averaged over half a second. How to read it:
  - 1000 / world FPS is about equal to "world CPU": the frame is limited by the CPU;
  - the frame is noticeably longer than "world CPU": it is waiting for the video card or the screen.
  Files: `ui/FpsCounterText.ts`, `ui/FpsCounter.ts`, `game/Loop.ts`; the test `tests/frame-cpu-line.test.mjs`. To see the
  line in the app, the app has to be rebuilt.
- The Electron test stand no longer takes the focus from the owner's game (`--inactive`) and waits for the window for up to
  60 s; the previous 15 s was sometimes not enough. The keys `--electron-priority` and `--cpu-class fastest-cores` were
  added for A/B.

**Result: where the ~8 ms went.**
- A second game on the same P-cores: ×1.4–2 to the frame, which is +6…+17 ms in Stormwind.
- Electron (with a window) against Chrome (without one): +11%, which is +2.5 ms.
- The frame rhythm: +0.5…0.8 ms.
- Cores and priorities are set correctly.

An estimate, not a measurement: in quiet conditions Electron would give Stormwind ~15.5 ms (13.9 + 11%), about 62 FPS, with
steps of 72 and 48 on the screen.

**What is left:**
- a whole frame in quiet conditions in Electron (there was no quiet today);
- update Electron and remeasure (+11%);
- reduce the number of calls (`lane-batch`), the only thing that lowers the cost of a frame next to a game as well;
- the experiment "the GPU process on all cores, the renderer on P-cores", which frees the P-cores from 0.7 of a core of GPU
  process work; it was not measured;
- a check by the owner: LIVE_CHECKS "Frames in the app".

## Step 28 — 25.10: identical objects in one call (12.10), what it gave and what it did not

Occasion: "merge identical objects into one call" (the owner, 25.10). The branch `lane-batch`, the base is `main`
(`39f2ce2` in the final series). The scenes of step 27: `city-spells`, `dalaran` and their night variants, the owner's
settings, 1920×919.

**1. A census of calls** (`sceneStats.drawCensus`, the new `BenchDrawCensus.ts`, `--trace --diagnostic`): for every call of
the frame, what it is (a WMO room, a doodad and why it is not instanced, an instance, a unit) and how many would be left
after merging.

| Main pass | Stormwind | Dalaran |
| --- | --- | --- |
| total | 816 | 1694 |
| WMO rooms: calls / by (room, material) / by (building, material) | 314 / 273 / 117 | 586 / 586 / 230 |
| doodads with transparent batches (not instanced) | 42 | 268 |
| doodads with emitters (not instanced) | 66 | 193 |
| skeletal doodads (flags, torches) | 77 | 216 |
| units | 108 | 110 |

Shadows: 384 and 341 calls; the program of the shadow pass was redetermined 10 and 6 times per frame (the shared depth
material moved between ordinary, instanced and skeletal casters).

**2. Changes and verdicts** (ABBA series, the runner `.runtime/lane-batch/series.mjs`; the final series is on a quiet
machine, a load of 0.5–2 cores; the intermediate ones are under load, with the owner playing GONEfishing and Deadlock, 4–8
cores, noise ±3 ms):

| Change | Main + shadow calls | Frame CPU | Stills | Result |
| --- | --- | --- | --- | --- |
| Shadows: a caster's groups in one call per depth state | SW 384 → 323, Dal 344 → 284 | the cascade is no cheaper per render (1.83 → 1.85 ms), the frame is no cheaper | byte for byte | **rejected** |
| WMO rooms: runs of one material as one range | SW 850 → 809, Dal unchanged | within the noise | byte for byte | kept |
| Doodads with emitters into instances | SW 809 → 787 | SW page +0.12 ms | control profile: 317 px up to 22 levels | **rejected** |
| Doodads with transparent batches, the opaque part into an instance | SW → 764, Dal 1752 → 1651 | Dal −0.03…−0.24 ms, SW ±0.1 | control: 48 px up to 12 levels (banners) | **rejected** |
| Shadows: a separate depth material per kind of caster | unchanged | SW −0.19 / Dal −0.40 ms (page) | byte for byte | kept |

- Merged calls with the same material cost little. three sorts opaque objects by material, and such calls already go in a
  row, without a change of program, material or uniforms. Removing 61 shadow calls did not make the cascades cheaper. Minus
  86 main-pass calls in Stormwind did not change `submit` (8.97 → 8.98 ms). What is expensive is not the number of calls but
  the changes of materials and programs: 452 and ~270 per frame in Stormwind.
- Instances draw a copy differently from the way it is drawn on its own: the instance matrix and the instance color are
  rounded in a different order. On silhouette edges (MSAA) this is up to 22 levels, on surfaces 1–3 levels. Models that were
  already instanced have long been drawn this way; the new extensions changed the frame of the control profile and gave no
  CPU gain, so they were dropped.
- A separate depth material: at every transition of the shared depth material to a caster of another kind three derives the
  program's parameters again (`getProgram`, ~2 KB of garbage). Now instances, instances with color and skeletal casters have
  their own copies; the frame's state (side, textures, threshold, color mask) is copied before the call. The census: 10 → 0
  and 6 → 0 re-derivations per frame.

**3. Result: the base `39f2ce2` against the branch** (`.runtime/lane-batch/s4/`, a quiet machine, the page 3 rounds, the rest
2; the spread of one side is 0.05–0.7 ms):

| Scene | Frame CPU, ms: before → after | Δ | `submit`, ms | Main + shadow calls | GPU busy, ms |
| --- | --- | --- | --- | --- | --- |
| Stormwind, page | 13.84 → 13.74 | −0.10 | 9.35 → 9.16 | 850 → 809 + 384 | 3.56 → 3.56 |
| Dalaran, page | 25.35 → 24.76 | −0.59 | 18.01 → 17.56 | 1755 → 1752 + 344 | 4.67 → 4.57 |
| Stormwind, worker | 14.27 → 13.69 | −0.58 | 9.67 → 9.36 | 857 → 816 + 384 | 3.59 → 3.52 |
| Dalaran, worker | 25.17 → 24.83 | −0.34 | 17.84 → 17.68 | 1759 + 344 | 4.55 → 4.60 |
| Stormwind, night | 13.93 → 13.65 | −0.28 | 9.43 → 9.17 | 840 → 799 + 460 | 3.51 → 3.47 |
| Dalaran, night | 24.95 → 24.62 | −0.33 | 17.83 → 17.52 | 1748 + 465 | 4.64 → 4.64 |

- On average −0.37 ms, about 2% of the frame. The number of frames > 50 ms is the same.
- Stills (`bench/lookdev.mjs`, the enhanced and control profiles; Stormwind by day, at night and in the Trade District,
  Goldshire by day and at night, Dalaran with `@5804/624/571/648` by day, at night and facing west):
  - the enhanced Stormwind is the same byte for byte;
  - the control Stormwind has 17 pixels of 1 level each, as many as between two runs of the base;
  - Dalaran has 2 pixels, also the same as base against base;
  - Goldshire has running units (poses), the same as base against base.
- The worker against the page: 3 and 5 pixels, the same as for the base.

**What is left** (estimates, not measurements):
- Material changes of the main pass: copies of doodads with a placement's color or light, each with its own material.
  Sorting by program and material and a shared material with the color in an attribute give 0.3–0.6 ms, but the order of
  coplanar surfaces changes: the stills have to be checked.
- Light and fog uniforms in one group (RND-9): 0.2–0.5 ms.
- The environment's two-sided transparent materials derive the program again twice per frame (RND-5c): 4 re-derivations in
  Dalaran, ~0.05 ms.
- Merging WMO rooms with each other by material: 273 → 117 calls in Stormwind, 586 → 230 in Dalaran. But these are calls of
  the same material in a row, and by item 2 they are cheap; the gain is under 0.2 ms for rewriting the geometry of
  buildings. Not to be done.
- New doodad instances (emitters, transparent batches): only if copies in an instance are drawn bit for bit like separate
  ones. Then −100 calls in Dalaran and ~0.2 ms.

## Step 27 — 25.10: Stormwind and Dalaran under full load, 2cd9f02 → cfb12ec → now, three changes

Occasion: "even in Stormwind the limit is 30–40 frames… Dalaran 15 frames with drops and freezes" (the owner, 25.10), and
the question "maybe more of the computation on the video card?".

**Load as in the live game.** The test stand got what it did not have (`bench/run.mjs --city <file>`, `BenchSpellCasts.ts`,
`BenchLoadCensus.ts`):
- `bench/city-spells.json`: the Trade District, 128 units (64 admitted, 16 walking), 8 of which cast 10 spells in rotation
  (Fireball («Огненный шар») and Frostbolt («Ледяная стрела») fly to a neighbor; Renew («Обновление»), Flash Heal («Быстрое
  исцеление»), Arcane Intellect («Чародейский интеллект»), Blessing of Kings («Благословение королей»), Rejuvenation
  («Омоложение»), Consecration («Освящение»), Power Word: Fortitude («Слово силы: Стойкость»), Seal of Righteousness
  («Печать праведности»)): 140 spells in 20 s;
- `bench/dalaran.json`: the same above the square of Dalaran (571, 5804/624/647.8);
- `*-night.json`: the same at night (lamps);
- every result has `load`: main-pass and shadow calls, skeletal and instanced calls, particles and their quads, the number
  of spells; `modelLoadsStarted` is the model loads per measurement.

The owner's settings are `owner-settings-23.10.json` (lighting 2, the enhanced preset, "Object distance" («Дальность
объектов») 150, grass 140/4, living spells), 1920×919. "Now" is `87c2350` (with 6.27 from `lane-spells2`) plus this branch.
The runner is `.runtime/lane-perf2/series.mjs`: the sides alternate (ABBA), and the GPU's 3D engine load is taken from the
Windows counter for the GPU process of the test stand's browser (step 24: the WebGL timer is the duration of the submission,
not the work of the GPU).

**1. A quiet machine, the page, P-cores** (2 rounds, spread of a side ≤ 0.6 ms):

| Scene | 2cd9f02 | cfb12ec | now (before the changes) | Δ to 2cd9f02 |
| --- | --- | --- | --- | --- |
| Stormwind, frame CPU, ms | 12.51 (12.23–12.80) | 13.22 | 13.89 (13.87–13.91) | +1.38 (+11%) |
| Stormwind, GPU busy, ms/frame | 3.0 (23%) | 3.3 (24%) | 3.6 (25%) | +0.6 |
| Stormwind, main + shadow calls | 814 + 384 | 846 + 384 | 850 + 384 | +36 |
| Dalaran, frame CPU, ms | 22.25 (21.64–22.85) | 25.52 | 27.74 (27.58–27.90) | +5.5 (+25%) |
| Dalaran, GPU busy, ms/frame | 4.0 (17%) | 4.6 (17%) | 7.4 (25%; 10.3 in one run) | +3.4 |
| Dalaran, main + shadow calls | 1457 + 299 | 1815 + 344 | 1807 + 343 | +350 |
| Dalaran, frames > 50 ms in 20 s | 1 | 5.5 | 10 | |
| Dalaran, model loads in 20 s | 1888–1956 | 1701–1704 | 1596–1603 | |

Shadows: cascades 0 and 1 are drawn every frame, 1.2 + 0.9 ms in Stormwind and 1.3 + 1.1 ms in Dalaran.

**Verdict: the CPU, not the GPU.** The video card is busy for 17–25% of the frame (3–7 ms); the frame costs 14 ms in
Stormwind and 28 ms in Dalaran on P-cores. At 144 Hz the boundary of two periods is 13.9 ms: Stormwind stands right on it
(frames of 2–3 periods, 48–72 FPS); on E-cores (×1.7, step 23 and `--cpu-class slowest`) it is 23–24 ms, 4 periods, **36 FPS:
this is the owner's "30–40"**. Dalaran is 4 periods (36 FPS) on P-cores and 6–7 periods (20–24 FPS) on E-cores; live there
are more people and spells: **15 FPS**. In the profile (`--trace`) two thirds of the frame are three's per-call path:
`renderBufferDirect` → `setProgram` (uploading uniforms, textures, the VAO), 4.4 ms of 17 in Stormwind and 9.5 of 31 in
Dalaran; the scene traversal `projectObject` 1.3/2.2 ms, shadows 2.8/3.4 ms.

**2. Dalaran's freezes: the model cache went round in circles.** The cache of decoded environment models had 256 places,
while Dalaran with Crystalsong Forest under it is ~1000 models (Stormwind is ~310). A turning camera requests them in halves
a few frames apart, and the halves evicted each other: **~94 model loads per second** (decoding and rebuilding all of a
model's placements), against 6 per second in Stormwind. It was so before 22.10 too, but distance 7.39 increased the coverage.
The fix `6d9c7fe`: 1024 models and 128 MiB. Dalaran, 2 pairs: loads 1600–1950 → **1**; CPU 26.97 → 25.04 ms; frames > 50 ms
7.5 → 3.5 per run; decoded arrays 45 → 60 MB, peak page heap 780 → 727 MB. Stormwind: 130 → 0 loads, CPU 15.37 → 14.67 ms
(one pair).

**3. Whose milliseconds were added** (`--trace --diagnostic` profiles, Stormwind, 2cd9f02 against now, ms/frame with the
trace overhead, 15.3 → 17.1 in total):
- three's path +1.0: `upload` of uniforms +0.42 (materials of buildings and objects have three relief uniforms of 7.47, with
  the texture at every material change), shadows +0.15, `setTexture2D` +0.13;
- `#updateFixtureLights` +0.31 (a walk over all the environment's residents: distance 7.39, lamps 7.36/7.46/7.50);
- the relief switch `ReliefSwitch.value` +0.14: `performance.now()` at every uniform upload;
- `#composeFullscreenGlow` +0.17: 32 calls of `renderer.render` per frame against 23 (lamp spots take 3 passes, 7.50);
- clouds 7.43 +0.05; `#updateEnvironment` +0.16.

**4. Leaves (single settings) one by one** (Stormwind, now, `.runtime/lane-perf2/leaves-sw/`; **under load**: the owner was
playing, external load 5–9 cores, a frame of 23–27 ms, so everything is ×1.8; the cur↔cur2 noise is 3.1 and 0.18 ms in the
two rounds). Δ CPU relative to the mean of cur/cur2:

| Leaf turned off | Δ CPU under load, ms (rounds) | Δ GPU busy, ms | Main + shadow calls |
| --- | --- | --- | --- |
| Scenery shadows | −4.6 (−6.1; −3.1) | −0.35 | 850 + 64 |
| "Object distance" 150 → 100 | −3.7 (−4.9; −2.5) | −0.23 | 792 + 362 |
| Lighting 2 → 1 | −3.1 (−4.4; −1.8) | −0.64 | 847 + 161 |
| Distance 7.39 (shells and houses 1100 → 750 yards, the client's fog) | −2.5 (−3.0; −2.0) | −0.12 | 834 + 384 |
| Far ground 7.44 (minimap detail, the LOD ring) | −1.9 (−2.7; −1.2) | 0 | 843 + 384 |
| Shadow admission 7.41 | −1.6 (−1.8; −1.4) | 0 | 850 + 384 |
| Particles ±scale/2 (6.27 before the fidelity fix) | −1.2 (−3.5; +1.0) | −0.18 | |
| Living spells, relief ×3, rays, volume, spots, far lights, 200% | from −0.8 to +1.5, within the noise | ≤ 0.25 | |

Clearly above the noise in both rounds: scenery shadows, object distance, the lighting level, distance 7.39, far ground 7.44,
shadow admission 7.41. On the GPU no leaf costs more than 0.7 ms. In the profile of a quiet machine the updates of 7.44 and
7.41 cost hundredths of a millisecond; their plus in the series under load has to be remeasured on a quiet machine.

**5. The changes and what they gave.**
- `6d9c7fe`: the model cache (item 2).
- `627f6f7`: once the fade-in has ended `ReliefSwitch` answers 1 without reading the clock (a test checks for 0 clock
  reads).
- `5e76e9e`: every placement stores the answer about its lamps (model, flags, distant source); the lamp pass no longer asks
  the shared cache and does not compute `Math.hypot` every frame.

Together (`.runtime/lane-perf2/final/`, **under load**: the owner was playing, external load 5–9 cores, 2 rounds per scene;
"before" is `ca3ea0b`, "after" is `5e76e9e`):

| Scene | 2cd9f02 (cfb12ec for the worker) | before the changes | after | Δ of the changes |
| --- | --- | --- | --- | --- |
| Stormwind, page, CPU ms | 21.29 | 24.92 | 23.81 | −1.1 (pairs −0.55; −1.67) |
| Dalaran, page, CPU ms / frames > 50 ms | 37.26 / 36 | 44.20 / 91 | 43.46 / 81.5 | −0.7 / −10% |
| Stormwind, worker (as in Electron), CPU ms | 23.47 (cfb12ec) | 24.17 | 23.15 | −1.0, below cfb12ec |
| Dalaran, worker, CPU ms / interval p50 / frames > 50 ms | 44.31 / 47.4 / 153 (cfb12ec) | 45.35 / 49.1 / 178.5 | 42.99 / 43.2 / 72 | −2.4 / −5.9 / **−60%** |
| Stormwind, E-cores (`--cpu-class slowest`), CPU ms / > 50 ms | 27.00 / 5.5 | — | 31.53 / 31.5 | +4.5 to 2cd9f02 |
| Stormwind, default settings, CPU ms | 15.15 | — | 16.81 | +1.7 to 2cd9f02 |

- In a worker the GPU timer works: the timer's events go to the page with the recording of the results.
- Under load everything is about 1.7–1.8 times more expensive: Stormwind on the page is 13.9 ms in quiet conditions against
  23.8 here.
- The difference between "after the changes" and 2cd9f02 is the cost of the features of 22–25.10 (item 4), not code
  regressions: they were made at the owner's request (distance, shadows, lamps, relief).

**6. What can be put on the GPU and what cannot.** The video card is idle for 75–85% of the frame, but the CPU spends its time
not on computations that could be moved but on submitting calls: ~1200 calls in Stormwind and ~2100 in Dalaran at 5–8 µs of
three's path each. Moving the math would give almost nothing:
- particles are computed on the CPU (`#updateEffects` 1.0 ms in Stormwind, 1.5 in Dalaran with spells): a simulation in the
  vertex shader would save up to ~1 ms, but the emitters of Wow.exe (tracks, tails, sorting) would have to be repeated in
  GLSL;
- skinning is already on the GPU (bone textures, their upload is 0.3–0.5 ms);
- culling on the GPU is not available in WebGL2 (there are no compute shaders or indirect calls).

What pays is what **reduces the number of calls**: a raw path with a UBO for static geometry (ARC-1 S2/RND-9, step 24
item 7), instancing of repeated doodads, culling of small shadows in the far cascades.

In Dalaran the GPU is busy for 7–10 ms after 6.27 was merged: the particles became four times larger in area (this is how
Wow.exe draws them). At 144 Hz (6.9 ms) the GPU will become the limit there as soon as the CPU cost halves.

**Where the calls are** (a census of one frame, `sceneStats` of the trace and `load.census`):
- Stormwind, main pass 850:
  - the environment (WMO rooms and doodads): about 530;
  - units: 205 skeletal;
  - instances: 84 calls for 1153 instances;
  - particles: 28;
  - shadows: 384 (cascades 0 and 1 every frame, the far one once in ~2 s, when the frame gives 823).
- Dalaran, main pass 1807:
  - the environment: 1194 calls for 612 materials;
  - the animated environment: 216;
  - units: 110;
  - instances: 42 + 39 with their own light for 40,548 instances;
  - spell visuals 46, effects 16, the horizon ring 9;
  - shadows: 343 (cascades of 100 / 248 / 654 calls).

**What was not measured:**
- the leaves on a quiet machine (only under load, item 4);
- Dalaran at night and the `movement` / `city-arrival` routes after the changes;
- a live recording: there is no freeze recording for today in the "Downloads" folder.

## 25.10 — Dalaran, light in advance (7.51): what the lamps cost

**Conditions.** The branch `lane-dalaran` (`13ceded`) against the same tree with the old name rule (the variant
`.runtime/lane-dalaran/variant-before/`). `bench/lookdev.mjs`, the `movement` scene, a still at the western lamps of Dalaran
(5700, 735, floor z 648), night, the owner's settings (`owner-graphics-22.10.json`), 1280×720, 300 frames after 240, Chrome
headless on P-cores. The scene does not settle (`--allow-unsettled`, see below). The owner was playing in Electron the whole
time: the machine is not quiet, and the spread of one side is up to 1 ms CPU.

| Side | Frame CPU, ms | GPU timer, ms | Forward / screen-space spots |
| --- | --- | --- | --- |
| before (no lamps) | 24.41 · 23.95 | 16.73 · 16.46 | 0 / 0 |
| after | 26.13 · 25.02 | 17.58 · 17.13 | 12 / 20 |
| after, `--forward-lights 0` | 25.31 · 23.16 | 17.03 · 16.17 | 0 / 26 |
| after, `--light-pools off` | 24.63 · 23.88 | 17.40 · 16.66 | 12 / 0 |
| after, without both | 24.99 · 24.21 | 16.78 · 16.73 | 0 / 0 |

The first ABBA series: CPU +1.4 ms, GPU +0.75 ms. The second (ABCCBA by parts) showed no cost: all three sides are
24.2–24.6 ms CPU, within the spread. Result: the cost of the lamps in the frame is no more than ≈1 ms CPU and ≈0.7 ms GPU
where 32 of them are in the frame, and it does not separate from the noise of a busy machine; repeat on a quiet machine. The
lists: sources before building 348 → 436, rebuild 0.5 → 1.1 ms (when a tile or a template arrives), parsing of placements
1.8 → 2.3 ms.

**Along the way (for the performance lane, `.runtime/lane-dalaran/perf-notes.md`).** The Dalaran frame itself at this point is
CPU ≈24 ms, GPU timer ≈16.6 ms, 1443 calls, shadow cascades 97/150/160 calls. The scene does not settle even in 5 minutes:
256 models in the cache (`ENVIRONMENT_MODEL_CACHE_LIMIT`), 238–254 in the queue, 4 in work; within 700 yards the tiles name
1036 different models, and the browser takes models from its HTTP cache again all the time: models are evicted and assembled
again. The analysis and the fix are in step 27 above.

## Step 26 — 23.10: what the day's changes cost (cfb12ec → 1dc29c0), and two fixes

Occasion: "it seems optimization has started to suffer on the web" (the owner, with another game running in parallel).

**Conditions.** Two trees: `cfb12ec` (before) and `1dc29c0` (after), with the branch `lane-perf` on top of it (the fixes).
The runner of step 24 with a root for each side (`series.mjs` + `root`), a guard against games and load, alternating sides.
The series were started after the owner left the game, with a background of 0.5–1.5 cores. The owner's settings are
`owner-graphics-22.10.json` + "Living spell effects" («Живые эффекты заклинаний») (in the enhanced preset since 23.10). The
fingerprints of the sides (assets, browser, configuration, build) matched; only the sources differ. Below is frame CPU in
ms, the mean over the runs, with the spread in parentheses.

| Scene | before | after (1dc29c0) | with the fixes |
| --- | --- | --- | --- |
| city, owner's settings, series 1 (background 0.5–1.5 cores) | 12.31 (12.27–12.35) | 12.88 (12.41–13.42) | 12.83 (12.44–13.09)¹ |
| movement, owner, series 1 | 6.35 | 6.71 | 6.69¹ |
| city, defaults, series 1 | 9.00 | 9.48 | 9.25¹ |
| city, owner, worker, series 1 | 11.94 | 12.63 | 11.95¹ |
| city, owner, series 2 (background 0.5) | 11.54 (11.47–11.67) | — | 11.63 (11.61–11.65) |
| city, defaults, series 2 | 8.12 | — | 8.28 |
| movement, owner, series 2 | 5.85 | — | 5.96 |
| city, owner, worker, series 2 | 11.88 | — | 11.63 |

¹ Only the first fix.

The noise of one side is up to 1 ms in series 1 and 0.2 ms in series 2.

**Whose milliseconds** (`--trace --diagnostic` profiles, city, 2 per side, ms/frame with the trace overhead):

- **A regression: 7.48, `defineCompressedView` in `TextureLoad.ts`.**
  - Each `ModelImageTexture` got its own accessors; V8 does not reduce objects with different pairs of accessors to one
    hidden class, and every model texture became a dictionary, with the setting off as well.
  - Reads of texture fields at every three call slowed down: `refreshUniformsCommon` self 0.28 → 0.47–0.51 ms, plus the
    getters themselves ~0.09.
  - A probe in Node: 19 → 400 ns per texture visit.
  - The fix `2ac8d98`: accessors once on the prototype, values in the instance's fields. After it 0.28–0.31 ms. The test
    checks for fast properties and a common hidden class; before the fix it fails.
- **An expected cost: 7.46, the lamps of Stormwind.**
  - `#updateFixtureLights` in the city 0.29–0.33 → 0.39–0.49 ms: the pass now includes the doodads of buildings' open groups
    and the WMO lamps.
  - Almost the whole addition is `modelFixtureLights`: for the cinematic profile the cache key `\u0002${name}` was assembled
    and hashed anew for every doodad in every frame. 3000 lookups: 0.61 ms against 0.04 ms.
  - The fix `1e285de`: three maps per model, keyed by name. On the `movement` route `visuals` 0.41 → 0.35 ms, that is,
    cheaper than before 23.10.
  - It is turned off by a lighting level below cinematic.
- **An expected cost: 7.43, clouds on the CPU.**
  - `#writeRows` 0.05–0.07 ms/frame in any open scene (the branch's measurement: 0.075).
  - These are the client's clouds; there is no separate setting.
- **6.27, particles.** Nothing on the CPU in the city: `particlesOutside` +0.01, and `writeParticleQuads` did not enter the
  top of the profile. The quads are now ±scale (four times the area), but the GPU load was not measured (see step 24: the
  timer ≠ the work of the GPU). "Living spell effects" cost nothing in the test stand's scenes without spells.
- **7.49, silhouettes.** GPU only, not visible in the timer (the branch's measurement ≈ +0.05 ms at 1080p).
- **7.48, the HD paths with the settings off.** Nothing besides the regression above: the URLs do not change, and the ground
  is reloaded only by changing "Sharp world textures" («Чёткие текстуры мира») or by changing the gloss while they are on.
- **`env` +0.05…0.1 ms** in all series, not attributed. It is absent from the traces; the growth in gathering the pins of WMO
  resources (+0.02–0.05) is within the noise.

**Result.** Before the fixes the city is ~0.5 ms CPU more expensive: ~0.3 are the texture dictionaries, ~0.1 the lamps, ~0.06
the clouds. After the fixes the difference from `cfb12ec` is +0.09…+0.16 ms on the page and −0.25 ms in the worker, that is,
at the level of noise. The cost of the new features is the clouds and the lamps.

**The gateway cache** ("Stamped 0 … visual-models: 0 of 3885 … left to rebuild … 670 unrecoverable"):
- This is not a regeneration at every start.
- All 3885 entries of "another chain" lie under old namespaces (`visual-v12…v23`, `visual-wmo-v14/15`; 3823 of them were built
  from `F:\CircleClean`). The current route hashes `visual-v24`/`visual-wmo-v27`, so nobody asks for them.
- The counters are the same in three starts on 23.10 (≥ 6 h of work, the owner was playing). A requested entry would have been
  deleted, built anew and dropped from the list.
- Models that have an old entry are served from today's entry with the current stamp: 2–14 ms, a repeat the same, the files
  are not touched (8 read-only requests).
- The cost is a restamp pass of 17–25 s in a child process at the start, and disk space.
- Cleaning up the old namespaces is the owner's decision.

Not measured: the GPU load (engine counters) for the particles of 6.27 and the silhouettes of 7.49; scenes with spells
("Living spell effects"); the cold first pass of the clouds (~14 ms, once); a live session.

## Step 25 — 21–22.10: ARC-2, preparing the renderer for a worker (S1–S4b) costs nothing

Slices S1–S4b reworked the connection between the main thread and the renderer:
- `RenderHost` instead of the page's globals;
- the renderer's inputs (`RenderInputs`, `RenderLookups`, the table of unit models) as data instead of functions;
- reading results as one `RenderResults` record;
- portraits as operations, with the canvases belonging to the main thread;
- hits and visual effects by number, without calls to the main thread during `draw`;
- shared modules as the renderer's own instances.

After every slice came the `city` scene on the test stand (the owner's settings, 2–7 pairs, the runner
`.runtime/perf-step24/series.mjs` with a guard against games) and a comparison of stills. The frames matched everywhere (≤ 3
pixels out of 1.76 million, like two original runs between themselves).

In separate slices the CPU wandered from −0.26 to +0.19 ms. This is noise, not a cost, and it was verified in total. The
sources before S1 (`d8115ce`, 52 files as a variant) against the tree after S4b (`fa9ae59`), 3 pairs,
`.runtime/perf-step25/cum/`:
- before: 8.75 / 8.94 / 8.66 ms;
- after: 8.64 / 8.84 / 8.69 ms;
- Δ −0.11 / −0.10 / +0.03, −0.06 ms on average; the frames match.

The conclusion for separate A/Bs: single slices of ±0.2 ms cannot be told apart with 2–4 pairs. A cumulative check is more
reliable.

**Checkpoint A (S5): passed.** The world is transferred through a codec: the main thread encodes the changes of the world into
`FrameInput`, and the decoder maintains a mirror world with stable objects by guid. Inputs and tables travel as differences by
revision. The mode `?renderbridge=loopback` passes this through `structuredClone` in one thread. The city, 2 pairs
(`.runtime/perf-step25/s5/`):

| Criterion | Threshold | Measurement |
| --- | --- | --- |
| Frames of the bridge = direct ones | equal | 0 and 1 pixel |
| Encoding + copying + decoding, ms/frame | ≤ 0.5 | mean 0.115–0.123 (0.04–0.05 + 0.064 + 0.007–0.011), p99 0.33–0.36, max. 0.55–1.1 |
| Message size | record it | 1349 B/frame, of which the world is 1200 B |

Frame CPU: the bridge 8.93 / 8.97 against direct 9.22 / 8.82 ms, that is, within the noise. Without the test stand, in Node:
1500 units give ~0.18 ms and 8.9 KB. The flow of packets was not measured live.

**Checkpoint B (S6a): passed.** The test stand with the renderer in a real worker (`--renderbridge worker`):
- the world and the encoder stay on the page; in the worker, on an OffscreenCanvas, are the decoder, the mirror world, its own
  asset clients and the renderer;
- nested workers (poses, decoding) are started from it; `crossOriginIsolated` is present there too;
- `--load` keeps the page's main thread busy for 8 ms every frame and stops it for 150 ms once every 2 s.

The city, 2 pairs without load and 1 pair with it (`.runtime/perf-step25/s6a/`; the fingerprint differs only because the
worker's build includes its entry point):

| | Page | Worker |
| --- | --- | --- |
| Frame CPU, without load, ms | 8.89 / 8.81 | 8.65 / 8.88 |
| Interval p50 / p95 / p99, without load, ms | 8.98 / 10.66 / 15.84 | 8.97 / 10.47 / 11.80 |
| Under load: interval p50 / p95 / p99 / max., ms | 17.5 / 35.2 / 36.3 / 176.6 | 9.4 / 11.5 / 14.5 / 19.9 |
| Under load: frames > 100 ms | 10 | **0** |
| Under load: FPS | 52 | 104 |
| Stills | — | 4–6 pixels out of 1.76 million (noise) |

The criteria are met: CPU within +5%, 0 frames > 100 ms under load, the frames match.

### 22.10: the owner's live recordings (S8), the city, a minute each

A 60 Hz screen. Without the flag the world FPS equals the page FPS; with the flag the world is counted by the worker's frames
(`checkpoints[].renderWorker`) and the interface by the page's frames. The analysis: `.runtime/perf-step25/live/`.

| | Chrome, page | Chrome, worker | Electron, page | Electron, worker |
| --- | --- | --- | --- | --- |
| World FPS | 55.4 | 50.6 | 54.7 | **55.5** |
| World frame CPU, ms (mean) | — | 14.7 | — | 11.9 |
| Interface FPS | 55.4 | 59.9 | 54.7 | 59.8 |
| Page frame CPU p50 / p95, ms | 11.6 / 20.4 | 1.6 / 3.0 | 12.8 / 21.1 | 1.2 / 2.4 |
| Page frames > 50 / > 100 ms | 17 / 1 | 0 / 0 | 14 / 4 | 1 / 0 |
| Worst 1%, page FPS | 19.1 | 52.0 | 17.4 | 39.1 |

- In Chrome the worker lost 9% of the world FPS: the worker's thread runs on E-cores. Electron pins the process to the P-cores
  (mask FFFF), and the world in the worker is no slower than on the page.
- In worker mode the interface runs exactly at the screen's refresh rate; the main thread's hiccups no longer stop the world.
- The world's own hiccups stay where the renderer is: in the Electron recording with the flag there is a frame of 186 ms
  (`submit.world` 170 ms, the first draw of new resources) at second 9 and one of 67 ms at second 34; an interval > 50 ms
  occurs in 5 windows of 118, 0.5 s each.
- The scenes of the two recordings do not match (the route is live), so the world CPU is compared only roughly.

What is next: the worker by default in Electron (the desktop app and the player's app) after the known gaps are closed: double
downloading of tiles, warming up the assets of the page's clients instead of the worker's clients, the status lines; in the
browser the page stays the default.

## Step 24 — 21.10: what the video card really costs (12.18)

**Conditions.** HEAD `4cf6956` and this step's change to the test stand (`benchStartEpochMs`). The `city` scene, 1920×919, the
owner's settings (`.runtime/perf-step20/owner-settings.json`: lighting 2, the enhanced preset). Chrome 154 headless on
P-cores, RTX 5070 Ti, driver 596.36. Background: the GPU process of the owner's browser ~15%, dwm ~11% (`gpuIdlePercent: 30`
in the plan). No games: the runner `.runtime/perf-step24/series.mjs` waits while any are running. At 14:03Z the owner started
Deadlock, and the runs with it (6.96 ms on the timer) were discarded (`gpu-att/series-gpu-city.with-deadlock.*`).

**1. The WebGL timer does not measure the work of the video card.** `EXT_disjoint_timer_query_webgl2` on ANGLE/D3D11 is the
difference between the timestamps of the start and the end of the frame's commands; it includes the idle time while the video
card waits for the CPU's next commands. A check against the 3D engine load of the GPU process of the test stand's Chrome
(`\GPU Engine(pid_*engtype_3D)\Utilization Percentage`, `gpu-busy-sampler.ps1`, samples cut to the measurement window,
`busy-vs-timer.mjs`), 2 rounds, the rounds matched to within 0.02 ms:

| Side | 3D busy, ms/frame | Timer, ms | Timer / busy | CPU, ms | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| `cur` (the enhanced preset) | 2.65 | 5.22 | 1.97 | 8.75 | 1224 |
| `scale50` (¼ of the pixels) | 2.09 | 4.87 | 2.33 | 8.63 | 1158 |
| `classic` (all leaves off) | 2.07 | 3.61 | 1.74 | 7.20 | 930 |
| `light0` | 1.84 | 3.07 | 1.67 | 6.49 | 872 |

- The real work of the video card in the city is **2.65 ms** with a budget of 6.94 ms at 144 Hz.
- The work proportional to pixels is about 0.75 ms: a quarter of the pixels takes off 0.56 ms.
- All the enhancements together cost the video card 0.58 ms, lighting 2 against 0 costs 0.81 ms.
- The timer is twice the busy time and follows the frame CPU.
- The live 9–14 ms of 27.09 are the same submission duration with a CPU of ~21 ms, not a load on the video card.

**2. vsync does not lower the clock** (hypothesis 12.18 (1) is rejected). `--headed` against `--headed --vsync` (a new key),
2 pairs. Under vsync 100% of the intervals are on the 144 Hz grid. 3D busy 2.76–2.79 against 2.73–2.74 ms, P0 and ~2.45 GHz in
both modes (`nvidia-smi`, `gpu-clock-log.ps1`).

**3. Breakdown by setting leaves** (`gpu-att/`, 17 sides × 2 rounds, the second in reverse order; the only discrepancies are in
`assetHash`: each side has its own set of assets):

| Side | Timer, ms | Δ to `cur` | CPU, ms | Δ CPU | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| `light0` | 3.15 | −2.08 | 6.74 | −1.98 | 872 |
| `classic` | 4.11 | −1.12 | 8.42 | −0.30 | 932 |
| `noSceneryShadows` | 4.45 | −0.79 | 8.02 | −0.70 | 950 |
| `light1` | 4.93 | −0.30 | 8.68 | −0.04 | 1026 |
| `scale75` | 4.97 | −0.26 | 8.59 | −0.13 | 1163 |
| `cur` | 5.23 | 0 | 8.72 | 0 | 1224 |
| the other 11 leaves one by one | 5.43–5.79 | +0.19…+0.56 | 9.22–10.18 | +0.5…+1.5 | 1218–1225 |

The plus on the single leaves is not their cost but the time of the measurement: `cur` stood at the edges of the series and the
leaves in the middle, where the CPU had a background load of 0.5–1.9 cores (`light1`: 9.35 ms at 1.9 cores, 8.01 ms without
load). All the frame's phases were ~10% more expensive in those minutes, and the video card's clocks were steady. The reverse
order removes linear drift, not a hump in the middle. On the timer the cost of a single post-processing leaf (rays, glow,
color correction, scattering, ambient occlusion, fog, water) is below the noise, ≲ 0.3 ms. Only calls move the timer: scenery
shadows (+276 calls) and the lighting level (cascades).

**4. ARC-2: the rhythm of the render worker without load: the unevenness of 09.10 is gone.** The prototype of step 23
(`.runtime/perf-step23/arc2/`), with the runner rebuilt from the current `bench/run.mjs` (`make-run.mjs`). The city, the
owner's settings, without artificial load, 2 rounds (`.runtime/perf-step24/arc2/`, `cadence.mjs`):

| Host | Interval p50 / p95 / p99, ms | Frames ≤ 2 periods of 144 Hz | ≥ 3 periods | CPU p50, ms |
| --- | --- | ---: | ---: | ---: |
| page, without vsync | 9.64–9.68 / 11.5–12.2 / 14.6–14.7 | — | — | 9.3–9.4 |
| worker, without vsync | 9.68–9.70 / 12.2–12.4 / 15.6–15.7 | — | — | 9.4 |
| page, vsync 144 Hz (`--headed --vsync`) | 6.96–7.00 / 13.9 / 14.0–14.2 | 99.4–99.9% | 0.1–0.6% | 8.9–9.6 |
| worker, vsync 144 Hz | 6.99 / 13.9 / 14.2–20.7 | 99.0–99.3% | 0.7–1.0% | 9.1–9.7 |

- Without vsync the worker's p95 is 4% above the page's (the criterion from the step's notes is no worse than +10%); on 09.10
  it was 12.3 → 20.4 ms.
- Under vsync, which is how the owner plays, the worker has ~0.5 percentage points more frames of 3 periods: the remainder of
  the extra tick.
- The blocker recorded on 09.10 before the decision about the rewrite is lifted.
- The rewrite (6–10 weeks, after ARC-6 by the catalog) is the owner's decision (12.14).

**5. RND-3: WMO rooms in one multi-draw through three's `BatchedMesh`: rejected.** The prototype is
`.runtime/perf-step24/rnd3/`: a variant of `WorldRenderer3D.ts` (`make-variant.mjs`, four call points) and a new
`WmoRoomBatches.ts`. The room meshes keep all their logic and leave the main pass for layer 28. The rooms of one placement are
drawn by one `BatchedMesh` per (node, material, attribute layout). The visibility of the instances repeats the visibility of
the rooms every frame. A section of the batch belongs to the room geometry from the cache, so attaching it again when the
camera turns does not grow the buffers. A fresh census of the city's main pass (`--trace --diagnostic`): the environment is
394 calls for 178 materials.

| Side (3 pairs, alternating) | CPU, ms | GPU timer, ms | Calls | Textures |
| --- | --- | --- | ---: | ---: |
| without the variant | 8.83–9.54 | 5.25–5.62 | 1224 | 612 |
| batches, culling by instance | 11.06–11.21 | 7.54–7.71 | 816 | 1127 |
| batches, culling by the whole batch (b) | 9.83–10.77 | 6.13–6.63 | 823 | — |

- The frames of the variant and of the original match: 1 pixel out of 1.76 million, like two original runs between themselves.
- There are a third fewer calls, but the frame is 1.0–1.2 ms more expensive, and with culling by instance 1.9 ms.
- There are ~257 batches (+515 service textures). A batched call of three costs more than several ordinary ones:
  - two textures (matrices and draw numbers) per call;
  - `onBeforeRender` with a walk over the instances and an upload of the number texture every frame;
  - the emulation of `WEBGL_multi_draw` in ANGLE on top of D3D11.
- The trace did not separate these: this is a conclusion, not a measurement.
- Reducing calls is worth doing where a call is cheaper, that is, on the raw path (step 22: raw calls are 5–6 times cheaper
  than three's path), not through `BatchedMesh`. Batching across placements was not tried.

**6. The narrow raw path of shadows (ARC-1 S1 on the current tree): rejected.** The probe of step 22 was moved to the tree
(`.runtime/perf-step24/arc1/make-variant.mjs`): a three-way merge of `CascadedShadows.ts` from the base `ebc72b9`, with 4
conflicts resolved explicitly. Casters whose shadow sways (7.26, `shadowDepthSways` in the variant of `VegetationWind.ts`) stay
on three: the raw program has no `ALPHA_TEST` for the wind. The variant's types are checked (`tsc` 0). The city has 3 pairs,
`world-crowd-64` 2 pairs, the machine is idle:

| Scene | CPU without / with the raw path, ms | Δ mean | Cascade 0, ms/render | Calls | GPU timer, ms |
| --- | --- | ---: | --- | --- | --- |
| city | 8.71 / 8.78 / 9.11 against 8.82 / 8.82 / 8.86 | −0.03 | 0.90–0.94 → 0.77–0.79 | 1222 → 985 | 5.24–5.44 → 4.76–4.81 |
| world-crowd-64 | 5.82 / 5.75 against 5.85 / 5.86 | +0.07 | 0.744 → 0.728–0.743 | 639 → 591 | 4.45–4.53 → 4.35–4.41 |

- The frames match to within the noise of two original runs.
- On 09.10 the same path gave −4.5…−6.9% of frame CPU. Now cascade 0 in the city is only 0.13 ms cheaper, and in the forest by
  0.
- The other casters go to three: trees with wind and unit bodies with slot depth. The gain on the remaining ones is eaten by
  `resetState` after the raw calls.
- The step's criterion (−5% of frame CPU in the city) is not met.

**7. Where the city's frame CPU is now** (the profile `--trace --diagnostic`,
`bench/results/2026-10-21T18-23-46-233Z/city.cpuprofile`, `profile-top.mjs`, sampling every 1 ms; the trace inflates it, 11.3 ms
in total against 8.7 without it):
- three's drawing path (`renderBufferDirect`): 5.1 ms, of which `setProgram` is 3.0, and inside it:
  - the upload of uniforms, `setValue`: 0.92;
  - textures, `setTexture2D`: 0.67;
  - `refreshUniformsCommon`: 0.43;
- `WebGLShadowMap.render`: 1.9 ms;
- the scene traversal `projectObject` 0.84 ms, `updateMatrixWorld` 0.66, `intersectsObject` 0.22;
- a texture is reloaded every frame: `uploadTexture` 0.39 ms, `texSubImage2D` 0.27. Most likely these are the bone textures of
  animated models; not verified.

From this for ARC-3 (flat arrays): the traversal with culling costs about 1 ms on P-cores without the trace. The catalog's
criterion (≥ 1 ms saved) is reachable only if the own updates go away too (`env`+`units`+`visuals`+`evict` ≈ 2.2 ms); that is a
full prototype on the Stormwind tiles, and its result is borderline. The largest lever is the cost of a three call
(`setProgram`). It is removed by our own path with a UBO (ARC-1 S2, RND-9), not by batching.

**Conclusion.** The video card is not the limit in the city: there is a margin of ~4.3 ms to 144 Hz on this card. The limit is
the time the CPU takes to submit the frame, that is, three's path per object (catalog §1). New visual effects cost more through
calls and passes on the CPU, not through pixels. So "GPU, ms" in the test stand and in a live recording is the duration of the
submission, and the engine counters give the cost of the video card. Not measured: players' weak video cards, other scenes
(`movement`, a crowd), a live session with the engine counters.

## Step 23 — 07.10: whose milliseconds are in the city (A/B with one feature turned off)

**Conditions.** HEAD `2be438e` + the uncommitted test stand change of step 22. Chrome 154 headless on P-cores, the settings
`.runtime/perf-step20/owner-settings.json`, the test stand cache of step 22. The machine is idle: no games, gateway/Vite were
not listening; external load 0–1.9 cores. The interrupted series of 06.10 ran under load (`cur` 16.4 ms against 12.0 today)
and is put aside in `.runtime/perf-step22/att-0610-noisy/`.

**Method.** The variants `.runtime/perf-step22/variant-ko-*` each turn off one feature of stages 6–7 (a one-line edit,
`// p0610`). The plans are `plan-att-units.json` (6 sides) and `plan-att-env.json` (11 sides): `city` × 2 rounds, with the
order of the sides reversed in the second round. All 34 runs are valid, and the rounds agree within 1–2%. The MISMATCH in the
log is only `assetHash`: turning a feature off changes the set of loaded assets, as it should.

| Turned off | CPU, ms (Δ to `cur`) | Calls | What it is |
| --- | --- | ---: | --- |
| `cur` (units / env series) | 12.04 / 11.93 | 1739 / 1737 | — |
| `openair` | 9.81 (**−2.12**) | 1585 | 7.03 slice 3: building rooms seen from the street through portals |
| `leash60` | 9.92 (**−2.01**) | 1576 | the same, but the furniture of those rooms at 60 yards instead of 150 |
| `animdood` | 11.18 (−0.75) | 1648 | stage 6: animated doodads |
| `npcattach` | 11.30 (−0.74) | 1695 | 6.01/6.02: NPC attachments |
| `outdoor` | 11.42 (−0.51) | 1695 | 7.03 slice 1: outdoor WMO doodads |
| `placemat` | 11.68 (−0.25) | 1737 | materials of a placement's tint/local light |
| `wmolook`, `sky`, `hyst` | −0.14, −0.11, −0.07 | ≈ | noise |
| `weapons`, `shadowadm`, `combiners`, `set0`, `fixture`, `glow` | −0.00 … +0.14 | ≈ | no contribution |

Almost all of `openair` is the furniture at a distance of 60–150 yards. The diagnostics `--trace --diagnostic` of `cur` against
`leash60` (`.runtime/perf-step22/diag-0710/`): +161 calls, +20 skinned meshes (+239 bones, skeleton updates 102 → 127), +25
effects (candles, torches), +426 hidden environment meshes. The cost is spread out: `mainDraws` +0.53 ms, `matrices` +0.32, the
rest in `submit` +0.41, shadows +0.31, the `env` phase +0.57, `visuals` +0.18. There is no bottleneck; this is the ordinary cost
of an object.

**Checked and rolled back: furniture distance by its size.** Furniture seen from the street was given the same distance by size
as outdoor M2s (`radius × 50`, but no more than 150). The size was taken from the geometry of the first assembled copy of the
model: only static models without particles have a visibility sphere, while the furniture is mostly candles, lamps and signs.
- With a lower bound of 60 yards: `city` 11.61 against 12.4 ms (−6%), −60 calls. But two lamps on the wall disappeared in the
  view `city-0` (330 pixels with a delta of up to 90; `cur↔cur` is 1–3 pixels).
- With a bound of 90 yards the lamps still disappeared: they are farther than 90 yards. The gain disappeared as well: −15
  calls, CPU within the noise.
- Conclusion: visible furniture at this distance is content, not extra work. It must not be cut; the object itself has to
  become cheaper: instancing and multi-draw (12.10), bones in a worker (12.13). Data: `series-sizeleash*.json`,
  `sizeleash-diff/`, `sizeleash90-diff/`.

### P1-01 MEM-1: a measurement of `es2022` against the production `modules` (MEASURED)

The plan `plan-mem1.json`: the side `modules` is `--target modules`, the side `cur` is the default `es2022`; 3 pairs per
scenario, with the order of the sides changing. 18/18 runs are valid, load 0–0.5 core. The summary is `summary-mem1.txt|json`
(`perf-step19/summarize.mjs --pixels`).

| Scenario | `modules` CPU, ms | `es2022` CPU, ms | Δ CPU (by pair) | >30 ms | Pixels against noise |
| --- | ---: | ---: | --- | --- | --- |
| `city` | 13.87 | 12.68 | **−8.5%** (−8.4; −7.6; −9.5) | 49 → 10 | 0–2 against 0–2 |
| `movement` | 5.49 | 4.79 | **−12.8%** (−12.6; −19.1; −5.9) | 5.7 → 3.3 | 84–4134 (delta ≤ 12) against 593–1316 (≤ 12) |
| `world-crowd-64` | 9.35 | 8.08 | **−13.6%** (−13.3; −13.9; −13.5) | 4.7 → 2.7 | 4–148 (≤ 14) against 60–117 (≤ 14) |

- The expectation was −2…−4%. The fact is 3–4 times larger, with the same sign in all nine pairs.
- **Allocations** (`--heap-profile`, MB per frame = samples / frames, `mem1-heap/`):
  - `city`: 1.222 → 1.056 (**−14%**);
  - `movement`: 0.746 → 0.652 (**−13%**).
  - In the `modules` profile `__privateWrapper` gives 0.2–0.3% of the samples. The rest of the difference is the helpers'
    objects and closures and the lost inlining; they were not separated one from another.
- Fingerprints: the sides differ in `bundle-options` and in the `assetHash` of one `movement` round (the loading stream);
  `sourceHash` is equal.
- The slice's tests: `vite-config` 5/5, `dist-target-check` 2/2, `bench-build-options` 3/3.
- The live part (the share of the helpers ≤ 0.2% in recording no. 2) stays with P1-22.

### P1-07 and P1-08 (MEASURED, 07.10, 3 pairs per scenario, `series-p107.json`, `series-p108.json`)

- **P1-07a, freezing the matrices of world textures: NO-GO, rolled back.** CPU by pair, cur against base: city
  +8.9 / −0.9 / +2.1%, movement +4.1 / +14.6 / +0.8%, world-crowd-64 +3.1 / −1.6 / −10.6%: the sign is not the same;
  `BackgroundDownload` was loading the machine. The programs are the same. A note for a retry: three's `updateMatrix()` writes
  −0 into element 1, while `new Matrix3()` holds +0; the frozen matrix went out with the same bits. The test is put aside in
  `.runtime/perf-step22/p107a-nogo/`.
- **P1-07b, a census of uniform arrays: does not reproduce.** Only `directionalShadowMap` (sampler2DShadow[3], type 0x8b62) is
  left on three's setter, and that is RND-10, not this slice; `directionalShadowMatrix` and `wowLocalLight*` are already on our
  setters; there are no vec2/vec3/float/mat3 arrays.
- **P1-07c, BackSide/FrontSide siblings: NO-GO (the default).** The gate c0: in movement there are 16 back passes per frame
  (`Group:environment`, `MeshStandardMaterial`, NormalBlending, depthWrite off, 2 materials), in city and world-crowd-64 there
  are 0. The counter `parameterDerivations.byPass.main` is always 0: the test stand puts the hook on
  `Material.prototype.customProgramCacheKey`, while these materials set the key on the instance.
- **P1-08, wind constants in uniforms: GO.** Two vec4 per material instead of literals in GLSL, one shader for all profiles.
  Programs: city 142 → 113, world-crowd-64 142 → 100 (wind keys 33 → 4 and 47 → 5); movement links ≈ 7 programs per window
  instead of ≈ 38. CPU by pair: movement −6.5 / −11.4 / −8.3% (p99.9 −14%, maximum −27%), world-crowd-64 −1.0 / −5.4 / +2.6%,
  city +1.1 / +1.3 / −0.3% (within the spread of identical builds in this session, ≈ ±5%). Pixels: city 0; world-crowd-64 has
  one texel of grass in the frame (delta 10–25: the GPU compiler's rounding, the constants are no longer literals); movement is
  within the noise by the size of the delta (≤ 3).

### P1-02 NET-22: recording tools (07.10, without the test stand and a browser)

- **P1-02a, `import.meta.env` in the test stand's bundle: done, not measured.** `bench/build.mjs` substitutes Vite's production
  env through esbuild's `define`; `--bench-env dev` is the previous bundle; a run with `dev` is not valid, and the value is in
  `bundle.env`. Checked by a test: `rendererDebugShaderErrors()` gives `false` under `prod` and `true` under `dev`. **Compare
  with results from before 07.10 only with `--bench-env dev`.** The `dev`/`prod` pairs (`city-arrival` × 3, `movement` × 3, one
  `--trace`) are not taken.
- **P1-02c, program fingerprints in `drain()`: done.** Node 22, `mark()` with 32 new programs (a key of 806 characters), the
  median of 200 repeats (MEASURED): `mark` 297–300 µs → 0.7–4.6 µs; `drain` 1 → 218–222 µs. The work moved from
  `render.submit.*`/`render.warm` into `endPerformanceCaptureFrame`, outside `cpuMs`. The parity of the fields with the previous
  `mark` is checked by a test on 200 random sets.
- **P1-02b, hooks installed once: NO-GO, there is no code.** Step 0 is `.runtime/perf-step22/hook-swap-probe.mjs`
  (`hook-swap-probe.json`), Node 22.23 / V8 12.4, 50 cycles of 20,000 calls (MEASURED). The median of the ratio "a batch after
  substitution and restoration / at rest": `Skeleton.prototype.update` 0.998, `renderBufferDirect` 1.000,
  `scene.updateMatrixWorld` 1.004 (the control without substitution 0.986–1.005). The NO-GO threshold is ≤ 1.2. Deoptimization
  after the substitution is **not confirmed**.
  - Along the way (`hook-swap-probe-scene.mjs`, `--allow-natives-syntax`): the first deletion of an own property moves the
    scene into dictionary mode forever (`%HasFastProperties` → `false`). A batch of `updateMatrixWorld` 0.27 → 0.73 ms per 1000
    calls, and the same for a second, untouched scene. This is a one-time generalization of shared code, not the cost of every
    sample: ≈ 0.5 µs per call, one call per frame (COMPUTED on 8 children; in the game there are more children, not measured
    live). It was not fixed.
  - Node is not Chromium 144. The confirmation is recording no. 2: `hookSetupRestoreMs` and `worldSubmission.*`.

### P1-09b … P1-13 and P1-02a (MEASURED, 07.10, strict mode on a quiet machine)

Each series was run twice: under load (the owner was playing, 4–8 cores; cur↔cur in city ≈ 7%, the signs of the pairs
disagreed; not used for verdicts, `series-p1xx.json`) and strictly (0–1 core, cur↔cur: city ≈ 1%, world-crowd-64 ≈ 3%, movement
≈ 4%; `series-p1xxs.json`). Isolation of the variants: `variant-iso-p110`, `variant-before-p111`,
`variant-before-p112-isolated`, `variant-before-p113`, `variant-iso-p109b`; P1-10 could be separated from P1-11 only partly, so
the P1-10 side measures P1-10 + P1-11. Allocations are from `heap-inclusive.mjs` (KB/frame, base → current).

| Slice | CPU by pair (strict) | Allocations | Verdict |
| --- | --- | --- | --- |
| P1-10 (+P1-11) | city +0.2 / −2.4 / −3.5%; wc64 −5.0 / +0.6 / +0.8%; movement +4.7 / +0.6 / −3.8% | `#touchModel` set 13.2 → 0 (city), 5.1 → 0; `collectAttachedWmoGroupResourcePins` 23.7 → 0; `#evictWmoResources` 151.6 → 9.2 | GO by the allocation counter; the gate 10a-2 is met (the remainder `add ← model` 2.21 KB/frame ≥ 1), so 10a-2 is justified, not done |
| P1-11 | city −3.4 / −7.3 / −2.7% (one sign); wc64 −2.7 / +2.0 / −4.0%; movement −2.5 / −7.0 / +0.8% | `commitPins` 111.5 → 1.3; `#pressureIndex` 105.2 → 0.04 (−99.96%) | GO |
| P1-12 | city −1.2 / −4.1 / −1.8% (one sign); wc64 +0.6 / −4.5 / −4.0%; movement +4.4 / +3.2 / +0.8% (≈ +0.1 ms, within the 4% noise) | `#updateWmoGroups` 27.0 → 5.3 (−80% with a threshold of −85%); the whole remainder is `#wmoRoomsFromOpenAir` (7.03, outside the spec): 5.6 → 4.9; the slice's own share 21.4 → 0.35 (−98%) | GO by the meaning of the threshold; literally −80% < −85%. The open air is a candidate for P1-12c |
| P1-13 | city +0.6 / −1.2 / −1.2%; wc64 +0.8 / −2.7 / −3.0%; movement −2.3 / +0.5 / −2.9% | `tileRevision` 7.1 → 0; `#updateTerrain` 10.1 → 0.6 (city), 37.9 → 27.1 (movement); `objectsAround` 2.3 → 0 | GO (more than the spec's estimate) |
| P1-09b | wc64 −1.8 / −1.8 / −1.0% (one sign); city +1.3 / −1.2 / −1.6%; movement −0.7 / −2.5 / +4.7% | units: dictionary mode 100% → 0%, one shape; `#drawUnit` 168 → 164 | GO |

- Pixels in all pairs are at the noise level of cur↔cur and base↔base of the same scene.
- `assetHash` diverged in some rounds of movement (p110 r. 8, p112 r. 5, p109b r. 5, p110s r. 5); it does not change the
  verdicts.
- **P1-02a** (no threshold): prod against dev: city-arrival −1.2 / −1.4 / +1.1%, movement +0.5 / −3.4 / +3.1%; the
  city-arrival trace: `compileCalls` 223 / 44.5 ms against 217 / 36.8 ms, `checkShaderErrors` false/true, as intended; the
  expected saving of 0–20% is not visible in one pair. The MISMATCH "sourceHash differs" in p102a is an artifact: the hash
  includes the bundle's options.
- Not measured: `recomputes/frames` of P1-12 (the test stand has no counter), portal frames (P1-12c is deferred), the
  `env`/`units` phases of P1-09b.

### 08.10: 10a-2, P1-12c, P1-04 (MEASURED, strict)

- **10a-2 (`Terrain.ts`): GO.** Two sets of model demand are replaced with one long-lived map `#modelDemand` (frame·2 + the
  carry bit), with thinning and renumbering. `(native add) ← model`: city 2.40 → 0, movement 0.61 → 0 KB/frame. CPU is neutral:
  city +0.2 / +0.5 / +0.1% (p99.9 −14%), wc64 −1.8 / +0.8 / −1.9%, movement mixed within ≈ 4% of noise.
- **P1-12c: GO.** A memo of the interior portal walk (`WmoPortalMemo.ts`), a second `WmoRangeTable` for rooms seen from the
  street, and the `WmoOcclusion.ts` walk without allocations (an analysis of a Maglev deoptimization). Allocations, KB/frame:
  `#wmoRoomsFromOpenAir` 6.82 → 0.35 (city), 6.64 → 1.53 (movement); `#updateWmoGroups` 7.25 → 0.65 and 7.30 → 2.20. CPU: city
  −0.5 / +1.1 / −0.9 / −0.9% (a repeat, 4 pairs), movement −6.5 / +0.2 / −0.2% (maxCpu −34%). The frames of Gundrak (map 604, 5
  views, 2 rounds, with the interior portal walk working) are equal byte for byte.
- **P1-04:** the recording gets `drawPhases`, a sensor of budget overlap (ARC-5), the columns `netMs`/`frameXmlMs`, `poseWorker`
  and shadows in the checkpoints, and the sub-phases `visuals.rigs/effects/particles` (only while recording); the cost is
  0.29 µs per frame. The `WmoRangeTable` counter: `recomputes/frames` is 0.030 in movement and 0.000 in city (the P1-12
  threshold is ≤ 0.25).
- The full run of 08.10 after the changes: 8589 passed, 22 failed, all from the list of 13.08 (20 files); `wmo-occlusion` is
  repaired.

### 08.10: P1-03 MEM-4, GC diagnostics (MEASURED; a part under AION2 load of 2.4–3.4 cores, marked)

- **03a `--heap-profile=promoted`: ready.** A check of `all` against the previous launch: 0.2–1.2% (threshold ±3%). Surviving to
  the old generation: city 15.95 of 870 KB/frame (**1.7%**, 1.16 MB/s), movement 17.85 of 532 (**3.5%**, 4.15 MB/s). The top of
  the survivors in city: three's `getParameters` 2.79 KB/frame, `Particles.spawn` 2.45 (42% survives), `set` 1.72 (79%),
  `Terrain get stats` 0.62 (95%); in movement: `getParameters` 3.99, `environmentResidentsInRange` 1.83,
  `environmentCandidatesInRange` 1.45. The tables are `.runtime/perf-step22/gc/p103a-*-promoted.txt`.
- **03b analysis of the GC log: the tool is ready (`bench/analyze-gc-log.mjs`), the live session is up to the owner.**
  Corrections to the spec: (1) with `--trace-gc-nvp` V8 prints only an nvp line without a reason; (2) Electron 40 writes
  `Incremental Mark-Compact (reduce)` and `Scavenge (interleaved)`; (3) in the sandbox the Electron renderer prints nothing to
  stdout; (4) the working way without `--no-sandbox` is the `V8.GCTraceGCNVP` events of the startup trace:
  `WoWWebClient.exe --trace-startup=v8,disabled-by-default-v8.gc --trace-startup-format=json --trace-startup-duration=120
  --trace-startup-file=<f>.json` (177 renderer collections with reasons in the packaged app). The test stand, ≈ 20 s: city 41
  scavenges, 0.95 ms, 0.4% of the new space survives, 0 full ones; city-arrival 57 (120 ms in total), 6.5% survives, one full
  one of 10.7 ms; the crowd and movement (under load) 33–42 scavenges, 1–2 full ones of 4.8–8.5 ms. The verdict is "undecided"
  everywhere: survival is far below the threshold of 30%.
- **03c `--max-semi-space-size=64`: NO-GO by the gate** (0.4–7.5% survives with a threshold of 30%). Diagnostic pairs: new space
  32 → 64 MB, scavenges 49 → 25–27, the sum of pauses −12…−24%, the mean pause ×1.37–1.73 (limit ×1.5); just as much survives,
  so full collections are not affected. `main.cjs` was not changed.
- An intermittent failure of the test stand with `--browser electron` ("Electron window did not open the scene", 3 of 4) is an
  old one, since 27.09.

### 08.10: P2-01 — the shadow pass (MEASURED, strict; a part under MHW load, marked and not in the verdicts)

- **d (depth without color): GO, neutral.** The hook `Object3D.prototype.onBeforeShadow/onAfterShadow` sets
  `colorWrite = false` on the depth material only for the duration of the cascades. The first version (substituting
  `renderBufferDirect` every frame) is NO-GO: city +0.54 ms (`p201d1-nogo/`). CPU: city −1.5 / −0.6 / +1.7%, wc64
  −3.4 / +0.5 / −6.0%, movement −2.7 / −0.9 / −2.3%; GPU ±0.08 ms; the lookdev stills (noon, golden hour, sunset) are 0 pixels.
- **a (a flat list of casters, a synthetic root): GO.** The census against three's traversal: missing = extra = 0 in all scenes
  and cascades; there are as many shadow calls (city 534 = 534). `partsMs.shadowOther`: city 1.47 → 0.86 ms (−42%), wc64
  1.30 → 0.93 (−29%), movement 0.55 → 0.41 (−25%); re-derivations of the shadow pass's programs in city 40 → 16. CPU: city
  −2.6 / −9.5 / −4.8% and movement −5.9 / −3.5 / −10.4% (one sign), wc64 −3.5 / −2.6 / +8.1% (a hitch). Review, fixed: legacy
  models without WVM, where the node is the mesh itself, cast a shadow outside admission again (visibility for the duration of
  the pass); the metric `shadowOnlyCasters` is renamed to `shadowOnlyOwners` (its meaning changed).
- **b (culling the casters of cascade 1): NO-GO:** wc64 −0.75% with a threshold of −15% (`p201b-nogo/`).
- **c1 (shadow buckets of instances): NO-GO by pixels:** 904 pixels of grass in movement-1 (Δ ≤ 19) with cur↔cur 0; CPU of
  wc64/movement ≈ −7%. The spec requires bitwise equality for c1; if the owner agrees to a threshold rule (as for c2) it can be
  brought back (`p201c1-nogo/`).
- **c2: not started:** 46 calls per frame with an entry threshold of 60.

### 09.10: P2-02a — scenery shadow flags by events (MEASURED; the machine is idle, no games)

- **Step 0 (the variant `variant-p202-probe`, a timer around the walk).** The full walk `#syncSceneryShadows` once per 30 light
  updates: city 1.62 ms on average (up to 2.55; 1364 placements, 40 buckets), movement 0.50 ms (up to 1.48). The catalog's
  estimate was 0.3–0.8 ms.
- **The change.** The flags are set where scenery enters the scene: a placement is built, a tree has finished growing or was
  hidden before it finished, an instance bucket is created, a WMO room is attached (`SceneryShadowFlags.ts`, the helpers
  `#sceneryShadowsForPlacement` / `#sceneryShadowsForInstance` / `#syncWmoRoomShadow`). The full walk happens only on a
  transition (`force`; turning the leaf or a room's light off is immediate, turning it on follows the rhythm of 30, as before).
  Terrain, the horizon and grass stay on the rhythm. The far cascade learns about scenery from a digest and a count of owners
  (only a net change, like the previous digest); rooms that leave take their proxy off the caster list at once.
- **Verification (the variants `variant-p202-audit`, `-audit2`).** Every 30 updates there is a dry run of the previous walk
  against the flags set by events: city, movement, world-crowd-64, city-arrival, ≈454 thousand meshes, ≈15 thousand rooms, 0
  differences (flags, the far cascade's layer, the caster list, membership in the far one); on the code after the review: city,
  movement, world-crowd-64, 0 differences. Growing trees are excluded by design (their flags are set at the start, when growth
  ends and when they are hidden).
- **A/B (`p202a/`, 4 pairs of movement, 3 pairs of city, alternating; `phase.mjs`, `summarize.mjs`).** The mean CPU does not
  change (movement −0.3 / +3.8 / +0.2 / −5.2%, city +1.1 / +1.9 / −1.1%, within the noise: 1.6 ms once per 30 frames is
  0.05 ms/frame). The direct indicator is the excess of CPU in the worst phase of the frame mod 30 over the median of the phases:
  **city 2.11 → 1.00 ms (3/3 pairs), movement 0.97 → 0.79 ms**; the final code after the review gives city 0.72 / 1.02 ms. The
  remainder of ≈1 ms once per 30 frames is the far cascade on its interval (P2-02b) and the eviction of warm placements. p99.9
  and max in city are noisy (two "after" runs went while the reviewer was working; a quiet repeat gives 17.5 / 18.1 ms against
  17.4–17.9 / 18.1–19.3 "before"). Verdict: **GO**.
- **Review (one, adversarial).** There are no correctness errors. Fixed by risk: a tree hidden before it finished growing casts
  the shadow of its current size; turning the leaf on waits for the rhythm again (flicker at a building's threshold does not
  multiply the walks); the far cascade is redrawn only on a net change; the proxy of a room that left is removed at once; the
  contract of `SHADOW_CASTER_PRUNE_FRAMES` in `ShadowCasterList.ts` is rewritten. Tests: `scenery-shadow-flags` 9/9 (mutations of
  the thresholds, the transition condition and the growth hook are caught), `shadow-caster-writers` 2/2, `cinematic-post` 22/22,
  `cascaded-shadows` 10/10, `shadow-caster-list` 6/6, `lighting-quality` 10/10.
- **Picture.** The settled frame is the same (the flag verification). The difference is in time: the shadow of a new placement
  appears in the frame it is attached, not within ≤ 30 frames; a growing tree of medium size starts casting a shadow once it has
  grown (12–45 frames), not at a random 30th frame. It was not looked at live.

### 09.10: P2-02b — the far cascade: telemetry, a digest by content, a 2 s safety interval (MEASURED)

- **Stage 1: telemetry.** `CascadedShadows.stats`: cumulative `cpuMsTotal`, `cpuMsMax`, `drawCallsTotal` per cascade;
  `farReasons`, why the far one was redrawn (`dirty`, `extent`, `offset`, `sun`, `interval`; one reason per render, counted at
  the moment of the render). The test stand: `shadowCascadesAtStart`/`shadowCascades` in the result, `shadowCascadeSummary`
  (`bench/metrics.mjs`) and a line in the output of `run.mjs`; the live recording: the same fields in a checkpoint (optional),
  and `live-periods.mjs` gives ms per render and the reasons. There is no `signature` field (see below).
- **What the telemetry found (it was so before P2-02 too).** The far cascade was redrawn almost every 30 frames because of
  `dirty`, not on the interval: city 48 of 59 in 20 s with a motionless scene, wc64 70 of 98. The digest of far casters went by
  object id: instance buckets are recreated when admission moves a model across `INSTANCE_MINIMUM` (the camera's flight around),
  and WMO rooms get new meshes and proxies when they are attached again. The probe `variant-p202b-churn`: 44 of 46 checks in
  city are bucket rebuilds.
- **Stage 2 (different from the spec).** A signature from the caster list was not made: it jitters on the same buckets
  (instance ↔ separate nodes). Done:
  - the render digest is by content: a placement by node id, buckets are not owners (their placements are already counted), a
    room by building and group index; the comparison is with a snapshot at the moment of the far render
    (`setFarRenderListener`), not with the previous check;
  - the "far" rule for an instanced copy goes by the model's unscaled radius, like its bucket's: admission no longer changes the
    contents of the far map (visible copies used to be drawn by the bucket under one rule and invisible ones by the node under
    another);
  - the mark `#sceneryFarDirty` for what digests do not see: a tree already in the far set that finishes growing, and a tree
    hidden before it finished; repairing a terrain tile in place calls `invalidateFar` itself; a room held until warm-up enters
    the far set when it is shown;
  - the safety interval is 2,000 ms by the clock on top of the previous 30/45 frames (`SHADOW_FAR_IDLE_REFRESH_MS`); if a far
    doodad rigged with a skeleton (sails, a windmill) is posed in the frame, the frame interval stays (`setFarAnimated`, by the
    posing list `#poseDoodads`).
  Stages 3 (postponement) and 4 (a back map) are not needed: the far render is 0.8–1.0 ms, and the threshold of stage 4 is p95
  ≥ 1.5 ms.
- **A/B (`p202b/`, 3 pairs each of movement, city, wc64; "before" is `variant-before-p202b`, the state of P2-02a; then 2 runs
  each of the final code after the review, the lines `final2`).** Far renders: city 177 → 99–105/min, wc64 291 → 198–210/min,
  movement ≈ 540 → 480/min (streaming: new scenery at every check). The spike in the worst phase mod 30: **city 0.88 → 0.42 ms,
  wc64 1.20 → 0.76 ms** (both sides, in all runs), movement 0.44 → 0.68 ms (noise: "before" is 0.22–0.72). The mean CPU is within
  the noise. Before the review fixes it was city 54/min and 0.32 ms: the difference comes from posed far rigs (the frame
  interval) and the digest against the snapshot of the render. Verdict: **GO** (city, wc64), movement is neutral.
- **Review (one, adversarial).** There are no crash errors; two regressions of the slice itself are fixed (the "far" rule
  differing between a scaled copy and its bucket; a comparison with the previous check instead of what was drawn), and the
  previous blind spots, which the 2 s safety interval would have stretched, are closed by marks (above). The item "interior
  doodads" (gate 1, drawn only within admission) is deliberately left to the safety interval: a mark by their admission redrew
  the far one on 53 of 53 checks in city, while their shadow falls inside the building, where interior surfaces do not receive
  the sun map. Tests: `scenery-shadow-flags` 12/12, `cascaded-shadows` 10/10 (the mutations without the clock and without the rig
  exception are caught), `wmo-range-table` 10/10, `performance-capture-shaders` 6/6, `live-periods` 11/11. The full run
  (P2-02a+b): 8651 pass / 1 fail (a text test of the order of clearing the holds, `unit-warm-hold`; the line was moved, the file
  is 19/19) / 34 skip / 1 TODO; before that 8 failures of stub fixtures and line adjacency, fixed, their files are green.
- **Picture (lookdev, HEAD against the final code).** city at noon and golden hour: 0 pixels; city at sunset: 53 pixels (Δ ≤ 3),
  movement at noon and sunset: 0.06 / 0.04% (Δ ≤ 2), all in the strip of sky; a repeat of the final code against itself gives the
  same sky differences (up to 0.05%, Δ ≤ 5). The remaining lag of up to 2 s: the shadows of interior doodads in the far map and
  copies whose program is warming up (`#visualWarmHold`). It was not looked at live.

### 09.10: P2-03a — a unit's body in one call per pass: the slot material (MEASURED)

- **The ceiling before the work (`variant-p203-ceiling`: the body is one group with the material of the first pass, the picture is
  wrong).** CPU world-crowd-64 −7.2 / −6.3%, city −12% (one pair; the second run was rejected by the load guard): above the
  slice's threshold of 3%, so the slice is justified even with the cost of the slot shader.
- **Census G1 (`variant-p203-census`, real assemblies of the test stand).** Body groups: city 74 → 23 (31%, 17 appearances, 15 of
  them with slot depth), world-crowd-64 3 → 1 (appearance 49, `S T S`); 0 vertex conflicts; night elves `S T S !S !S` → 3 (the
  glowing eyes do not fold). G1 is passed (≤ 40%, crowd ≤ 34%). It agrees with the spec's table (the city 89 → 23 on the tree of
  29.09; the base is now 74 after change 12 of step 21).
- **Done (the level `merged`, `UNIT_SLOT_FOLD`).** `SlotMaterial.ts`: a shader step (the attribute `wvmSlot`, a `flat` varying;
  all samplers are sampled in uniform control flow and the slot picks its own; the slot's tint is multiplied where `color`/`opacity`
  were; the alpha-key threshold is `alphaTest × keyed[slot]`; with mixed sides there is a `discard` of the back faces of
  single-sided slots under `DOUBLE_SIDED` and of all under `FLIP_SIDED`), and its own `MeshDepthMaterial` for carriers with a keyed
  slot or mixed sides (`customDepthMaterial` on the mesh). `ModelBuild.ts`: `slotFacts` (only a pass of "one texture × a static
  tint" folds: lit, opaque/alpha-key, depth, UV0 without a transform, without a second stage and a combiner step, motionless
  tracks, visible at rest, without a layer on top), `planSlotFolds`, `guardSlotFolds` (slot depth only for the sole carrier and
  without unfolded shadow casters), `concatDrawIndices`; the level `coalesce` (equal adjacent two-sided passes) is turned on by the
  same switch. The appearance/stealth copies of a two-sided carrier are drawn in one pass (`forceSinglePass`), so that the order in
  which faces overlap stays as authored. The depth warm-up takes `customDepthMaterial`; portraits see late slot textures; the
  resource accounting sees `wvmMap1..3`.
- **A/B (`p203/`, "off" = `variant-p203-off`).** The series: world-crowd-64 −5.8 / −5.4 / −4.2%, city −5.6 / −6.9 / −5.2 / −4.5%,
  movement −3.5 / −3.7% (the sign holds in all pairs); GPU city 6.20 → 5.72 ms, the crowd 4.46 → 4.41. The final code after the
  review (2 runs each): the crowd 6.49 / 6.52 → 6.01 / 6.13 ms (−6.0…−7.4%), the city 10.90 / 11.05 → 10.01 / 10.03 ms
  (−8.2…−9.2%), GPU city 6.22 → 5.61 ms. `city-arrival --trace`: 0 linkings inside the render on both sides; first draws of new
  programs 16 against 5 (slot variants and their copies), all ≤ 0.43 ms. The spec's acceptance is met (CPU ≤ −3% with the sign in
  all pairs, GPU no worse). Verdict: **GO**.
- **Picture (lookdev city: close, sunset, crowd; the owner's profile and the control with lighting quality 0).** The bodies match
  byte for byte except one pixel with Δ = 1 (probably a different grouping of multiplications in the shader); the other
  differences (≤ 0.2%, Δ ≤ 2) are a tree crown in the wind, and they exist between two "off" runs too. Transitional frames
  (appearance, stealth, ghost) were not looked at offline: the order in which back faces overlap inside a two-sided pass in the
  copies is assumption D13 (the default is "accept").
- **Review (one, adversarial).** The settled picture matches on all tracks. Fixed: the copies of a two-sided carrier go in one
  pass (otherwise all the back faces of the hair and the cloak lay under the translucent body for the whole time of stealth); slot
  depth for a mount without a rig and for other `Mesh`es from the assembly (`applySlotDepth`); the guard rule does not allow a
  second carrier next to slot depth; "caster" in the rule is the same predicate as in the shadow policy (an unknown blend mode is
  opaque); the depth of a carrier without keyed slots samples one texture (fewer warm-up variants); a carrier registered without a
  mesh warms up its own depth. The test `slot-material` 11/11 (the mutations: a layered pass, the `FLIP_SIDED` branch, the sign in
  the depth, `forceSinglePass`, the guard rule are caught); `model-batch-coalescing`, `program-warmup*`, `portraits`,
  `spawn-fade-materials`, `unit-warm-hold`, `resource-accounting-textures` are green. The full run after P2-03a and P2-03b: 8668
  pass / 0 fail / 34 skip / 1 TODO (before that 8 failures of fixtures that lacked an `applySlotDepth` stub; fixed).

### 09.10: P2-03b-1 — shared vertex buffers for the appearances of one model (MEASURED)

- **Done.** `SharedModelBuffers.ts`: the vertex attributes (`position`, `normal`, `uv`, `uv1`, and the skinning pair lazily) are
  created once per decoded model; the assemblies in `#builtUnits` take them from the store and own only the index and `wvmSlot`.
  Release is as before: `disposeEvictedBuiltModels` takes off a dying wrapper the identities that a live assembly holds; on a reset
  of the caches there is a new store. Spells, laboratories, glue and doodads are unchanged (P2-03b-2 is not done, by the spec).
- **Checked by a test.** `shared-model-buffers` 5/5: two appearances have the same attribute objects and each its own index;
  evicting one leaves the attributes with the other, and the last one leaves with them; `knownBufferBytes` counts a shared
  attribute once (the difference is exactly the size of the model's vertices; for HumanMale ≈ 0.95 MiB per extra appearance).
- **A/B (`variant-p203b-noshare`).** `city-arrival`: CPU −1.5 / −0.4%, frames > 30 ms 16 → 14, 18 → 16; city is one pair (−7%, the
  "before" side looks like an outlier, no conclusion is drawn). The test stand did not count the number of `bufferData` calls
  (there is no counter). Verdict: **GO** as a saving of memory and uploads, CPU is neutral.

### 09.10: P2-07 — instance buckets without needless rebuilds (MEASURED)

- **The profile before (city, `--trace`).** `#updateEnvironment` ≈ 1.0 s per 20 s of measurement; of it `#updateInstances` 0.39 s
  (`#showAsPlain` 0.16, `setMatrixAt` 0.08, `computeBoundingSphere` 0.03) and `selectEnvironmentAdmission` 0.27 s. The bucket
  rebuild runs on every admission flip (a turn of the camera) and rewrites all the buckets.
- **Done (less than in the spec: without `seq`, without parking, without `addUpdateRange`).** (1) A bucket that has the same copies
  in the same order as at its previous rebuild is skipped: the matrices, colors, light and sphere would be the same (placements do
  not move, the tint and the light come from the record), and the copies are already hidden; buckets on a warm-up hold are not
  skipped. (2) `#showAsPlain` registers the warm-up and the hold only when a copy moves to ordinary drawing (the flag is reset
  wherever the copy is hidden again: entry into a bucket, the end of a hold, loss of admission). The texts that
  `program-warmup-instance-hold` reads are kept.
- **A/B (`p207/`, "before" is `variant-before-p207`).** `phasesMs.env`: city 1.11 → 1.00 ms (1.10 / 1.11 / 1.12 →
  1.01 / 1.00 / 1.00), world-crowd-64 0.94 → 0.80, movement 0.50 → 0.46; CPU city −1.8 / −1.3 / −2.2% (the sign holds in all
  pairs), world-crowd-64 +0.8 / −4.4%, movement −2.3 / +2.7%; `submit` is no worse. Verdict: **GO** (class P: the sign in all city
  pairs and a secondary gain in `env`).
- **Tests.** `program-warmup-instance-hold` 3/3, `scenery-build-budget`, `environment-visibility-admission`,
  `environment-membership-cache` are green. There is no separate differential test of the buckets (the skip happens only when the
  contents are equal, so the contents are the same byte for byte by construction).

### 09.10: P2-04c separately (one admission pass with the previous allocations): NO-GO

- A trial: `selectEnvironmentAdmission` takes 0.27 s per 20 s in city, of which ≈ 0.11 s is the closure `eligible` (the level's
  class is asked 4 times for every candidate). The change "one pass, distribution by level" (the same selections, a test on 200
  scenes): `phasesMs.env` city 0.955 → 0.915 ms in all three pairs, but CPU 0.2 / 0.4 / −0.5%, world-crowd-64 −1.7 / +1.3%
  (`p204c/`). It does not pass by class P; the garbage of admission is ≈ 35 KB/frame (`--heap-profile`: `stableBoundedTopKWhere`
  30 MB + `selectEnvironmentAdmission` 29 MB + the closure 9 MB over 1960 frames), so the spec's threshold of −60 KB/frame is
  unreachable even for the full version. The change is rolled back; it continues together with P2-06a below.

### 09.10: P2-04c + P2-06a — admission without allocations and membership by run marks (MEASURED)

- **Done.** `admitEnvironmentInto`: one pass, the level's class once per candidate, one reusable heap per level (`BoundedTopK` in
  `RenderAdmission.ts`, the same semantics as `stableBoundedTopKWhere`), the result in one of two alternating arrays (a new identity
  for every run), the sphere a field of the renderer instead of a closure. `selectEnvironmentAdmission` stayed as the reference
  (also for `selectEnvironment`). Membership in a new run is the mark `drawnRun` on the record instead of a `Set` of ids for every
  run; the membership loop is `forEach` instead of an iterator over entries (which produced an array `[id, record]` for each of the
  ≈ 2,800 entries every frame, the larger part of the pass's own allocations).
- **Garbage (`--heap-profile`, city, ≈ 1,900 frames).** `#updateEnvironment` as a whole 217.5 → 104 MB (≈ −58 KB/frame; its own
  93.5 → 15.9 MB), the whole measurement 1,262 → 1,163 MB (−7.8%).
- **A/B (`p206/`).** Series 1 (before `forEach`): city −3.7 / −4.4 / −1.7% (the sign holds in all pairs), `env` 0.99 → 0.81 ms,
  world-crowd-64 −1.4 / −1.2%, movement +2.1 / −4.5%. The final code: city −3.0 / −1.3 / +3.0% (the third pair is an outlier of
  the "before" side, 9.66 ms), world-crowd-64 −3.4 / −2.5%, movement +1.3 / −1.8%. `forEach` against `for…of` directly: CPU
  +4.1 / −2.3 / −0.8%, `env` 0.849 / 0.853: indistinguishable, `forEach` is kept for the garbage. Verdict: **GO** (class P: the
  sign in all pairs of city and the crowd in series 1, garbage −7.8%).
- **Tests.** The new `environment-admission-single-pass` 2/2 (200 scenes against the reference; `BoundedTopK` against
  `stableBoundedTopKWhere` on 300 rounds; the mutation "an equal score evicts" is caught); `environment-membership-cache` 4/4 is
  rewritten (marks, alternating buffers, an odd frame without a run); `environment-visibility-admission` 13/13 is updated (the
  anchor `admitEnvironmentInto(`, the sphere is a field); `scenery-build-budget`, `camera-turn-streaming`,
  `terrain-indoor-visual-regression` are green.

### 09.10: RND-12 — the scene's matrix traversal without frozen placements (MEASURED)

- **The cause (the census `variant-rnd12-census`).** In three r185 `Object3D.updateMatrixWorld` recursively walks all children
  regardless of the flags (`matrixWorldAutoUpdate = false` only forbids an object to write its own matrix), and the scene reassembles
  its matrix every frame, so the traversal arrives forced. The environment's frozen placements were visited every frame together with
  all their meshes: ≈ 3,800 calls per frame in city, of which 2,888 are the group `environment` (1,300 frozen groups and 1,300 frozen
  meshes, 135 WMO rooms with live matrices, 114 of their shadow proxies). In the city profile `updateMatrixWorld` is ≈ 7.9% (the
  catalog estimated RND-12 at 0.05–0.2 ms).
- **Done.** `StaticSceneryGroup.ts`: the environment group does not descend into a child that maintains neither its local nor its
  world matrix and is not waiting for an update, provided the group's own world matrix has not moved; the other children get three's
  previous traversal. A room of a static building is frozen when attached (`updateMatrixWorld(true)` and both flags); rooms of a
  transport stay live. After the change: 854 calls per frame, 40 of them in the environment.
- **A/B (`rnd12/`, "before" is `variant-before-rnd12`).** CPU city −5.4 / −8.8 / −4.3% (9.89 → 9.28 ms), world-crowd-64
  −4.5 / −2.7%, movement −4.4 / −1.9% (the sign holds in all pairs); `submit` city 7.42 → 6.89 ms. Lookdev stills: city at noon and
  golden hour 0 pixels, movement the noise of the sky. Verdict: **GO**.
- **Test.** `static-scenery-group` 3/3 (a frozen subtree is skipped while the group is motionless, live nodes follow the matrices, a
  move of the group and `matrixWorldNeedsUpdate` are traversed, a room is frozen before the proxy reads its matrix). The regular
  expressions of `scenery-shadow-flags` are extended for the new block; `wmo-render-path`, `wmo-streaming-renderer`,
  `wmo-geometry-residency`, `program-warmup-shadow-depth` are green.

### 09.10: 12.08 (UNT-4, the first step) — emitters outside the frame neither write nor draw quads (MEASURED)

- **The census (`variant-fx-census`, city).** ≈ 100 emitters with quads per frame, of which 2–13 are inside the camera's frustum
  (950–1,000 quads, 30–157 visible): ≈ 90% of the quad writing, buffer uploads and draw calls are for emitters outside the frame
  (emitter meshes are not culled: `frustumCulled = false`). The city profile: `updateModelEffects` 0.52 s per 20 s (`stepParticles`
  0.22, `writeParticleQuads` 0.19, uploads 0.05).
- **Done.** `particlesOutside` (`ParticleRender.ts`): a conservative bound of the particles from the state of the simulation, the
  half-diagonal of a quad by the largest key of the size ramp and the particle's multipliers (any rotation, a billboard or the
  emitter's plane), through the emitter's matrix for model space, and with the birth point for pinned ones; with twinkling on
  (`particleTwinkle`) the culling is off. An emitter outside the camera's frustum is simulated as before, but in that frame it writes,
  uploads and draws nothing; the next visible frame writes all the quads anew, so the skip is exact. An emitter without quads is
  hidden (`mesh.visible`): three binds a program even for an empty range. Ribbons are not culled. The renderer passes the camera's
  frustum (`#effectFrustum`); only the main camera draws effects, and they take no part in the shadows.
- **A/B (`fx/`, "before" is `ParticleRender.ts` from HEAD).** CPU city −8.3 / −6.6 / −8.5% (9.60 → 8.85 ms), `submit` 7.11 → 6.46 ms,
  `visuals` 0.52 → 0.46; world-crowd-64 −3.0 / −3.1%; movement +1.7 / +1.2% (there are almost no emitters, within the noise). Lookdev
  stills of city (noon, night, golden hour): 0 pixels. Verdict: **GO**.
- **Test.** `particle-offscreen` 3/3: on 3,000 random systems (pinned, model space, flat, scales and rotations) and views, "outside
  the frame" ⇒ the bound of the vertices actually written does not intersect the frustum; a targeted case "the center is beyond the
  edge, half the quad is in the frame"; the mutations (without the birth point of pinned ones, a reduced size margin) are caught.
  `particles` 35/35, `m2-particles` 4/4, `effect-blend` 19/19.

### 09.10: the bench without `keepNames` (`--bench-names`, bench fidelity)

- The bench bundle was built with esbuild `keepNames: true` and `minify: false`: every closure created is wrapped in
  `__name(...)` (`Object.defineProperty`), while the production build has no such wrappers (`dist/web`: 0 occurrences). In the
  city profile `__name` cost up to 20 ms inside the particle simulation, and in the heap profile without inlining 132 MB. Now
  the default is `plain` (without `keepNames`; with `minify: false` the names survive anyway); `--bench-names keep` is
  the former bundle, for comparisons with results from before 09.10 (invalid). All A/B runs above this entry were taken with `keep` on
  both sides and are comparable with each other.
- Pairs of `keep` against `plain` (city): +1.2 / −7.5 %, `visuals` 0.46 → 0.41–0.42 ms; movement was rejected by the load
  limiter (a brief external load of 2.4–4.8 cores). Do not compare baseline numbers after 09.10 directly with the old
  ones. Test `bench-build-options` 6/6.
- Full run after P2-07, P2-04c+06a, RND-12, 12.08 and `--bench-names`: 8668 pass / 10 fail / 34 skip / 1 TODO;
  the 10 failures are harnesses and text anchors (`environment-spatial-index` expected `selectEnvironmentAdmission(`,
  the `spell-matrix-propagation` harness lacked the effect pyramid fields). They are fixed, the files pass 13/13 and 9/9.

### 09.10: entry conditions of P2-05b, P2-06b, P2-08 (the city profile after all of the day's changes)

`--trace` profile of city, 2,109 frames, µs per frame (inclusive time): `projectObject` 694, `#updateUnits` 400,
`#drawUnit` 345, `uploadTexture` 335 (rig bone palettes — UNT-12, deferred to P3 by the spec), `#updateEnvironment`
308, `#updateEffects` 283, `#evictWmoResources` 159, `admitEnvironmentInto` 96, `#updateInstances` 64,
`#updateFixtureLights` 48, `#poseDoodads` 42, `model` 18, `#evictBuiltModelCaches` 12.
- **P2-08 — dropped:** the entry condition "the `model` row ≥ 0.1 ms/frame in city" is not met (0.018 ms).
- **P2-05b — dropped:** the cancellation condition is met: eviction of built models costs 0.012 ms/frame (< 0.05).
- **P2-06b — deferred:** category lists would replace walks that together cost ≈ 0.09 ms/frame (`#updateFixtureLights`
  + `#poseDoodads` + growth); the slice threshold (`visuals` ↓ and garbage −60 KB/frame) cannot be reached this way.
- **P2-05a — the entry condition is met** (`evict` 0.16 ms ≥ 0.08: `#wmoGroupBorrowers` ≈ 0.07, `commitPins` ≈ 0.07), not started:
  it needs a pin counter with a verifier (the risk is releasing a live material).

### 09.10: P2-10 (ARC-1 S1) — hypothesis, rejection criterion and the "floor" probe (written down before the prototype)

- **Hypothesis.** The three machinery per shadow call (the walk, the derived depth material, `setProgram`, uniforms,
  VAO) is replaced by 3–5 raw GL2 calls over an explicit caster list. The prototype is only a bench variant,
  `.runtime/perf-step22/variant-arc1s1/` (`CascadedShadows.ts` + the new `RawShadowPass.ts`); `src` is not edited.
- **Rejection criterion (from the spec, unchanged).** Stop if the average CPU per view cascade (`cpuMs` of the near
  and the middle one separately, with `resetState`, without the first buffer upload) falls by less than 3 times relative to the
  three path of the same tree in at least one of the scenes city and world-crowd-64 on `--cpu-class slowest`.
- **"Floor" probe (`variant-p210-floor`).** After the near cascade renders, the same number of minimal raw
  calls (`bindVertexArray` out of 16 VAOs, `uniformMatrix4fv`, `drawElements` of a degenerate triangle) and
  `resetState`: city — three 7.8 µs/call against raw 0.16 µs (+16 µs of `resetState` per frame), ≈ 129 calls in
  cascade 0; world-crowd-64 — 9.0 against 0.19; on E-cores (`slowest`) city 13.7 against 0.30, wc64 16.3 against 0.35.
  The ratio is 25–28×: there is a large margin for alpha test, instancing, skinning and own buffers, and the "floor" does not
  rule out the 3× criterion, so the prototype is justified.

### Step 22 — P2-10 ARC-1 S1: verdict — **rejected** (the 3× criterion is not met)

**Prototype** (`.runtime/perf-step22/variant-arc1s1/`, `SHA256SUMS`; `src` was not edited). View cascades 0 and 1
are drawn in two phases, so that three's state cache does not see raw calls in the middle:
- `collect` while three's state is valid: a walk of the P2-01a list root with three's selection (visibility, layers of the cascade
  camera, `castShadow`, `frustumCulled`, visible groups), upload of alpha-test textures and bone palettes through `initTexture`;
- the remainder (own `customDepthMaterial` — unit bodies with the P2-03a slot depth, `alphaMap`, morphs, lines)
  is drawn by `original.call` over a separate root; it also clears the map;
- after all of three's renders of the frame, the raw calls (4 programs from one source: `SKINNED` / `INSTANCED` /
  `ALPHA_TEST`, own VBO/IBO/VAO in a `WeakMap`), one `resetState()` and `setRenderTarget(previous)`.
The far cascade stays on three. The matrices are as in three: model-view is composed on the CPU, the projection is separate. The first
version multiplied `viewProj × model` on the GPU and gave 0.26 % differing pixels; after the fix it is at noise level.

**Pixels** (lookdev city, 40 units, 3 frames; `p210/lookdev/`, `p210/diff.mjs`). `cur↔cur` differs in 0–3
pixels, `cur↔raw` in 0 / 17 / 14 pixels out of 1.76 M, maximum Δ 17. The spec threshold (Δ > 8 ≤ 0.05 %)
is met. A mode comparing the maps themselves (`readRenderTargetPixels`) was not built: the frames matched without it.

**Measurement** (`p210/series.log`, 2 pairs per scene and core class, alternating, strict bench; CPU for rendering a cascade
together with `collect`, the three remainder, the raw calls and the share of `resetState`):

| Scene, cores | cascade 0, ms cur → raw | cascade 1, ms cur → raw | far, ms | frame CPU |
| --- | --- | --- | --- | --- |
| city, `slowest` | 1.862 → 1.111 (**1.68×**) | 1.529 → 0.641 (**2.39×**) | 2.12 → 2.58 | 16.79 → 14.74 (−12.2 %) |
| world-crowd-64, `slowest` | 1.589 → 1.044 (**1.52×**) | 1.611 → 0.669 (**2.41×**) | 3.14 → 3.76 | 13.55 → 12.55 (−7.4 %) |
| city, P-cores | 1.100 → 0.798 (1.38×) | 0.826 → 0.472 (1.75×) | 0.92 → 1.25 | 10.32 → 9.86 (−4.5 %) |
| world-crowd-64, P-cores | 0.872 → 0.624 (1.40×) | 0.746 → 0.411 (1.82×) | 1.09 → 1.34 | 6.66 → 6.20 (−6.9 %) |

The draw calls of the cascades are equal (city 129 / 202, wc64 85 / 211). Frame CPU falls in all 8 pairs.

**Where the time goes** (variant `variant-arc1s1-diag`, one run each on E-cores, µs per render of cascade 0 / 1):
- city: `collect` 442 / 197, three remainder 512 / 216 (≈ 21 calls per cascade), raw calls 268 / 294, `resetState` 23 / 23;
- wc64: `collect` 364 / 240, three remainder 498 / 159 (≈ 26 calls), raw calls 167 / 245, `resetState` 21 / 21.

There are ≈ 290 raw calls per frame over the two cascades, 5.6–6.1 GL calls per draw, ≈ 1.9 µs per draw on E-cores.
The raw calls themselves are 5–6 times cheaper than the three path. The gain is eaten by the walk with its selection and by the
remainder that three draws: its share is target switches, clearing and the unit body programs.

**Verdict.** The rejection criterion (≥ 3× per view cascade in both scenes on `slowest`) is not met: 1.52–2.41×.
ARC-1 S1 as proposed is rejected and entered under "Rejected". **ESTIMATE without a measurement:** moving unit bodies to the
raw path and making the walk twice as fast would give ≈ 3.3×, right at the edge of the criterion, and that is 2–3 weeks of work in `src`.
Measured separately: frame CPU −4.5…−12 % with equal pixels. This is grounds for a narrower item (the raw path only
for statics and instances on top of the P2-01a list), but not for S1. The decision is the owner's; the spec's default is
"no". Not measured: garbage (`--heap-profile`), video memory of the duplicate buffers.

### 09.10: P2-04x — "one placement, one tile" (`visual-tile-v6`), rolled out with the owner's permission

- **Fix.** `tools/generate-visual-tile.mjs`: generation `visual-tile-v6` = v5 + the own-tile rule (on maps with ADTs
  a non-WMO record — an M2 or a WMO doodad — is written only into the tile of its own point, if that tile's ADT lists it; for a doodad,
  the parent WMO; otherwise it stays where it is; WMOs go into every tile; maps made of a single WMO are not touched). The 10,000 limit
  is applied after the filtering; the neighboring ADTs that were read go into the tile stamp. v5 and v4 are still written byte for byte as
  before when an old gateway asks for them. `VisualTileGeneration.ts`, `pregenerate.mjs` → v6, client `?v=6`
  (`EnvironmentTileDecode.ts`); the client's merge by `id` is the same for any mix of v4–v6.
- **Tests.** New `visual-tile-dedupe` (3/3: own tile, retention when the ADT is missing / does not list the record, WMOs in all,
  the union of `id` over two tiles equals v5, v5 unchanged, a single-WMO map); mutations — 4 caught, 2 equivalent
  (off the map and on a map without an ADT there is no neighbor, so the record stays anyway). `visual-tile-v5`, `asset-preloader`, `gateway`
  (29/29), `terrain-indoor-visual-regression`, `tile-models`, `visual-tile-sidecar` pass.
- **Corpus** (`.runtime/perf-step23/probe-tile-dedupe-corpus.mjs`, the real client, an 810-yard footprint). Stormwind: 86,321
  records → 15,773 (÷ 5.5), JSON 33.6 → 5.35 MB, no copies left; 1,072 records left the union, all 880–1,733 yards
  from the center (beyond the streaming radius of 810 — the client took them neither as candidates nor as residents). Goldshire: 55,775 → 19,787 (÷ 2.8),
  20.7 → 6.4 MB, the 1,907 that left are at 855–1,558 yards. Within reach the set is the same, so the spec threshold is met.
- **Rollout.** The gateway was not running; it was built (`tools/build-gateway.mjs`) and started with the regular `restart-gateway.bat` (through
  `explorer.exe`, so that it outlives the session); `pregenerate --map 0 --families tile`: 687 tiles, 0 failures, 0 truncated.
  Responses to `/visual/environment/0/48/3x?v=6` are 0.3–0.56 MB instead of 2.6–3.1 MB. The bench cache was prepared again for v6
  (`.runtime/perf-step22/p204x/index-v5tiles.json` / `index-v6tiles.json` are the indexes for A/B).
- **Bench** (`p204x/series.log`, one and the same client, only the cache index is swapped). `movement`, 6 pairs: maximum `query`
  (merge) 3.0–3.4 → 1.7–1.9 ms in 5 pairs (one 3.04 → 3.62), maximum `env` 6.6–7.6 → 5.3–5.6 ms in 5 pairs (one is an outlier of
  15.2). Average frame CPU +2.3 / +4.4 / +0.5 / +2.7 / −0.8 / +1.1 % (on average 3.357 → 3.414 ms), `env` +0.014 ms,
  `submit` +0.03 ms. `city`, 5 pairs: CPU +5.9 / +0.3 / +1.7 / −4.7 / +2.5 % (9.081 → 9.180), the sign jumps around.
- **Verdict.** Accepted: the goal of the slice — tile-arrival hitches and volume — is reached; tiles and traffic are 3–6 times smaller.
  **Open:** average frame CPU is ≈ 1–2 % higher in most pairs. The likely cause is the record order (the doodads of one
  WMO no longer come in a row, so the admission and draw order differ); not checked. The check: a client variant that sorts
  the merged array as v5 did (by the parent's tile), against v6. Draw calls and triangles match in all runs (city ≈ 1,222, movement ≈ 370 calls): the same thing is drawn and there is no different admitted set, so the difference, if there is one, is in the walk order, not in the amount of work. The full test suite after all the changes of 09.10: 8,687 / 0 (`full-suite-0910.log`). **Order check (closes the question):** a client variant that puts doodads right behind their parent WMO, as in v5 (`variant-p204x-order`, `p204x/series-order.log`), against the v6 merge as is: movement 4 pairs −1.8 / +1.9 / +0.2 / +1.9 % (average 3.108 → 3.125 ms), city 3 pairs −0.2 / −1.9 / −1.8 % (8.802 → 8.689 ms). There is no order effect; the earlier +1–2 % is within the bench noise. No order change in `src` is needed.

### Step 23 — test prototypes of ARC-2/ARC-4: P2-11 (the bench in a worker) — **accepted** by the criterion, with a caveat about pacing

**Prototype** (`.runtime/perf-step23/arc2/`, `src` was not edited): `worker-shim.ts` (stubs for `window`, `document`,
`clientWidth/Height`, the renderer registry, `toDataURL` through `readPixels`, `createElementNS("img")` on an OffscreenCanvas
for the water's `THREE.TextureLoader`), `render-worker.ts` (waits for `init` with the canvas, `import("/harness.js")`, answers
`__bench` calls), `page.ts` (`transferControlToOffscreen`, a proxy `window.__bench`), `build.mjs`, `run.mjs` (generated by
`make-run.mjs` from `bench/run.mjs`: `--host page|worker`, `--load` — an 8 ms busy loop in every rAF of the main thread and
150 ms once every 2 s). The same `harness.js` bundle, the same isolation headers; the pose, animation decode and tile workers
are started from inside the render worker.

**Measurement** (`series.log`, 2026-10-09, P-cores, strict bench; the first attempt `series-broken-v6-cache.log` was spoiled by
the client's move to `?v=6` with a `?v=5` cache and by my tests running in parallel, so it was discarded entirely):

| Metric | Page | Worker | Threshold | Result |
| --- | --- | --- | --- | --- |
| city, frame CPU (3 pairs) | 10.10 ms, p99.9 16.6 | 10.11 ms (+0.0 %), p99.9 17.2 | ≤ +15 % | yes |
| world-crowd-64, frame CPU (3 pairs) | 6.71 ms, p99.9 16.7 | 6.81 ms (+1.4 %), p99.9 15.7 | ≤ +15 % | yes |
| city under load, interval p50 / p95 / p99 (2 pairs) | 18.5 / 34.8 / 155.8 ms | 10.5 / 21.8 / 23.7 ms | p95 ≤ 0.8 of the page | 0.63 — yes |
| world-crowd-64 under load, interval p50 / p95 | 15.1 / 29.7 ms | 5.7 / 12.4 ms | p95 ≤ 0.8 | 0.42 — yes |
| frames > 100 ms per run under load | 10 | 0 | ≤ 1 | yes |
| `view` frames (page ↔ worker) | — | 0–49 pixels, Δ ≤ 20 | Δ ≤ 7 except MSAA edges | yes |

**Caveat.** Without load the worker's pacing is less even at the same median: interval p95 in city 12.3 → 20.4 ms,
in world-crowd-64 9.6 → 15.0 ms, frames > 30 ms in city 0.3 → 2.7 per run. Judging by the distribution, some of the worker's frames wait
an extra tick (the worker's rAF and the OffscreenCanvas commit). The rejection criterion does not cover this, but it matters for the live
game at 144 Hz, so it has to be worked out before deciding on the rewrite. **Not checked:** a trace (`viz`/`gpu`) showing that the worker's frames
really reach the screen in headless Chrome while the main thread is stalled; the secondary metric, `RunTask` of the worker thread.

**Verdict:** the rejection criterion did not fire, so the prototype is **accepted** for the decision on the rewrite (ARC-2, question to the owner 12.14):
the main thread no longer sets the frame pacing (10 frames > 100 ms → 0), and the CPU is the same. By the catalog the rewrite requires ARC-6
earlier; first comes the analysis of the worker's uneven pacing without load.

**Bench cache.** The client moved to `?v=6` tiles (P2-04x); until the gateway is restarted, the index `bench/cache/index.json` has received
22 aliases `?v=6` → the same `?v=5` bytes (a copy of the index before the edit is `.runtime/perf-step22/bench-cache-index.before-v6.json`).

### Step 23 — P2-12 (ARC-4, Lua 5.1.5 in WASM instead of fengari) — **rejected on memory (A)**, speed passed with a margin

**Prototype** (`.runtime/perf-step23/arc4/`, a README with the full analysis; `src`, `tests`, `tools`, `bench` were not edited;
there were no downloads or installs): PUC Lua 5.1.5 under wasi-sdk 34.0 (`build.mjs`, `BUILD.json`, both exception forms),
`wow/wow_lua.c` (exports, the JS function trampoline, shims for the 5.2/5.3 API), `wow/wowbit.c` (`bit`), a fengari facade
(`fengari-facade.mjs`, `fengari-interop-facade.mjs`, `LuaWasm.mjs`) and the hook `register-wasm-vm.mjs`, which replaces
the `fengari` imports and the 5.3 shims in Lua (`shims/*.lua`, `SECURE_WRAPPERS`) for wasm only. Patches to the Lua sources:
number → string as the MSVC `%.14g` of Wow.exe (100,000 random numbers, 0 differences from `lua51NumberText`), number → integer with
rounding like `fistp`, the host's time zone in `os.date/time`.

**Measurement** (4 alternating pairs of Node 22 processes, P-cores; external load 1.9–2.9 cores, the speed ratios do not depend
on it; `results/series-2026-10-09T12-43-19-summary.json`):

| Criterion (written down before the measurement) | Threshold | fengari | wasm v1 | Result |
| --- | --- | --- | --- | --- |
| Bridge: OnUpdate + 20 events per frame, ms/frame | ≥ 3× | 9.39–9.65 | 1.67–1.77 | **5.49×** (pairs 5.30–5.77) — yes |
| (A) `heapUsed` after 2×`gc` + linear memory, the full stock FrameXML | ≤ 150 MB | 299.7–300.4 | **163.9–164.7** (heap 143.7–144.4 + linear 20.3) | **no** |
| (B) the VM alone (diagnostic) | — | ≈ 160 (by subtraction) | 24.8 | ≤ 100 |

Other: OnUpdate alone 0.55–0.57 → 0.11–0.12 ms (4.88×); the bridge's p99 only 2.47× (the wasm tail is 5–7 ms, probably collection of the
shared JS heap — not profiled); corpus load 2.80–2.86 → 1.53–1.60 s (1.85×), time inside Lua chunks 4.55×; Lua objects
in the JS heap: fengari ≈ 576 thousand (`TValue` 421,686, `TString` 112,947, `Table` 27,542…), wasm 0; linear memory
grows to 31.4 MB over 1,200 frames and does not shrink. The event fixture is the prototype's choice, not a live mix.

**Tests.** The 14 mandatory files all pass on fengari; on wasm all pass except `glue-lua` 9/10 (the 5.1 lexer silently
accepts unknown escapes, so `relaxLua51Escapes` does not fire). The corpus on both VMs: 25,046 widgets,
`lua.failed = 0`, `xml.failed = 0`, an identical error census. The additional files that check the JS emulations of 5.1
(`glue-lua-base51`, `glue-lua-natives`, `glue-lua-next-walks`, `framexml-secure-calls`, `framexml-lua-environment`)
partly fail on wasm: they test what a real 5.1 does not need.

**Differences of 5.1 from fengari (5.3) that matter for the real rewrite:** `coroutine.running()` on the main thread is nil (it broke
`FrameXmlSecureCalls`), 5.1's `xpcall` does not pass arguments (wrappers of protected calls), one cannot yield across
`pcall`/`xpcall`, error texts are in the 5.1 form, function names are `'?'` in "bad argument" through `pcall`, `pairs` has its own `next`,
the hash part is walked in PUC's order, `math.fmod(-2^31, -1)` = −0. A finding about fengari: the Lua version of `bit` in
`FrameXmlBoot.ts` is wrong for arguments ≥ 2^31 (29.6 % of random cases) and in the sign of `arshift(x, 31)`; `wowbit.c`
matches it in the remaining 70,433 cases. **Fixed in `src` on 09.10:** `FrameXmlBoot.ts` brings arguments to signed 32 bits with float arithmetic (`floor % 2^32`), shifts are division by `2^n`, `tohex` is two 16-bit halves; this is correct both on fengari's 32-bit integers and on a 64-bit 5.3. Test `framexml-bit` (20,000 random calls against LuaBitOp, plus cases from the corpus): 2/2, five mutations caught; `framexml-corpus` 13/13.

**Verdict.** By the criterion it is **rejected**: (A) 164 MB > 150 MB, although (B) is 24.8 MB. The cause is not the VM: the part of the
heap shared by both VMs (widgets, XML, the bridge, ≈ 29 MB of module code) is already ≈ 140 MB, and no VM on top of it will fit into 150. By the spec, with
(A) > 150 and (B) ≤ 100 the owner decides, and the safe default is to reject. For the decision: wasm removes −136 MB (−45 %) of heap and
makes the bridge 5.5× faster. **Not checked:** browser and Electron (CSP, exception forms in Chromium), the full suite and the ≈ 100-file
differential run, the live game, the cause of the p99 tail, the risk of an address being reused in `lua_topointer` after
`releaseFrame`; v2 and `wowfmt.c` were not built. **Owner's decision (09.10, evening):** accept it despite threshold (A) and prepare the rewrite — plan `docs/implementation/line-ARC4.md`.

### 09.10: P2-04b, first step — reselect candidates and residents in one pass (MEASUREMENT)

- **Choice of slice.** P2-05a (pin counters) is deferred in favor of P2-04: eviction costs 0.23 ms/frame in city,
  and the counters would remove ≈ 0.14 ms of that at the risk of releasing a live texture. The reselect, on the other hand, gives the `env` phase
  a p99 of 3.2–4.2 ms on `movement`: these are the hitches of the 4-yard steps.
- **Probe** (`.runtime/perf-step23/probe-env-reselect.mjs`, the real tiles of Stormwind: 16,818 placements,
  14 tiles, pool ≈ 11,800; 300 positions on a circle of radius 120). Two passes cost 1.02 ms and 79 KB per reselect,
  the merged one 0.51 ms and 34 KB (1.98×); the output matches. The index query costs 0.065 ms, `environmentDrawRange`
  over the pool 0.24 ms, i.e. half of the merged pass (this is the field for the full P2-04b).
- **Fix.** `environmentRankInRange` in `WorldRenderer3D.ts`: the distance and the leash are computed once,
  and a candidate is the same record as a resident (nobody changes it — checked by review); both arrays are new on
  every reselect, as before. `environmentCandidatesInRange` and `environmentResidentsInRange` stay as the reference.
  Test `environment-rank-in-range` (300 random worlds, NaN, `bounds`, interiors, five `detail` steps, leash
  edges): 2/2, four mutations caught. The texts of four tests are retargeted at the new call.
- **Bench** (`.runtime/perf-step22/p204b/series.log`, the "before" variant is `variant-before-p204b`). `movement`, 3 pairs:
  p99 `env` 3.72 → 2.75, 4.21 → 3.15, 3.92 → 2.84 ms (−25…−28 % in all pairs), average `env` lower in all pairs
  (−0.01…−0.03 ms); frame CPU +3.4 / −0.4 / −4.3 % is noise. `city`, 4 pairs: CPU +1.7 / +4.7 / +5.2 / −15.7 %, the runs
  spread over 9.0–10.7 ms, which is noise (no reselect runs while standing still). The P2-04b spec threshold ("p99 `env` lower in all
  pairs or garbage ↓") is met on p99 and on the probe's garbage. **Accepted.** The full P2-04b (radius by class on top of
  the P2-04a tile footprint) stays open.

### 09.10: P2-04a, first step — the environment index on flat arrays (MEASUREMENT)

- **Fix.** The new `EnvironmentGridIndex.ts` has the same contract as `EnvironmentSpatialIndex` (which stays as the reference
  and does not change, it only exports its cell helpers): numeric cell keys and one `Int32Array` of ordinals
  (CSR) instead of a `Map` of string keys with a frozen record per placement; a query uses marks in a reused
  array and a numeric sort of the hits instead of a `Set` of records and a comparator. The renderer builds it when the
  identity of the environment array changes.
- **Probe** (`.runtime/perf-step23/probe-env-index.mjs`, Stormwind, 16,818 placements, warm JIT). Building
  2.44 → 1.58 ms (garbage 4.8 → 2.9 MB); a query of radius 810 — 1.04 → 0.28 ms (3.7×); 400 queries matched the reference.
  The reference's cold first build is 10.4 ms (`probe-env-reselect`).
- **Test** `environment-grid-index` (200 random worlds, cell sizes 128/64/300/0/NaN/−5, NaN, inverted and
  wide bounds, coordinates beyond the packed keys, bad queries, the cells-per-object limit and the overall ceiling on
  records, `queryCached`): 4/4, six mutations caught (two of them after the ceiling test and the key alias test
  were made real). The text of `environment-spatial-index` is retargeted at `new EnvironmentGridIndex(`.
- **Bench** (`.runtime/perf-step22/p204a/series.log`, variant `variant-before-p204a`). `movement`, 3 pairs: maximum
  `env` 9.55 → 7.54, 8.47 → 6.79, 8.12 → 7.24 ms; maximum frame CPU 24.8 → 23.0, 27.9 → 19.7, 31.6 → 29.4 ms, lower in
  all pairs; p99 and average `env` unchanged, frame CPU −2.5 / +2.5 / −1.2 % (noise). `city`, 2 pairs: +0.2 / +0.3 %.
  **Accepted** as a step: the spec threshold "`query.max` and `env.max` no worse in all pairs" is met, but this step does not give or
  claim the 5× of the full P2-04a probe (receiving a tile against merging): the `objectsAround` merge (`query.max` 3–4 ms)
  remains.
- **The `objectsAround` merge (probe `probe-env-merge.mjs`, no edits).** The Stormwind footprint is 14 tiles, 86,321 records,
  16,818 unique: 69,503 records (80 %) are copies of WMO doodads in neighboring tiles. Merging through a `Map` costs 4.5 ms per footprint
  change; the "index in an array" variant is no faster (5.0 ms). A client-side k-way merge by sorted `id` would give
  roughly ≈ 2 ms (ESTIMATE) at the price of complex code; the cheap solution is a generator without copies (P2-04x, deferred by the plan: it needs
  a tile rebuild and a gateway restart, which is the owner's action). The slice is not started.

### 11.10: P2-09a — a probe for frame budgets stacking up (MEASUREMENT on the bench; live — recording no. 2)

- **Upper estimate by phases (before the probe, no new code).** From the bench frames of 09.10 (`city`, `movement`,
  `world-crowd-64`, `city-arrival`) a phase is ≥ the work of its limiter, so the share of frames where ≥ 2 limiter
  phases (`terrain`, `env`, `ground`, `objects`, `warm`) are ≥ 0.1 ms and together > 4 ms is an upper bound for the criterion:
  city 0 %, movement 1.04 %, wc64 0.60 %, arrival 0.55 %; with a threshold of 2.35 ms (E-core speed, ×1.7) 0.12 / 2.60 /
  2.05 / 1.64 %. This is the zone of uncertainty, so an exact probe is needed (script `scratchpad/stacking-upper.mjs` of the 11.10 session).
- **The probe.** `src/browser/render/FrameBudgetProbe.ts`: accumulators over 13 rows (12 limiters + the FrameXML step); the period is
  from the start of the frame callback to the start of the next one; "fired" is ≥ 0.1 ms; "stacking" is ≥ 2 fired and > 4 ms together;
  `withStep` is the same with the FrameXML step; the verdict follows the rejection criterion (share < 2 % → NO-GO). A disabled probe does not read
  the clock. Points: `FrameBuildBudget.take/done` (units, animations, environment, rooms, game objects; `done()` at the end of
  each build, a missed one is closed by the next `take`), terrain (tile build and repair/preparation), effects
  (builds and simulation), grass, `ProgramWarmup.tick` (all four instances), `CollisionSource.refresh`, atlas
  painting, the room geometry slice; packets and the FrameXML step go through the recording probe (`PerformanceCapture`). A live recording
  stores a `budgetProbe` block; the bench uses `--budget-probe` (columns `budgetMs`, `budgetsFired`, a report per scene;
  the run is invalid).
- **Bench, the owner's settings** (`--settings .runtime/perf-step20/owner-settings.json`, lighting 2; without packets and
  FrameXML; `wc64` and `city` under an external load of 2.3–3.4 cores from a process of the owner's, `--allow-load`):

| Scene | Periods | Fired 0/1/2/3+ | Stackings | Share | At ×1.7 (E-cores) |
| --- | --- | --- | --- | --- | --- |
| movement | 3,960 | 3514/375/66/5 | 7 | 0.18 % | 0.45 % |
| world-crowd-64 | 2,083 | 1784/242/50/7 | 0 | 0 % | 0.24 % |
| city-arrival | 1,503 | 0/1177/291/31 | 20 | 1.33 % | 1.53 % |
| city | 1,399 | 0/1227/168/4 | 0 | 0 % | 0 % |

  Averages when fired (ms): grass 2.1–2.5 (maximum 10.7 while running), terrain 1.0 (7.5), rooms 1.7 (3.0),
  units 1.6 (8.5) and animations 1.2 (7.4) on arrival, warm-up 0.25–0.44 (14.9 on arrival), effects 0.19–0.33. In the city
  effects fire every period (the simulation always runs), so the histogram of the city and of the arrival starts at 1.
  Without the owner's settings (lighting 1): movement 0.04–0.05 %, wc64 0 %, arrival 0.82 %.
- **Bench verdict: NO-GO** for the renderer's limiters in all scenes, including with the E-core correction.
  The final verdict on P2-09 comes from live recording no. 2 (the `budgetProbe` block: it adds packets and the FrameXML step).
- **Tests.** `frame-budget-probe` 8/8 (a fake clock, `FrameBuildBudget` with its own probe), the recording —
  `performance-capture-shaders` (+1), 13 mutations caught (threshold 0.1 → 0, a period leaking into the next, the disable
  flag, a lost `done`, `begin` without a reset, no period close in the recording, packets not counted, work before
  the first frame, an average over all periods, and others). 134 test files that read the affected modules: 1453 passed,
  the only failure (`collision-foliage-regression`: the loader did not know the new import) is fixed.

### 11.10: the owner's live recording (capture v2, 60 s) — the P2-09 verdict and shadows

**Conditions.** Recording `webclient-performance-2026-10-11T16-27-01.json` (a local artifact, not in the repository):
Chrome 143 through Vite (a development build, not the production Electron), window 2133×1021 at DPR 0.9, RTX 5070 Ti, 144 Hz.
The owner's settings differ from the bench: **lighting 3 ("comparison")**, objects 150, grass 140, ray strength 175,
cinematic look 150. One scene, one pass: this is not the G-P1 gate (P1-22 requires recording no. 1 and three passes over the
scenes) but a live check of the P2-09 verdict and of the checklist remarks.

- **Frame.** 5,889 frames; CPU average 7.87 ms, p50 6.95, p95 14.67, p99 19.41, frames > 50 ms — 2 (worst 58.7);
  intervals p50 6.96 (144 Hz), p95 20.8, p99 27.7, worst 69.4. Windows > 40 ms — 10 (569 ms together): portraits 33.5 ms
  in one frame (51.1 s), environment 35.8 ms (`#wmoGroupBorrowers`, 18.9 s), unit pose 27 ms (2.0 s), submit 32 ms
  (12.5 s). Heap 800 → 901 MB over 60 s.
- **Phases (average per frame, ms).** submit 3.97 (world 3.67), env 1.66, units 0.39, visuals 0.33, ground 0.24,
  pose 0.22, evict 0.18, objects 0.08, terrain 0.05, warm 0.05.
- **FrameXML.** 98 fps of its own callback; step ewma 0.61 ms, maximum 25.6 ms (4.6 s, `OnUpdate`); layout
  16 times a minute (0.27/s, up to 3.6 ms), painting 18.5/s; synchronizations outside the step — 0.
- **P2-09 (`budgetProbe`).** 5,888 periods, fired 0/1/2/3+: 3,012 / 2,022 / 547 / 307. Stackings of ≥ 2 limiters
  > 4 ms — 27 (**0.46 %**), with the FrameXML step — 75 (**1.27 %**). The 2 % threshold is not reached: **NO-GO live**, P2-09b–e
  will not be done. Averages when fired: grass 2.25 ms (433 periods, maximum 6.4), terrain 0.67 (182), collisions
  0.62 (227), units 0.55 (159), warm-up 0.49 (370), effects 0.42 (1,817), environment 0.25 (770, maximum 7.7),
  FrameXML 0.64 (every period, maximum 25.6).
- **Shadows (the remark "gone or very weak").** Checkpoints: the far cascade was drawn 333 times with **0
  calls**, the near one has 1.8 calls per pass (units only). The cause is level 3: the classic look reset
  the cinematic profile together with the "Shadows from trees and buildings" («Тени от деревьев и зданий») sheet, and terrain, the horizon, scenery and WMO
  stands did not get into the sun map. Fixed 11.10 (item 7.28, `sceneryShadowsWanted`). Checklist items P2-01/P2-02
  are meant for lighting 1–2, so they have to be rechecked there.

## Step 22 — 06.10: the P1-00b bench baseline on the current tree

**Conditions.** HEAD `2be438e`, branch `perf/optimization`. Only this slice's bench edits (below) are uncommitted.
Machine: i7-12700KF, RTX 5070 Ti, Win10, High performance power plan. The bench runs on P-cores,
**Chrome 154.0.8037.98 headless**. Step 21 was measured on Chrome 153.0.8010.53: the browser updated itself,
and there is no Chrome 153 locally. Strict mode, external load ≤ 2.0 cores. Settings
`.runtime/perf-step20/owner-settings.json`.
The owner's gateway on 8090 is current: `/dbc/light/0?v=5` returns the v5 fields, `/dbc/creature-models?v=14&ids=49` returns 200.
The dataset after the owner removed modules: only the `default` module is left, `modules.txt` =
`default`, `default.content`, `default.content.spell`, the DBCs were rebuilt 06.10.
The series ran in two sittings. The first at 09:26Z: 2 runs, then the owner started MonsterHunterWilds.exe,
and I stopped the series by hand (the bench limiter sees only the CPU, not the GPU). The second at 11:32–13:07Z on
a free machine; the game guard was on, no games were started.
Everything is in `.runtime/perf-step22/baseline/`: `GIT.txt`, `plan-baseline*.json`, `series-baseline*.json|log`,
`summary-baseline*.json|txt`, `noise.json`, `diag/`, `control/`, `prepare/`, `results/`.

**Bench cache.** The old `bench/cache` (28.09, 2842 URLs) was moved, not deleted:
`.runtime/perf-step22/bench-cache.2026-09-28/`. Under a `bench/cache.*` name it was not covered by `.gitignore`.
The new cache was prepared through the gateway one scene at a time: 1447 URLs, 224 MB.
`prepared.json` is written with all five scenes. The city is run only on its own, and otherwise the flag would keep only the last scene.

**Bench edit (marks `06.10-P1-00b`).** After the model spaces changed, the HD model `GRYPHONROOST01.m2`
(Stormwind) refers to `World\Expansion05\Doodads\WaterfallDrops.blp`. There is no such texture in the archives
(the gateway answers 404), and the bench refused the `city` scene. In the game a white pixel is drawn in its place.
- The new `src/browser/bench/KnownMissingTextures.ts` keeps count of `/texture` answers with status 404 and of
  the other texture and decoding failures. Scene errors are forgiven only under three conditions: all of them are
  model texture errors, there was at least one 404, and there were no other failures.
- `Harness.ts`: a call in `settle`, `readiness().details.knownMissingTextures`.
- `bench/run.mjs`: the Chrome line "Failed to load resource … 404" for such a texture (its 404 is in the cache)
  does not count as a page error; the result gets the field `knownMissingTextures`.
- Test `tests/bench-known-missing-textures.test.mjs`: 4/4, three mutations caught. `tsc` is clean.
The P1-00a snapshot is updated (`before/`, HEAD `2be438e`, 61 files; `SRC-TREE.sha256` — 1235 files).
The snapshot of 29.09 is moved to `before-2026-09-29/`.

### Baseline (cur↔cur, MEASUREMENT)

Series A is 21 runs in rotation: city ×5, movement ×5, world-crowd-64 ×5, city-arrival ×3, world-crowd-200 ×3.
All runs are valid, external load 0.48–1.93 cores. Series B repeats the four scenes whose
SD exceeded 2 % (16 runs, all valid). The table combines the runs of both series.

| Scene | n | FPS | CPU, ms (SD) | maxCpu / p99.9 | >30 ms | GPU, ms | Calls | Step 21 (Chrome 153) |
| --- | ---: | --- | --- | --- | ---: | ---: | ---: | --- |
| `city` | 5 | 68.5 | **14.26** ± 0.19 (1.3 %) ✓ | 32.0 / 26.6 | 79 | 7.74 | 1736 | 115.5 / 8.20 |
| `movement` | 10 | 176.5 | **5.29** ± 0.15 (2.8 %; A 2.3 %, B 0.8 %) | 32.7 / 21.6 | 1.2 | 3.83 | 432 | 143.5 / 6.61 |
| `world-crowd-64` | 10 | 104.3 | **9.25** ± 0.36 (3.9 %; A 4.0 %, B 4.3 %) ✗ | 25.1 / 20.4 | 4.4 | 5.63 | 879 | 113 / 8.5 |
| `city-arrival` | 6 | 69.2 | **13.85** ± 0.35 (2.6 %; A 2.2 %, B 1.6 %) | 37.2 / 31.1 | 92.5 | 7.54 | 1625 | — |
| `world-crowd-200` | 6 | 99.0 | **9.76** ± 0.34 (3.5 %; A 2.5 %, B 4.7 %) ✗ | 23.7 / 21.4 | 7 | 5.71 | 877 | — |

- **Acceptance: SD of `cpu` ≤ 2 %.** Met for `city`. For `movement` and `city-arrival` it is met only in one
  of the series (B: 0.8 % and 1.6 %), while the two series combined give an SD of 2.8 % and 2.6 %. For `world-crowd-64`
  and `world-crowd-200` it is not met in either series.
- **The cause of the spread is not external load.** The slow runs (`world-crowd-64`: 9.66–9.85 against
  8.8–9.2) have the same scene: triangles match to 0.1 %, calls to ±5. The load is 0.48 cores. All
  phases grow at once: `env`, `units`, `submit`, `evict` by 5–10 %. It looks like the speed of the
  browser process varies from run to run; the mechanism is not established.
- **Threshold for the P1 wave.** Until the cause is found, do not claim an effect below ≈ 4 % (≈ 2 SD) in the world crowds;
  for `city` the threshold is 2 %.
- **cur↔cur pixel noise** (`summary-baseline*.json`):
  - `city`: 3 pixels with a delta of up to 20, view 0.5 unchanged;
  - `city-arrival`: 0;
  - `movement`: up to 1647 pixels, delta ≤ 2;
  - `world-crowd-64`: up to 153 pixels, delta ≤ 2, one frame has 1 pixel with a delta of 14;
  - `world-crowd-200`: up to 93 pixels, delta ≤ 2.
- **Allocation profile** (`--heap-profile`, MB per frame = sum of samples / frames):
  - `movement` — 2208 MB / 3389 frames = **0.65** (step 21: 0.86);
  - `city` — 1472 / 1383 = **1.06** (step 21: 0.79).
  - Top of the list: three's `getParameters` (23 % and 11 %), `#updateEnvironment`, and in the city also
    `WorldMaterialCache.#pressureIndex` (81 MB).

### Browser or code (control on the 29.09 tree, Chrome 154)

The control tree is `git archive 78be281` in `.runtime/perf-step22/control-78be281/`: a snapshot of 29.09,
which already includes the step 21 changes. The old cache of 28.09, `node_modules` and
`.runtime/node` are linked to it; the generated `src/generated/{client,protocol}-data` are copied from the current tree.
`BENCH_GATEWAY_URL` points at a dead port, so a cache miss could not mix in answers of the current gateway.
The runs alternated with the current tree, 3 per side (`control/control-summary.json`).

| Scene | Step 21 (tree of 28.09, Chrome 153) | Tree of 29.09, Chrome 154 | Current tree, Chrome 154 |
| --- | --- | --- | --- |
| `city` | 115.5 FPS / 8.20 ms | 98.0 / **9.90** (9.83–9.95) | 71.4 / **13.70** (13.59–13.81) |
| `movement` | 143.5 / 6.61 | 113.1 / **8.41** (8.13–8.75) | 180.9 / **5.17** (5.05–5.37) |

- **The code after 29.09**, that is stages 6–7 and everything that entered the tree in that time:
  - `city`: **+3.8 ms CPU (+38 %)**;
  - `movement`: **−3.2 ms (−38 %)**.
  The comparison is clean: the browser, the cache and the machine are the same, and the runs alternate.
- **The remainder, step 21 → tree of 29.09: +1.7 ms in `city` and +1.8 ms in `movement`.** It consists of three
  parts that cannot be separated here:
  - the change of Chrome 153 → 154;
  - the edits of 28.09 03:24 → 29.09 12:19: by `sourceHashes`, 29 bundle files changed (24 in `src/browser`) — light, shadows, WMO,
    weather, settings, `ProgramWarmup`; three.js is the same;
  - the state of the machine.
  All phases of the control are 15–25 % slower than step 21, both the small ones (`setup` 0.021 → 0.029) and the large ones, with
  almost the same numbers of calls, geometries and textures. There are 20–40 % more triangles. Separating the parts
  needs Chrome 153: downloading it is not allowed, so there is no estimate.
- **Why `movement` became faster** (control → current): geometries 123 → 84, textures 238 → 189,
  programs 135 → 121; `env` 1.77 → 0.82 ms, `submit` 5.13 → 3.35. The scene on the route became poorer with
  the same triangles. The cause is not established. Possible ones are the new tiles (`visual-tile-v5`,
  `terrain-layer-v2`) and the dataset without modules in the new cache; not checked.

### City: where the 3.8 ms went (`--trace --diagnostic`, control → current, Chrome 154, averages per frame)

- **`submit` 8.22 → 11.10 (+2.9 ms).** Breakdown of the `worldSubmission` samples:
  - `matrices` 0.69 → 1.10;
  - `mainDraws` 4.24 → 5.01;
  - `shadowDraws` 1.39 → 1.93;
  - `shadowOther` 1.06 → 1.50;
  - `other` 1.49 → 1.99.
- **Calls and switches:** main 1063 → 1201, shadow 402 → 512; program switches 167 → 230,
  material switches 432 → 518.
- **Other phases:** `env` 0.87 → 1.63 (+0.76), `visuals` 0.48 → 0.66, `units` 0.83 → 0.93, `evict` 0.32 → 0.37.
- **What was added to the scene** (`sceneStats`, telemetry):
  - animated doodads: meshes 10 → 30, bones 98 → 337, bone updates per frame 23 → 206;
  - effects: 85 → 110 visible, `effectsDrawn` 20 → 32;
  - environment: meshes 1114 → 1552, of them hidden 864 → 1273;
  - units: meshes 66 → 88, unit meshes now have shadows (18 calls), probably NPC weapons;
  - shadow calls of the environment 77 → 105, of instances 58 → 86, of the animated environment 40 → 68;
  - materials 879 → 1369, programs 124 → 142, geometries 460 → 550, textures 533 → 614;
  - WMO portal candidates 0 → 117.
- **Likely contributions of stages 6–7** (INFERRED from the counters, not measured one by one):
  - the animated M2s and doodads of stage 6 — bones and skinning in `matrices` and `mainDraws`;
  - NPC weapons — unit meshes and their shadows;
  - the glow bodies and effects of stage 7 — +25 effect calls;
  - the new shadows of the environment and instances (MCSH, hysteresis of unit shadows) — +110 shadow calls,
    `shadowDraws` and `shadowOther`;
  - open rooms and WMO portals — `env`, 117 candidates;
  - the sky, celestial bodies and clouds — new programs and materials.
- **A new profile row:** `stableBoundedTopKWhere` (`RenderAdmission.ts`) — ≈ 0.23 ms per frame of
  self time. The control has `sort` in its place in the profile: it looks like a replacement, not a new cost.
- **Long frames.** The current city has ≈ 80 intervals > 30 ms per run (≈ 32 ms with CPU ≈ 15 ms,
  GPU timer 7.4 ms), the control has 1–4. The bottleneck is not frame CPU; the cause is not established (candidates:
  waiting for the GPU or the compositor). `city-arrival` shows the same (92 frames).

Done: the baseline, noise, diagnostics, the control. Not done: separating the browser from the edits of 28→29.09
(needs Chrome 153); the cause of the 3–4 % spread in the crowds; the analysis of the ≈ 32 ms intervals; a `world-crowd-64` control.

### 05.10: the P1-00b bench baseline is blocked: the bench cache is out of date

**Probe.** HEAD `e3fb139` (clean tree), a quiet machine (external load ≈ 0.97 cores, Wow.exe and
`WoWWebClient.exe` are not running, gateway/Vite are not listening). One run of
`node bench/run.mjs --scenario city --settings .runtime/perf-step20/owner-settings.json`: the bench
bundle builds (target `es2022`), but the scene fails on the very first request with
`Asset 500: /dbc/creature-models?v=14&ids=49` and `fetch failed`. `bench/cache/index.json`
(2842 URLs, prepared 28.09) holds `creature-models?v=13`, `/dbc/light/0?v=4`, tiles without `?v=5`
and splat without `?v=2`; on a miss the bench goes to the gateway (`BENCH_GATEWAY_URL`, 8090 by default),
and it is not running. The log and the result of the probe are in `.runtime/perf-step22/baseline/blocked-05.10/`.

**Why it cannot be filled offline.** The bench cache is the gateway's HTTP responses (`asset()` in `bench/run.mjs`,
the same in `bench/lookdev.mjs`); there are no other sources. `tools/pregenerate.mjs` fills only
the published cache of the gateway itself (`data/…`, "the owner runs it") and does not produce route responses.
Besides the misses, URLs without a version change (`/visual/model?…&v=3`, `/visual/texture`, `/terrain/`,
`/terrain-layer/`) store the bytes of the server's earlier spaces (before `visual-wmo-v25`,
`wmo-doodad-light-v2`, `terrain-layer-v2`, `visual-v23`): on such a cache the bench would measure old assets.

**What is needed from the owner.** Allow a gateway built from the current tree on loopback (a restart of
8090, which the routes of 05.10 are waiting for anyway, or a separate port through `BENCH_GATEWAY_URL`). Then
set `bench/cache` aside and prepare it again: `node bench/run.mjs --prepare --scenario <s>
--settings .runtime/perf-step20/owner-settings.json` for `city`, `city-arrival`, `movement`,
`world-crowd-64`, `world-crowd-200` (the city as a separate run). While this runs, the gateway itself generates
tiles and models and loads the CPU. After the preparation the gateway is not needed, and the P1-00b baseline
(21 runs, diagnostics, `noise.json`) and the update of the P1-00a snapshot are done by the spec.
There are no baseline numbers and no comparison with step 21.

## Step 21 — 28.09: structural consumers of the frame from live recordings

**Starting point.** The owner: "the previous approaches gave practically nothing". The analysis of two live
recordings of 27.09 (`.runtime/perf-step20/live-1510-*.json`, `live-1224-*.json`, raw files in
`Downloads`) showed why: frame intervals lie on multiples of 6.94 ms, the 144 Hz refresh
(a Parsec virtual display). Two periods are 72 FPS, three are 48, four are 36. In the 17:24 recording even
frames with 7–13.9 ms of game CPU took three periods: ~7 ms per frame goes outside the game's callback (the FrameXML step
~1.5 ms, style/layout of a DOM of ~15.5 thousand elements, packets, garbage collection, waiting for the GPU). The bench
always works without vsync (`--disable-gpu-vsync`), so its FPS cannot be compared with the live one: only
CPU milliseconds can be compared, against the 13.9 ms boundary.

An ordinary frame of the 17:24 recording (stack profile, per frame): the renderer's `draw` 16.3 ms, of which three's
`renderer.render` 10.8 (shadow pass 3.7, graph walk ~1.6) and the renderer's own updates 5.5; the FrameXML step
1.4–1.9; packets 0.8; DOM style/layout/paint 1–3 in long frames. Draw calls p50 1103,
p95 2602; up to 820 material switches per frame with 993 calls. Freeze windows: waiting for shader
linking 981 ms (22 %) → 255 ms (10 %) after the step 20 changes; full garbage collections of −65…−436 MB in windows of
110–175 ms (heap 523 → 1221 MB over 52 s of movement, ~13 MB/s); rebuilds every 4 yards: environment selection
up to 31 ms, grass up to 55 ms.

The bench allocation profile (`--heap-profile`, the movement route, the owner's settings,
`bench/results/2026-09-27T16-06-52-573Z`): 3151 MB in 20 s, 1.47 MB per frame: `scatterGroundCover`
650 MB (21 %), three's `getParameters` + the cache key 466 MB (15 %; of them 215 under the shadow pass,
250 under the main one), `for…of` iterators over maps 244 MB, walks of `#environment` every frame
(`#updateEffects` 144, `#updateFixtureLights` 82, `#evictWmoResources` 180 incl.), `Math.hypot` 42.
Two mechanisms of `getParameters` are confirmed in the code of three 0.185: a transparent double-sided material without
`forceSinglePass` is drawn in two passes with `needsUpdate` on every call (`getProgram` twice for
every draw of every frame); the shadow pass shares one `_depthMaterial` between skinned, instanced
and ordinary meshes, and every alternation of the object kind recomputes the program parameters.

### Changes

Each has tests and a mutation check; `tsc` is clean; the full run of `tests/*.test.mjs` is 5219 tests,
0 errors, 20 skipped (no local data).

1. **Instance buckets and skeletal scenery in their own scene groups** (`WorldRenderer3D.ts`:
   `#instanceGroup`, `#animatedEnvironmentGroup`, the order of `scene.add`). The buckets lay among ordinary
   placements in order of arrival, and the shadow pass switched the program on every bucket, there and
   back, in every cascade. The order of the main pass does not change: three sorts its lists by
   material and depth, not by the graph.
2. **One pass for transparent double-sided particles, ribbons, water and rings** (`ParticleRender.ts`,
   `Water.ts`, `WorldRenderer3D.ts`: `forceSinglePass`). A quad cloud and a height field have no
   "inner" side, and the order in one pass is the same. `tests/transparent-single-pass.test.mjs`
   (2 tests, 2 mutations). The main pass's `getParameters` in the city: 49 MB → 0.5 MB per measurement.
3. **Grass without allocations on rebuild** (`GroundCover.ts`: `reuse`, a cell window in typed
   arrays with the exact order, `hypot2` — a bit-exact copy of V8's `Math.hypot` without 80 bytes per call,
   `writeGroundCoverInstanceMatrices` straight into the instance buffer; `WorldRenderer3D.ts` `#updateGroundCover`,
   `#placeGroundCover`). Node, P-cores, 200 rebuilds with the owner's settings: 8.07 MB → 164 KB and
   2.6 → 1.6 ms per rebuild; the matrices of 40,000 tufts 1.6 → 1.0 ms without garbage. Field parity on 250
   windows, bit-exact parity of the matrices. `tests/ground-cover-rebuild.test.mjs` (5 tests, 13 mutations).
4. **A cache for the lookup of the visual WMO placement** (`UniqueVisualWmoPlacementCache`). On a WMO floor (the streets of
   Stormwind) every frame walked all placements of the footprint (42,797) outside the phase timers;
   now this happens only when the array or the floor key changes. `tests/wmo-floor-visual-cache.test.mjs`.
5. **Canvas size from a `ResizeObserver`** instead of `clientWidth`/`clientHeight` at the start of every frame
   after the interface's DOM writes (a forced document layout before the first call).
6. **Unit selection measures gear and the mount** (`compositeUnitVisibilityRadius`,
   `UNIT_GEAR_SILHOUETTE_ALLOWANCE` = 4 yards × scale; the mount's sphere plus the saddle height). Before this
   any player with items or a mount was always considered visible, took one of the 64 slots and was drawn in
   the main and shadow passes from behind the camera (in the 17:24 recording up to 38 on-screen units were discarded).
   Only the unmeasurable stays open: a mount on the wire without a model, the capsule, emitters.
   `tests/unit-visibility-admission.test.mjs` (+1 test, 3 mutations).
7. **Garbage of the renderer's walks**: the generator of resource borrows → `forEach` (`pinLegacyResources`);
   `Math.hypot` → `hypot2` in the selection of the environment, units and game objects; the emitter keys
   `env:/obj:/unit:` are built once per record; doodad poses without iterators.
8. **FrameXML: DOM synchronizations inside the step** (`FrameXmlRuntime.ts` `runInDeferrableBatch`,
   `setLayoutDeferral`, `settleDeferredLayout`/`layoutReaches`; `FrameXmlBoot.ts`, `FrameXmlWorldMount.ts`,
   `FrameXmlDomRenderer.ts`). Pump events (the store flush in the game loop and packet events) hold their
   layout changes until the step; a layout read (`GetWidth`, `IsMouseOver`, `GetLeft`, `elementFor`)
   brings them to the page only when a held change can reach the box being read. Node,
   stock Lua: 40 health/power events per frame — 40 + 1 layout passes → 0 + 1.
   `tests/framexml-layout-deferral.test.mjs` (11 tests).
9. **Other interface work**: a suspended glue renderer no longer reads `getBoundingClientRect`
   on every mouse move (`setPointerTracking`, `Bootstrap.suspend/resume`); the native lanes hidden under FrameXML
   (action bar, cast bars, mirror timers, auras, spellbook, player HUD)
   are neither computed nor written; totems and notifications are redrawn on change; `HeadOverlay`
   takes its size from a `ResizeObserver`; `WorldStore.#notify` exits earlier without listeners
   (0.67 → 0.40 ms per flush of 16,000 pairs). `tests/framexml-pointer-tracking.test.mjs`,
   `tests/native-hud-lanes.test.mjs`.

**Probe of parameter re-derivations** (`bench/Harness.ts`, `--trace --diagnostic`: `sceneStats.parameterDerivations`
counts calls of `material.customProgramCacheKey()` — the tail of `getParameters` — by pass, object kind,
scene branch and material over one census frame; `sceneStats.shadowDraws` — shadow calls by branch).
The city after changes 1–7: 24 calls per frame, all in the shadow pass on three's shared `_depthMaterial`;
18 of them are the alternation of buckets with an instance color and local-light buckets (`instancingColor`)
inside one group, plus 2 at each boundary of the groups environment/skeletal scenery/units. Hence change 10.
Movement: 28 calls, a different mechanism: the depth-material clones of cutout materials (foliage) are shared
between the ordinary nodes of copies, which `#shadowOnlyToggle` shows only to the shadow cameras, and
the instance buckets of the same models: 4 per material per frame (two cascades, there and back). The cure is
a separate shadow bucket on layer 29 for non-admitted copies of instanced models — not done.

10. **Local-light buckets in their own group** (`#localLightInstanceGroup`, after `#instanceGroup`).
    The city probe after the change: 24 → 10 calls per frame, two at each boundary of the five groups.
11. **A new emitter set waits for its programs** (`#effectWarmHold` on the `WarmHold` of step 20,
    `WarmHold.forget`). A set was built, registered in the warm-up and drawn in one frame;
    in the strict city series the "after" side linked one program inside submit at second 18
    (a frame of 34–36 ms in all three pairs, `programs` 123 → 124; on the "before" side the same parameters had already been
    built by the two-pass variants). Now the set is hidden until `isWarm` for all of its meshes, for no longer than
    30 frames. `tests/program-warmup-visual-hold.test.mjs` (+2 tests, 2 mutations).

12. **Unit passes of one state are one draw call** (`ModelBuild.ts` `gatherEqualBatches`,
    only unit builds with `coalesceAdjacentBatches`). The authored order of a character's batches alternates
    states (body atlas, hair, skin extra, atlas again), and merging only neighbors left
    DwarfMale with 11 calls for 3 states. Now every pass that `sameBatchMaterial` allows
    (opaque or alpha-key, single-sided, with depth write and test, uv0) is placed next to
    the first pass of its state; blended, double-sided and depth-independent passes do not move,
    and triangles inside a state keep the authored order. The owner keeps lighting quality 2
    for the picture, so the margin is sought in the cost of each cascade: census of the crowd of 64 — unit calls
    256 → 192 in the main pass and 192 → 144 in the shadow pass, 928 → 816 in total; city 1702 → 1491.
    `tests/model-batch-coalescing.test.mjs` (updated for the state order, +1 test, 2 mutations).

13. **Instance bucket keys and their lists live between rebuilds** (`#updateInstances`,
    `RenderedEnvironment.instanceBucket`, `#instanceBuckets`). A rebuild runs on every
    admission switch, and continuously while the camera turns; the key string and the array per bucket gave
    131 MB each 20 s of the route; now 54 MB, and frame garbage on the route is 0.86 → 0.83 MB
    (`heap-movement-after2`). The bucket tests are unchanged (49 pass).
14. **The 34–38 ms frame at second 18 of the city is found and closed** (`#showAsPlain` in `#updateInstances`).
    The path to the cause is three stages of bench attribution (`bench/run.mjs --links`, without tracing):
    the name of the draw (an ordinary double-sided alpha-keyed foliage mesh in `Group:environment`, `visible=true`,
    with no hold events in the window — `WarmHold` writes its decisions to `__benchDebug`), then the key of the material's previous
    and new program (`hadGlobal=true`, `perMaterial=1`: the material had exactly one
    program), then their comparison: the packed boolean bit field 0/1 `8389123 → 8389120` — the previous
    program was the *instanced* variant, the new one the ordinary variant. A model copy that had lived in an instance bucket
    since it appeared was drawn only through the bucket; when at 17.96 s the number of admitted copies
    fell below `INSTANCE_MINIMUM` (or the bucket was still linking), its node was shown as an ordinary mesh whose
    plain program variant had never been built — a link inside submit. The hypothesis about the hold
    limit (30 → 120 frames) was tested and rejected before that: the moment of the link did not shift.
    Now a node that returns to ordinary drawing is registered in the warm-up again and waits for its
    plain variant in `#visualWarmHold` (a warm mesh is not delayed). `tests/program-warmup-instance-hold.test.mjs`
    (+3 checks, the mutation "show without a hold" is caught).
    Confirmation: four strict city runs after the change (`links-city-26…29`) have not a single
    link inside a draw; the number of programs grows only from the warm-up (frames of 12–22 ms), and the worst
    frames remain in the first 0.7 s of the measurement (submit 31–33 ms at the first submission), not at second 18.
15. **The unit body in shadows as one depth-only stand-in — rejected.** The stand-in shared the body's buffers and
    skeleton and recut the groups (solid ones of one side into one range, keyed ones with their own material);
    `tests/unit-shadow-proxy.test.mjs` (3 tests, 3 mutations) passed. But after change 12 the groups of the
    crowd's bodies alternate (solid, keyed, solid) and there is nothing to merge: crowd census — unit shadow
    calls 144 → 144; city 1490 → 1421 calls, but FPS −0.9 / +0.3 %; crowd −0.1 / −4.1 %.
    The implementation is kept in `.runtime/perf-step21/rejected-unit-shadow-proxy/` and removed from the tree.

### Measurements

**Allocation profile after the changes** (`--heap-profile`, the owner's settings, a quiet machine):

| Scene | Before: MB per measurement / frames / MB per frame | After |
| --- | --- | --- |
| movement (`…16-06-52-573Z` → `…19-41-31-047Z`) | 3151 / 2142 / **1.47** | 2268 / 2645 / **0.86** |
| city (`…11-49-50-089Z` → `…19-42-12-723Z`) | 1496 / 1573 / **0.95** | 1666 / 2099 / **0.79** |

Grass: 650 MB → 32 MB per movement measurement (`growCell` of new cells). The main pass's `getParameters`
in the city: 49 MB → 0.5 MB; in movement 250 → 224 MB (what remains are the double-sided transparent materials of
models: fade copies, blended doodads, glass WMO runs — their two-pass is kept on purpose, see step 20/3b09070).
The shadow pass: 215 → 230 MB (movement), 127 → 118 MB (city): grouping the buckets and the skeletal
scenery did not remove it; what exactly alternates is shown by the probe below.

**Strict A/B series** (`.runtime/perf-step21/series-step21.*`, alternating, ≤1 core of external
load in every pair; "before" is `--variant .runtime/perf-step21/variant-base` with the original
files of 12 modules; the owner's settings in all scenes):

| Scene | Pairs | FPS | CPU, ms | frame p99, ms | 1 % low | Pixels cur↔base |
| --- | ---: | --- | --- | --- | --- | --- |
| city (changes 1–7) | 3 | 107.9 → 110.5 (**+2.4 %**; +1.5 / +2.5 / +3.1) | 8.93 → 8.78 (−1.7 %) | 12.1 → 12.0 | 67.3 → 67.9 | 0 |
| city (+ change 10) | 2 | 107.8 → 111.4 (**+3.3 %**; +3.9 / +2.7) | 9.00 → 8.61 (−4.4 %) | — | — | 0 |
| city (+ change 11) | 2 | 103.7 → 106.5 (**+2.8 %**; +4.8 / +0.7) | 9.32 → 9.08 (−2.5 %) | — | — | 0 |
| city, change 12 against the tree without it | 2 | 107.8 → 114.5 (**+6.3 %**; +5.9 / +6.7) | 8.82 → 8.38 (−5.0 %) | — | — | 1 (Δ7, MSAA edge) |
| world-crowd-64, change 12 against the tree without it | 2 | 112.2 → 113.2 (+0.9 %; +2.8 / −1.0) | 8.61 → 8.53 (−1.0 %) | p99.9 CPU −15 %, maxCpu 28 → 19 | — | ≤35, max Δ2 (noise) |
| movement | 3 | 134.9 → 143.5 (**+6.4 %**; +4.8 / +6.7 / +7.8) | 7.04 → 6.61 (−6.1 %) | 24.0 → **15.8** | 36.9 → **45.3** | ≤70, max Δ2 (cur↔cur noise 43) |
| world-crowd-64 | 2 | 108.4 → 114.4 (**+5.6 %**; +6.1 / +5.0) | 8.90 → 8.44 (−5.2 %) | 20.7 → **14.6** | 38.4 → **56.9** | ≤57, max Δ2 (noise 55) |

Fifteen of sixteen pairs favor the changes. Movement and the crowd pass the protocol's 5 % threshold; the city is below
the threshold but with the same sign in all pairs and with −17 % of garbage per frame.

**The 34–38 ms frame at second 18 of the city** remained on the "after" side in 7 of 10 strict runs
(never in 10 on the "before" side, including the tree with all changes except the 12th); the cause and the fix are item 14: `programs` 123 → 124 inside submit. The bench probe (`sceneStats.programKeys`,
`programLinks` with the name of the draw) named the program — the ordinary, non-instanced variant of
the vegetation material with wind (`vegetation-wind-v1:0.03452715:1.5006`, key bit 0/1 = without
instancing) — but in 8 diagnostic runs the link was reproduced once, without a draw name.
Change 11 closed one of the roads (emitter sets); the remaining one is apparently a copy of an
instanced model shown as an ordinary node while its program is not warm (the limit of
30 frames of `#visualWarmHold`/`#instanceWarmHolds` running out during a burst of compilations). At the time of this series
it was not closed; *04.10:* closed later by change 14 above (`#showAsPlain`): after it four strict
city runs `links-city-26…29` have no link inside a draw. This paragraph is the history of the search.
The bench does not contain FrameXML, so it does not measure changes 8–9 (DOM synchronizations, native lanes):
only the tests and the next live recording confirm them.

### Not done, and what is next

- **Live check.** Not one change has been checked in Electron: this needs a v2 recording on a build with step 21
  (frame intervals in 144 Hz periods, `syncsOutsideStep` ≈ 0, the heap over a minute of running) and a
  Performance recording in DevTools for 10 s in the city: only that will show the share of style/layout/GPU, which
  the JS profile does not see.
- **The shadow pass** remains a third of `renderer.render` (two 1024² cascades every frame at
  quality 2) with a remainder of parameter re-derivations; options: one view-fitted cascade, the middle cascade
  every other frame, own `customDepthMaterial` per object kind, a caster list instead of a graph walk.
- **The number of draw calls** is the main structural consumer (14–16 µs per call live, 2000+ in a
  crowd): merging statics by material (`BatchedMesh`/index ranges) is a separate large step.
- **Garbage collection**: a remainder of ~0.8 MB per frame in the walks of `#updateEnvironment` (selection with closures,
  `environmentObjectVisibleInFrustum`, rebuilding the membership sets, `#updateInstances` with its bucket
  strings, `#pressureIndex` of WMO geometry), the unit pose (`poseAnimation`), `#updateWmoGroups`;
  plus the experiment `--js-flags=--max-semi-space-size=64` in Electron against heap growth of ~13 MB/s.
- **The Lua machine outside the JS heap** (~320 MB of the baseline) and **grass by sectors** (40,000 instances without
  culling at radius 130 and density 4) are separate tasks; the owner's quickest gain is the
  settings: lighting quality 1, grass 80/2.

## Step 20 — 27.09: freezes of the live game that the bench did not see

**The owner's complaint.** After steps 16–19 and Electron on P-cores the game still freezes while moving
(city, open world, mount/flight) and in a crowd; the original FrameXML interface is on. Meanwhile the bench
shows the city at 97 FPS, movement at 155 FPS, and the worst frame of the route at 18 ms.

**Why the bench did not see them.** `src/browser/bench/Harness.ts` runs only `WorldRenderer3D`: there is no
game loop `game/Loop.ts` (physics and collisions, minimap, sound), no network and packets, no FrameXML
(it runs in its own `requestAnimationFrame`, outside `cpuMs` and outside the `webclientHitches()` ring), and the crowd
scenes build all units before the measurement, so the price of a unit's first appearance was never measured. The live
recording (`O` → "Record freezes" («Записать фризы»)) saw only the game's RAF callback and LoAF without stacks.

### Tools

- **Freeze recording v2** (`game/PerformanceCapture.ts`, `FrameCapture.ts`, the new `world/CaptureProbe.ts`):
  stack samples of the JS Self-Profiling API over the whole minute (between frames too), FrameXML steps and outer passes
  longer than 4 ms (`FrameXmlWorldPerf`), packet handler time by opcode/second and
  individual packets longer than 4 ms (`WorldClient.#deliver`), the JS heap in checkpoints, extended LoAF
  (entry point position, invoker). Overflowing logs keep the longest entries.
  The profiler needs `Document-Policy: js-profiling`: `vite.config.mjs` (`WEB_JS_PROFILING=0`),
  `electron/main.cjs` (`--no-js-profiling`), `electron/static-server.cjs`. On Windows Chromium
  (Chrome 153 and Electron 40 / Chromium 144) samples once every 16 ms; the API gives no GC markers.
- **The header costs nothing** (`.runtime/perf-step20/series-js-profiling.*`, strict, 4 ABBA pairs,
  `bench/run.mjs --js-profiling`): city 92.8 → 94.3 FPS (pairs +4.6%, −1.2%), movement 151.4 → 154.2
  (+3.3%, +0.4%), within noise.
- **Source maps**: `vite build` writes `sourcemap: "hidden"`, a plugin moves the maps from `dist/web` to
  `dist/sourcemaps` (they do not get into the Electron build or the player app).
  `bench/analyze-live-profile.mjs` analyzes a recording: windows of long intervals, functions by
  self/inclusive time through the maps, LoAF entry points, packets, FrameXML steps, the heap.
- **The `city-arrival` scene**: a Stormwind square without a crowd during preparation, then 8 units per second
  during the measurement. First run (`2026-09-27T07-16-10-889Z`): 87.2 FPS, **1% low 14.5 FPS**,
  23 frames >30 ms; the ordinary `city` on the same tree gives 90–95 FPS and 0–10 frames >30 ms.

### Causes found (measurements)

The analyses of three investigations (Node on real data: the dataset's vmaps, `bench/cache`; scripts in the
session's scratchpad) and a trace of `city-arrival` (`2026-09-27T07-18-14-217Z`):

| Where | Cause | Price |
| --- | --- | --- |
| Movement | `CollisionSource` rebuilds the mesh and the grid of the whole placement every 8 yards: Stormwind is 34–46 groups, 183–206 thousand triangles, a grid of ~59 thousand cells / 757 thousand references | 36–58 ms per step (Ironforge 26–29, Elwynn 7–14); a 379-yard walk: 24–31 frames >50 ms, worst 72–79 ms; on a mount ~2 freezes/s |
| Movement | deduplication of placements through `JSON.stringify` on every rebuild | 6.5–25 ms |
| Movement | vmap tile JSON (1.4–1.8 MB) on the main thread; ~20 MB of garbage per rebuild → Mark-Compact | 5–7 ms; GC 3–10 ms in Node |
| Crowd | 7 unit programs are built **inside render**: transparent skinned clones of the spawn fade (and the flipSided pass of double-sided ones), the attachment variant | first draws 149, 145, 105, 67, 47, 33, 24 ms; frames 278/200/135/57 ms |
| Crowd | `Decode Image` inside the frame: model textures through `<img>` are decoded at the WebGL upload | 2.7–15 ms per frame |
| Crowd | WVA animations arrive from the worker as an object graph (`worker.onmessage`), get evicted (64 MiB against the city's ~118 MiB) and are loaded again | 8–17 ms per message in Chrome (Node: HumanMale 44 ms) |
| Crowd (network) | `SpellVisualCoordinator` recomputes all auras of all units on every aura packet, O(auras × queue) | cold: 50×8 auras 164 ms, 100×8 — 667 ms, 200×10 — 3.07 s |
| Crowd (network) | the packets of one WebSocket message are one task without a budget; the answer to a name query redraws the whole chat; an aura packet of any unit rebuilds the aura panel; a crowd keeps the inventory, the minimap and the FrameXML captions "dirty" on every frame | 1–4 ms per chat redraw (estimate), up to 50–200 ms in a burst |

### Fixes

Six changes in separate files, each with tests that have a mutation check (deliberately breaking
the code must fail the new test) and a before/after measurement. The measuring scripts are in the session's scratchpad.

1. **Collision by groups** (`game/CollisionSource.ts`, `game/Collision.ts`, `CollisionClient.ts`).
   The unit of work is a placed group (spawn + transform + group index): it is transformed and
   gets its grid once, and lies in a cache (64 MB; what has not been needed for a long time is evicted, what stands in the world
   never is). A step along the street only inserts/removes finished groups; hysteresis 90 → 120 yards;
   new groups are built nearest first with a budget of 4 ms/frame, and immediately when closer than 12 yards; `isReady`
   stays closed until everything needed is built. Deduplication is numeric, with a cache by tile set. The model
   name is folded to the vmtile spelling (`STORMWIND.WMO` and `Stormwind.wmo` are one load), and the landing of a
   model that collision was not waiting for (the renderer's water probe) does not cause a rebuild. Real vmaps,
   real classes, fetch through the gateway's encoders: a 379-yard walk through Stormwind, `refresh()` per frame:

   | Walk | Before: total / max / frames >16 ms / major GC | After |
   | --- | --- | --- |
   | 7 yards/s, first | 4320 ms / 104 ms / 59 / 12 | 143 ms / 6.5 ms / 0 / 0 |
   | 7 yards/s, back | 2651 / 114 / 36 / 6 | 32 / 2.1 / 0 / 0 |
   | 14 yards/s (mount), first | 4527 / 113 / 60 / 12 | 139 / 5.2 / 0 / 0 |
   | 14 yards/s, back | 2911 / 154 / 37 / 7 | 47 / 2.7 / 0 / 0 |

   Ironforge 46.6 → 2.5 ms, Elwynn 18.2 → 2.3 ms in the worst frame. The floor, interiors, the WMO locator and rays
   matched exactly on 44,080 probes and 16,000 rays; `pushOut` differs only where walls press
   from several sides and are resolved in a different order (Cathedral Square: 932 of 17,170 steps,
   up to 0.65 yards). The old code itself gave such differences when the rebuild point shifted by 30–40 yards.
   15 tests, 24 mutations. Not done: parsing the vmap tile JSON in a worker (12–14 ms when a tile lands).
2. **Holding a new unit until its programs are built** (`WorldRenderer3D.ts`, `ProgramWarmup.ts`,
   `ModelBuild.ts`). A new body (and a weapon, helmet or mount on a unit that is already on screen) is not drawn
   until `isLinked` confirms the shared materials of all meshes, the stand-ins of their fade copies (registered
   when the mesh is attached, not in the frame of the first show) and the capsule's pair of materials; the limit is 30 frames,
   for one's own character 6 on the first appearance and never after that. The spawn-fade clock stands still while the unit
   is hidden. The `alphaTest` of a fade copy does not fall to 0 (floor 1/1024), so the whole fade is one program.
   Units have their own budget of retained programs (64), and scenery does not evict it. A player is not built
   while `appearancePending` (up to 1.5 s), so there is no longer a "naked" build before the full one.
   18 tests, 48 mutations.
3. **Animations from the worker as flat buffers** (`WvaAnimationDecode*.ts`, `Wvm.ts`, `Terrain.ts`,
   `AnimatedModel.ts`). Three transferable buffers (the clip table, the channel table, the keys) and numbers;
   a clip's channels are built on the first read. The template holds the sets it was assembled from; a set evicted from
   the cache stays by WeakRef and comes back as the same objects, so compiled clips
   are reused (they are shared by skeletons of byte-for-byte the same shape: `buildClip` reads only
   parents/pivots). Identical files (pairs of guards) are decoded once, by digest.
   Node, real files: structuredClone of HumanMale 46.0 → 0.12 ms, receiving on the main thread
   20.5 → 0.20 ms, the worker 38.8 → 13.4 ms; a city with every model appearing again: 7–8 repeated
   loads and 128 ms of merging → 0 and 1.9 ms. Bit-exact parity on all 20 files of the cache; 13 tests,
   28 of 29 mutations (the survivor gives the same float32).
4. **Model textures off the main thread** (`TextureLoad.ts`). `fetch` + `createImageBitmap`
   (`premultiplyAlpha: "none"`, `colorSpaceConversion: "none"`, no flip — the same texels that
   `<img>` gave with three's settings), a shared `THREE.Source` per URL: a repeated appearance is not downloaded,
   decoded or uploaded to the GPU again (three counts references to the GL texture). In Node the
   `TextureLoader` path is unchanged. 12 tests, 32 mutations. GL textures on the movement route 349 → 301.
5. **Auras only for their own unit** (`SpellVisualLifecycle.ts`). An aura packet recomputes its own
   unit, the metadata queue is indexed, and the renderer gets one update per frame.
   Cold: 100×8 auras 555 → 4 ms, 200×10 — 2851 → 12 ms; a crowd arriving frame by frame 3.8–4.5 s → 9–11 ms.
   Parity with a reference model (160 seeds × 140 steps) and of the old code with the new (1000 × 200).
6. **Network and interface in a crowd** (`transport/PacketPump.ts`, `WorldClient.ts`, `EnterWorld.ts`,
   `ui/Auras.ts`, `ChatDock.ts`, `Minimap.ts`, `Bags.ts`, `QuestLog.ts`, `Inventory.ts`,
   `SpellMetadata.ts`, `SimpleScene.ts`, `framexml/runtime/LiveWorldSeam.ts`). The packet loop yields the thread
   after 4 ms of work (`scheduler.yield`); redraws of auras, names and items happen once per frame
   (`queueFrameTask`); the chat is not redrawn while FrameXML owns it; the minimap only when
   a mark has moved; the inventory and the FrameXML captions on a change of their own fields; `getBoundingClientRect`
   in `SimpleScene` is replaced with a ResizeObserver. Node: the longest task of a packet burst 104 → 4.8 ms,
   200 aura packets 30.9 → 1–4 ms and 201 → 0–1 HTTP requests, 40 name answers 214 → 0.24 ms.
   10 new test files, 35 mutations.
7. **Uploading unit textures by budget — rejected** (`<5%`). After changes 2–4 the long frames of a
   crowd appearing were still the first texture uploads in `submit` (11–16 ms against 5–6). The variant:
   a held unit also waits for its textures, and the release pass sends them to the GPU through
   `initTexture` (no more than 2 textures and 4 ms per frame). `series-final`, 3 strict pairs: FPS 88.7 → 86.7,
   1% low 27.4 → 27.6, frames >30 ms 21.3 → 19.3, worst CPU frame 44.8 → 40.1 ms (lower in all three
   pairs), but average FPS is also lower in all three. By the protocol there is no gain, so it was removed; the remaining
   uploads in `submit` come not only from held units (atlases, effects), and some of the peaks are
   full garbage collections (heap −53 MB in a 34.5 ms frame).

**Measurement of changes 2–4 in the browser** (`.runtime/perf-step20/series-arrival.*`, strict, alternating;
"before" is `--variant .runtime/perf-step20/variant-base` with the original files of these changes):

| Scene | Before | After |
| --- | --- | --- |
| city-arrival, 3 pairs: FPS / 1% low / worst CPU frame / frames >30 ms | 82.2 / 13.9 / 277.5 ms / 31.7 | 86.5 / **26.4** / **40.8 ms** / 21.7 |
| city, 2 pairs: FPS / CPU | 92.2 / 10.55 | 91.6 / 10.60 (neutral) |
| movement, 2 pairs: FPS / CPU | 137.9 / 6.81 | 131.7 / 7.18 (pair 1: 140.7 / 138.9 with equal phases; pair 2 under 1.45 cores of external load) |
| movement, 3 more pairs (`series-final`) | 145.6, 147.7, 139.1 | 145.5, 127.6*, 139.9 — *all phases and the GPU are evenly slower under 1.45 cores of external load; in the clean pair CPU is 6.48 / 6.48 with phases equal to the hundredth |

Tracing before the changes: 7 unit programs in `render` (149, 145, 105, 67, 47, 33, 24 ms of the first
draw); after them there are none, and the remaining frames of 30–65 ms have `+tex` in submit (change 7) and work
between frames.

### The owner's live recording (27.09, 15:10) and what follows from it

A v2 recording with FrameXML (`.runtime/perf-step20/live-1510-report.json`, `bench/analyze-live-profile.mjs`
with the maps of the same build): 2895 frames, frame CPU p50 11.8 / p99 46.4 ms, interval p99 62.5 ms, worst
396 ms; 33 windows longer than 50 ms, 4.65 s in total. Inside these windows 22% of the samples (981 ms) wait for a shader
to link at the first draw (three's `onFirstUse`): the warm-up queue had grown to 727 entries, held
units ran into the 30-frame limit and were drawn before their programs were ready. The next items by size are
below 3% each (`renderObject`, fengari, `buildClip`, `#updateEffects`).

8. **The warm-up queue by a time budget** (`ProgramWarmup.ts`). `tick` takes batches of 4 until
   3 ms run out (`PROGRAM_WARMUP_BUDGET_MS`), first the unit entries (`retention: "unit"`), then
   scenery; before, it took one batch per frame in order of registration. 3 new tests (expensive batches
   stretch over frames, cheap ones go within the budget, units before scenery), the mutations "no
   priority", "one batch", "no budget" are caught. On the bench the queue does not build up, so only
   a live recording can check this.

**Renderer garbage.** `bench/run.mjs --heap-profile` takes a CDP allocation sample over the measurement (the run
is not comparable, like `--trace`), and `bench/analyze-heap-profile.mjs` sums it up by function through the map of the
bench build. V8 attributes allocations inside inlined functions to the outer function.
`--settings <file>` runs the bench with a player's settings (the `settings` object from a freeze recording;
`.runtime/perf-step20/owner-settings.json`); `--js-flags "<V8 flags>"` is a diagnostic browser
(`valid=false`). The city with the owner's settings, bytes per frame:

| State | MB per measurement / frames | MB per frame |
| --- | --- | --- |
| Before changes 9–10 (`2026-09-27T10-38-11-658Z`) | 3015 / 1566 | 1.93 |
| After change 9 (`…10-43-04-678Z`) | 2197 / 1580 | 1.39 |
| After change 10 (`…11-32-23-772Z`) | 1696 / 1573 | 1.08 |

9. **Particles without closures** (`Particles.ts`). `sampleTrack`/`sampleRamp` created a closure and
   a `find` for every key sample: 709 + 109 MB per measurement → 0 + 0.5 MB. Bit-exact match with
   the old functions on 400 thousand random samples.
10. **Own float-uniform setters** (`FloatUniformSetters.ts`, installed in the constructor of
    `WorldRenderer3D` and after a context restore). three stores the last uploaded value of a
    uniform in the array `cache` and compares/copies it with the shared `arraysEqual`/`copyArray`. three itself
    puts boolean values into some of the caches (`receiveShadow`, `isOrthographic`), after which V8
    creates all caches as generic (PACKED_ELEMENTS), and the shared functions are passed matrices, the Int32Array
    of texture slots and Float32Array, so every number was boxed into a separate object:
    `setValueM4` 369 MB, `setValueM3` 86, `setValueV3f` 35, `flatten` 30 MB per measurement. Now
    vec2/vec3/vec4/mat3/mat4 and vec4/mat4 arrays have their own functions and a cache in a `Float64Array` (NaN until the first
    upload); the value is chosen by `isVector3`/`isColor`/`isMatrix4`, other shapes (flat
    arrays, `{x, y, z}`) go to three's function. Arrays are now uploaded only on a change.
    A program is intercepted at its first own `getUniforms()` (without waiting for the link) through
    the `push` of the list `renderer.info.programs`; a test verifies these two lines of three. 5 tests: uploads
    match three byte for byte (including −0, NaN, repeats, a change of the value's shape), 14 mutations are caught.
    Strict, alternating (`.runtime/perf-step20/series-uniforms.*`, "before" is
    `--variant .runtime/perf-step20/variant-before-uniform-caches`), the city with the owner's settings,
    3 pairs: FPS 86.2 / 81.7 / 80.9 → 88.7 / 88.6 / 88.4, CPU 11.31 / 11.93 / 12.04 → 10.97 / 10.99 /
    11.01 ms, GPU 6.73–7.13 → 6.32–6.38 ms. The clean pair is +3.0%; in the second and third the "before" side
    had 1–2 cores of external load, so the +8–9% there is inflated. Movement, 2 clean pairs: 147.6 / 147.4
    → 151.6 / 153.4 FPS, CPU 6.35 / 6.40 → 6.20 / 6.13 ms. All five pairs favor the change, but by less than 5%;
    it is accepted as a reduction of garbage (−23% bytes per frame) with frame time no worse.
11. **Small frame garbage** (`Particles.ts`, `ParticleRender.ts`, `RenderAdmission.ts`,
    `WorldRenderer3D.ts`). The UV layouts of particles and ribbons were written through `uvs.set([...8 numbers])`,
    a new array for every particle in every frame; now element by element (the same Float32Array). The
    emitter frame (`EmitterFrame`) is one object per module instead of a new one with spread fields per emitter.
    The selection of the environment and units went through generators (a result object per candidate) and
    created a heap record per candidate; now it is `stableBoundedTopKWhere` with a predicate, and
    an evicted record is reused (with an equal score the new candidate is always worse, so the order is the
    same). A new test: a match with "filter, then `stableBoundedTopK`" on 300 random
    sets with ties and −0; 6 mutations are caught. The city: 1.08 → **0.95 MB per frame**
    (`…11-49-50-089Z`; `writeParticleQuads`, 119 MB per measurement, is gone entirely).

In total the renderer's garbage over the step: 1.93 → 0.95 MB per frame in the city with the owner's settings. On the bench
garbage collection cost little even before (54 small collections in 20 s, 50 ms, not one full); the live
game has a heap of ~1.2 GB and FrameXML, so it should be more noticeable there. A live recording will check it.

### The second live recording (27.09, 17:23, a build with changes 8–11)

`.runtime/perf-step20/live-1224-report.json` / `live-1224-classic.json`. The scene is heavier than the first: the first
20 s are a crowd (64 units on screen, which is the limit, and ~25 discarded by the budget, ~2100 draw calls against
~1250), then a run through the open world (~1000 calls against ~460). That is why the frame median is higher
(CPU p50 11.8 → 16.5 ms), but **the price of a draw call is lower**: 22–25 → 14–16 µs in comparable windows.
The worst interval 396 → 125 ms, time in windows >50 ms 4.65 → 2.70 s; waiting for links in freeze windows
981 ms (22%) → 255 ms (10%). A 20.8 ms interval with CPU ~14 ms is three periods of the 144 Hz refresh.

What remains in the freeze windows and what was done about it:

12. **Compressed object updates are unpacked synchronously** (`world/WorldState.ts`,
    `WorldClient.ts`). `SMSG_COMPRESSED_UPDATE_OBJECT` (0x1F6): 69 packets, 5.35 s of "handler time"
    per minute, up to 562 ms per packet, but the stack samples inside the packets give 99 ms of main-thread work
    over the whole minute. The rest is waiting for `DecompressionStream`, which completes only after
    several tasks; the world read loop waits for each packet in order, so behind every compressed
    update stood all the following packets (movements, appearances, auras), for frames of 30–40 ms in a
    crowd. Now it is `unzlibSync` from `fflate`, which three ships in `examples/jsm/libs` (no new
    dependency), and the result size is checked against the header. Test: byte for byte with `node:zlib` on 32 sets
    (0 bytes … 300 KB, levels 0/1/6/9), reading through a view of someone else's buffer, refusal on a size mismatch in
    either direction, without a size, above the limit, with a broken header; 4 mutations are caught.
    A note on the recording: packet time in it runs from the start to the end of the handler including `await`, so it is
    an upper bound and not the work of the main thread.
13. **The battleground list loop** (`framexml/runtime/FrameXmlWorldSeam.ts`). `SMSG_BATTLEFIELD_LIST` (0x23D): 1277
    packets per minute, 943 ms of work. The bridge answered every list with the event
    `PVPQUEUE_ANYWHERE_UPDATE_AVAILABLE`, and its handler in the standard `PVPBattlegroundFrame.lua`
    (`PVPBattleground_ResetInfo`) calls `RequestBattlegroundInstanceInfo` again, so the client and the core
    tossed the list back and forth ~20 times a second from loading onward (`BattlegroundType1:Click()` in OnLoad).
    Now the answer is `PVPQUEUE_ANYWHERE_SHOW`: its handler only redraws the frame. Also, the answer to
    such a repeated request no longer closes an `ArenaFrame` that was just opened. A new test on
    the client's real Lua (`tests/framexml-pvp-list-answer.test.mjs`): before the change 10 answers gave
    11 requests, after it not one extra, and the frame received its data (`currentData`).
14. **New environment models wait for their programs** (`ProgramWarmup.ts` — `WarmHold`,
    `WorldRenderer3D.ts` — `#wvmNode`). All new programs of the recording were built by the warm-up (`phase: warm`), but
    a new doodad or game object was drawn in the same frame, before its link finished: while running, the windows at 40.7,
    48.0 and 52.6 s (83–118 ms CPU, of which `Bi`/`onFirstUse` 48–90 ms). Units, WMO rooms and instanced meshes
    were already held; now a model mesh from `#wvmNode` (environment and game objects) is also hidden until
    `isWarm` confirms all of its programs, but for no longer than 30 frames. A model whose programs are already warm
    is not held at all. 3 tests (`WarmHold` and the real `ProgramWarmup` on a fake renderer,
    the order within a frame), 7 mutations are caught.

Not done from this recording: a full garbage collection at second 12 (−196 MB of heap, a 174 ms window) and heap
growth of ~10 MB/s while running (821 → 1327 MB in 48 s). ~320 MB of the heap is the whole standard FrameXML
(in Node: 24,451 widgets, fengari's `Map`-based tables ~86 MB, bytecode at one object per instruction ~36 MB,
strings ~77 MB, widgets ~39 MB): only a different Lua machine can reduce it noticeably (memory in WASM,
outside the JS garbage collector), which is a separate large task. A crowd of 64 units costs ~30 ms of a frame:
2000+ draw calls at 15 µs.
    A lesson along the way: a check of array kinds that reads arrays of different kinds at one place in the code itself
    moves them to the generic kind (TurboFan makes the transition on a read too), so the first check "found" generic
    matrices that did not exist.

**A side effect found along the way:** `node --test` without a file list (`npm test`,
`npm run test:source`) picks up `tools/test-local.mjs` (the pattern `test-*.mjs`), and the launcher
rebuilt dist and started the player server on 127.0.0.1 and the player app in the middle of the
test run. Now the launcher exits if the test runner started it (`NODE_TEST_CONTEXT`).

## Step 19 — 27.09: strict remeasurement of 16–18, grouping opaque by program — **rejected**, holding a new instanced mesh until warm-up — **accepted**

**Conditions.** The machine is free (no games): external load 0.5–1.9 cores (worldserver ~0.5, the owner's Chrome
0.5–1.5); all runs are **strict** (without `--allow-load`), and the runner itself repeated 5 runs
that the bench had rejected at 2.4–3.9 cores (BackgroundDownload, CompatTelRunner). ABAB pairs with
a changing order; the sides differ only in the substituted file (`--variant`); there are no commits/reverts.
Tools: `.runtime/perf-step19/` — `series.mjs` (waits until two measurements in a row are ≤2.0 cores,
the threshold of the bench itself), `summarize.mjs` (pairs, max/p99.9 CPU, pixels of the pairs and cur↔cur noise),
`make-variants.mjs` (variants A from the current tree), `make-variant-sort.mjs`,
`make-variant-hold.mjs` (hunks B/C, `--apply` writes into the tree). Snapshots before the changes: `before/`
(`bench/build.mjs`, `bench/run.mjs`, this file), `before-C/` (+`SHA256SUMS`, `AFTER_SHA256SUMS`).

### A. Strict remeasurement of decisions taken under load

Series `.runtime/perf-step19/series-a-strict.json` (summary `summary-a-strict.json`, log
`series-a-strict.log`), 27 pairs. "Current" is the tree at the start of the step; a variant differs by one
decision (C6a — minus 7 lines of `applyBlendMode`; F1 — `ProgramWarmup.ts` before F1 and
`WorldRenderer3D.ts` without the room-hold hunks; worker — `pagePoseEngine()` does not create the engine;
step 18 — the files from `rejected/` + exactly the step 18 insertions into the current `WorldRenderer3D.ts`/`Harness.ts`,
byte for byte equal to `rejected/`; for the new file `SharedMaterials.ts` `bench/build.mjs` can now
take a module that does not exist in `src/`).

| Decision | Scene, pairs | Current: FPS / CPU ms | Variant: FPS / CPU ms | By pair | Verdict |
| --- | --- | ---: | ---: | --- | --- |
| C6a (step 16) | city, 3 | 89.72 / 10.84 | without C6a 82.38 / 11.86 | +13.6, +3.1, +10.4% | **confirmed: +8.9% FPS**, CPU −8.6%, calls 1583→1496 |
| | world-crowd-64, 2 | 121.01 / 7.82 | 111.50 / 8.63 | +9.5, +7.6% | **+8.5%**, CPU −9.5% |
| F1 (step 16) | movement, 3 | max CPU **22.1**, p99.9 19.1, >30 ms 1.0 | without F1: max 38.5, p99.9 20.2, >30 ms 2.0 | max CPU −35, −46, −47% | **confirmed: max CPU −42.5%**, p99.9 −5.7%, FPS −0.1% |
| | city, 2 | 99.93 / 9.71 | 97.17 / 9.99 | −1.9, +8.0% | neutral (+2.8%, noise) |
| Pose worker (step 17) | city, 3 | 98.90 / 9.82 | without the worker 78.30 / 12.41 | +23.3, +31.9, +24.2% | **confirmed: +26.3% FPS, CPU −20.9%** |
| | world-crowd-64, 2 | 127.87 / 7.38 | 103.95 / 9.27 | +24.6, +21.4% | **+23.0%**, CPU −20.4% |
| | world-crowd-200, 2 | 115.20 / 8.34 | 96.03 / 10.07 | +19.6, +20.3% | **+20.0%**, CPU −17.1% |
| | movement, 2 | 157.14 / 5.96 | 151.07 / 6.21 | +2.1, +6.0% | neutral/better (+4.0%) |
| Shared materials (step 18) | city, 4 | 98.44 / 9.81 | with step 18 102.56 / 9.23 | +11.8, +2.7, −1.1, +3.7% | **stays rejected: +4.2% FPS** (<5%), CPU −5.9%, GPU 5.25→4.81 |
| | world-crowd-64, 2 | 122.94 / 7.65 | 125.55 / 7.62 | +2.6, +1.6% | +2.1% |
| | movement, 2 | 157.12 / 5.94 | 159.01 / 5.90 | +2.0, +0.4% | +1.2% |

Without F1 both peaks of step 16 come back: 0.40 s — 35.7 ms (the shadow depth program), 5.94 s — 40.6 ms
(two programs of a WMO room in the draw); with F1 they are gone. Pixels: C6a and the worker in the city 0; F1 —
movement ≤71 pixels Δ1 in one pair and 1–2 pixels Δ2 (cur↔cur is 0 in this series; step 16 had
baseline↔baseline 99 pixels Δ1), city 0; the worker in wc64/wc200
≤57/≤33 pixels Δ1, as many as cur↔cur (58/11) and variant↔variant (21/33); step 18 — in the city
exactly 1 pixel Δ6 (x1012 y477, the same seam of step 18) in all 4 pairs, wc64 1 pixel Δ3 (also present in the
cur↔cur noise), movement ≤214 pixels Δ1 (cur↔cur 223). Measured strictly, step 18 is closer to the threshold than under
load (CPU −5.9%, GPU −8%), but FPS +4.2% < 5%, so by the protocol it is not applied; the implementation is in
`.runtime/perf-step18/rejected/` and `.runtime/perf-step19/variant-step18/`.

The remeasurement rolled nothing back: all three accepted decisions were confirmed strictly, and the worker's effect is
larger than the estimate under load (CPU −21% against −19%/−15%/−13%).

### B. Grouping opaque drawing by program — **rejected** (<5%)

three r185 (`node_modules/three/build/three.module.js`, `painterSortStable`): opaque is sorted by
`groupOrder → renderOrder → material.id → materialVariant → z → id`; programs are not sorted.

Implementation (only a variant, it is not in the tree): `OpaqueProgramSort.ts` + `renderer.setOpaqueSort` in
the constructor of `WorldRenderer3D`. The key sits between `renderOrder` and `material.id`: for a skinned mesh, first
the index of its geometry group (layer: a character keeps its order atlas → hair → extra skin, where
seams lie at equal depth), then the program the material was last drawn with
(`properties.get(material).currentProgram.id`, read once per item per `render()` call by
`info.render.frame`; without a program, after all the known ones); then three's keys unchanged
(a material in a row, front to back inside it). `renderOrder`/`groupOrder` decide first, the transparent
list and the shadows (they do not use the render list) are untouched. 9 tests (key order, equality
to three's order with monotonic programs, one switch per program, a character's group order
kept, the per-frame cache, comparator consistency) pass; they are kept in
`.runtime/perf-step19/variant-sort/` (`make-variant-sort.mjs --apply` installs the module, the hunks and the test).

**Expectation (written down before the A/B, `plan-series-b-strict.json`).** Diagnostics of city (`--trace
--diagnostic`, `2026-09-26T22-16-42-196Z` → `22-18-33-998Z`; pure grouping without layers
`22-19-59-433Z`): program switches in the main pass **198.8 → 72.2** (without layers 40.0), material
switches 465 → 465, draws 1195. The instrumented `mainDraws` 4.64 → 4.44 ms: −127 switches ≈
−0.2 ms (≈1.5 µs per switch, r185 caches uniforms per program), the comparator adds ~0.1 ms.
Expected: city 0…+2% FPS, wc64/movement ≈0.

**Measurement** (`series-b-strict.json`, `summary-b-strict.json`): city 3 pairs — 98.22 against 98.41
FPS (**−0.2%**; pairs +2.4, −1.8, −1.1%), CPU 9.75 against 9.62 (+1.3%), GPU 5.01 against 5.18;
world-crowd-64 2 pairs −1.7% FPS (CPU +4.2%); movement 2 pairs −2.3%. Pixels: city exactly 1
pixel Δ7 in all pairs (x1243 y486 — an MSAA edge where the base of a WMO doorway wall
meets the floor: two different objects at equal depth, sample order); wc64 ≤43 pixels, max
Δ17; movement up to 413 pixels Δ≤4 and 5–28 pixels up to Δ23, and so has sort↔sort (417 pixels, max
Δ23), while cur↔cur is 0: the key "the material's last program" makes the order at equal depth
depend on the frame history. **Rejected**: there is no gain, and a program switch is cheap in r185;
the real cost is *material* switches (465/frame), and only merging reduces them (step 18: −54
switches → CPU −5.9%).

### C. The last compilation inside a frame of the movement route — **accepted**

**Where.** A trace of the current code (`c-trace-cur2`, `2026-09-26T22-22-44-311Z`; `bench/run.mjs --trace`
now writes `programFirstUse` — the first draw of every new program, its duration and
object, `compileCalls` — every `renderer.compile` call of the warm-up, `benchStartMs`,
`parallelShaderCompile`/`checkShaderErrors`): KHR_parallel_shader_compile **is present**; at 5.90 s
program 65 (`MeshBasicMaterial`, instancing + instanceColor) is created **inside render**, its first
draw takes 11.1 ms, the object is `Mesh < environment` — an InstancedMesh from `#updateInstances`. A debug
variant (`c-trace-hold-debug`, `22-29-48-985Z`) named it: `GENERALLANTERN01.M2`, 2 copies, a fresh
mesh at 5.880 s, while 9–11 registrations stood in the warm-up queue (`compile` calls of 3–4 materials
at 5.871/5.885/5.903/5.911 s), and 2 frames later this instanced mesh falls apart again. The frame is
19–20.7 ms CPU on a quiet machine and the worst frame of the route in 6 of the 8 strict A runs (under the load
of step 16 — 29–41 ms).

**Fix** (`ProgramWarmup.ts`, `WorldRenderer3D.ts`): a fresh `InstancedMesh` whose variant is not yet
warm is hidden, and its copies are drawn as ordinary nodes (their programs are warm), so the picture is the same
and nothing "pops in"; after `programWarmup.tick` (`#releaseWarmInstances`, next to F1)
the instanced mesh replaces the copies in the very frame when `ProgramWarmup.isWarm` holds (this variant was built by the
warm-up and its uniform locations have already been obtained by `#settle`; unlike `isLinked`, programs that draw made
for *other* variants of the material do not count — copy meshes always have those),
but for no longer than `INSTANCE_WARM_HOLD_FRAMES = 30` frames (after that, the old behavior); a world reset
clears the holds. In the debug trace not one program is created inside render; the lantern is built
by the warm-up at 12.48 s, its first draw is 0.09 ms; the other holds are released after 0–2 frames.

**Expectation (before the A/B, `plan-series-c-strict.json`):** max CPU movement 22.1 → ~19 ms (−10…−15%),
p99.9 −0…−3%, FPS neutral, city neutral, pixels unchanged.

**Measurement** (`series-c-strict.json`, `summary-c-strict.json`): movement 4 pairs — the worst frame
(max CPU) **19.2 → 18.2 ms (−5.3%**; pairs −4.7, −7.1, −5.0, −4.5%), the peak window 5.80–6.05 s
19.1–19.2 → 12.2–14.8 ms (**−30%** in all 4 pairs; the remainder is two programs of a WMO interior
that F1 already builds in the warm-up), p99.9 CPU 16.3 → 16.6 (noise), >30 ms 0 → 0.3, FPS 156.6 →
154.5 (−1.4%; pairs −2.7…0%, within the cur spread of 150–160). City 2 pairs: 97.52 → 99.37 FPS
(+1.9%). Pixels: movement ≤40 pixels Δ1 and 2 pixels Δ2 (hold↔hold 18, cur↔cur 3), city
1 pixel Δ7 in one pair, and hold↔hold has the same pixel. **Accepted**: the goal (compilation inside a
frame) is removed completely, the worst frame is −5.3%; the worst frame of the route is now set by the frames that
rebuild the environment/grass (env/ground, 17–18.4 ms), not by shaders.

Checks: `tsc --noEmit` is clean; the new `tests/program-warmup-instance-hold.test.mjs` (3: `isWarm`
only for its own variant and only after `#settle`; `isWarm` does not accept programs of another
variant, `isLinked` does; the order hold → release → submit in the source) — both mutations
(without `#settled.add`, without showing the copies) are caught; the related 43 warm-up tests and 131 renderer
tests have 0 new failures. **Already failing before step 19** (checked on the snapshot `before-C/`): 6 tests of
`scenery-build-budget.test.mjs` (2) and `wmo-streaming-renderer.test.mjs` (4) — `this.holdWmoGroupUntilWarm
is not a function`: their harnesses extract `#updateWmoGroups` without the room-hold method of step 16 (F1).
*04.10:* fixed — the harnesses of both files got the stub `holdWmoGroupUntilWarm() {}` (test snapshot of
29.09); `scenery-build-budget.test.mjs` 5/5 and `wmo-streaming-renderer.test.mjs` 4/4 pass.
The production `vite build` was not run.

### Summary of step 19 (strict, the current tree)

| Scene | Step 16, quiet (start) | Now, strict (average of all "cur" runs of 27.09) |
| --- | ---: | ---: |
| city | 71.7 FPS, CPU 13.64 ms, GPU 5.97 | **97.0 FPS** (17 runs, 87.8–101.1), CPU **9.94** ms (−27%), GPU 5.34 |
| world-crowd-64 | 94.24 / 10.30 | **123.0** / 7.66 (8 runs) |
| world-crowd-200 | — | 115.2 / 8.34 (2) |
| movement | 119.8 / 8.01 | **155.4** / 6.02 (13); max CPU 20.4 → with C 18.2 ms, >30 ms 0–1 |

What remains: the worst frame of movement is the environment/grass rebuild (env 9–14 ms, ground 5–10 ms in
frames of 17–19 ms); material switches 465/frame in the city (step 18 measured strictly gives CPU −5.9%, FPS +4.2%,
below the threshold; it can be reconsidered together with cutting other sides of the material switch); the 6 tests
broken by F1 of step 16 (harnesses without `holdWmoGroupUntilWarm`) need fixing (*04.10:* fixed, see the
checks of section C); the live client was not
checked (the world was not entered).

## Step 18 — 26–27.09: shared materials for bit-identical settings — **rejected** (≥5% not proven), rolled back

**Summary.** The mechanism works as intended: material switches 465.6 → 411.7 (−11.6%), program switches
195.0 → 165.7 (−15%), unit materials 121 → 67, the live audit is clean, the pixels match (city:
1 pixel Δ6). But an FPS gain of ≥5% is not shown under load: the city pairs spread from −7.3% to
+8.9% (average +1.5%), world-crowd-64 and movement are neutral/noise. By the protocol it was rolled back with
`restore.mjs`: `ModelBuild.ts`/`WorldLighting.ts` matched `before/` by SHA-256, only the step 18 insertions were removed from
`WorldRenderer3D.ts` and `bench/Harness.ts` (the step 17 changes are in place),
`SharedMaterials.ts` and the test are deleted; `tsc` is clean, 134 related tests pass. The whole implementation is in
`.runtime/perf-step18/rejected/` (files + `step18.patch`) for a repeated strict measurement.

### Measurement of 27.09 (the tree with step 17; the sides differ only in the sharing branch in `ModelBuild.ts`)

A strict run was rejected before the measurement (6.34 cores: WoW, BackgroundDownload). A `--allow-load` series,
the order of the sides alternates, the load is preflight/before/after, in cores
(`.runtime/perf-step18/series-step18-load.json`):

| Pair | Scene | On: FPS / CPU / GPU ms (load) | Off: FPS / CPU / GPU ms (load) | ΔFPS |
| --- | --- | --- | --- | ---: |
| 0 on→off | city | 76.86 / 12.67 / 6.59 (6.2/3.3/3.8) | 82.91 / 11.74 / 6.21 (4.3/4.3/1.4) | −7.3% |
| 1 off→on | city | 92.34 / 10.52 / 5.45 (1.9/1.0/0.5) | 91.53 / 10.63 / 5.67 (4.3/4.4/2.4) | +0.9% |
| 2 on→off | city | 97.83 / 9.79 / 5.10 (1.0/0.5/0.5) | 89.82 / 10.82 / 5.76 (1.0/0.5/0.5) | +8.9% |
| 3 off→on | city | 94.75 / 10.22 / 5.24 (0.5/0.5/0.5) | 91.60 / 10.61 / 5.67 (0.5/0.5/0.5) | +3.4% |
| 4 on→off | world-crowd-64 | 112.52 / 8.52 / 3.69 | 107.59 / 8.96 / 3.84 | +4.6% |
| 5 off→on | world-crowd-64 | 105.49 / 9.12 / 3.91 | 110.58 / 8.67 / 3.71 | −4.6% |
| 6 on→off | movement | 131.43 / 7.18 / 2.83 (after 5.7) | 121.13 / 7.82 / 3.22 | +8.5% |
| 7 off→on | movement | 68.49 / 13.87 / 6.14 (6.6/7.9/7.9) | 117.28 / 8.09 / 3.26 | −41.6% |

The two quiet city pairs give +8.9% and +3.4% (average +6.1%), but the spread inside them is larger than the
effect itself, and in pair 2 the GPU window also fell by 11% (the change is CPU-only), a sign of noise. The calculation from the
counters: −54 material switches and −30 program switches ≈ 0.35–0.45 ms of ~10.6 ms ≈ 3–4%. After the series
the owner started a game (RSDragonwilds, 6–10 cores, 30 min of observation): further pairs would have been
only noise and would have disturbed the game, so the decision was taken on the data available.

**Diagnostics** (`--trace --diagnostic`, city): `mainMaterialSwitches` 465.6 → 411.7,
`mainProgramSwitches` 195.0 → 165.7, draws unchanged (1200/296 shadow); by branch: units
121 materials / 65 states → 67; environment 255 / 254 (nothing to share); effects 85 / **30**
(transparent, sorted by depth — a separate opportunity). The first live audit found 39
"changes": three recomputes `texture.matrix` with `matrixAutoUpdate`, and the identity comes back with
`-0`; under auto-update the matrix became a derived state (its inputs are in the key), and after that
the audit of the whole city is empty (`2026-09-26T19-54-38-379Z`).

**Pixels** (`pixdiff.mjs` of the pairs): city — exactly 1 pixel Δ6 in all three pairs (the seam of a unit's hair and
body, the order of opaque groups at equal depth), on-on and off-off are 0; world-crowd-64 and
movement are within the noise of their own repeats (≤26 pixels Δ1, movement has 2 pixels Δ57 in on-on too).

**What is next.** Repeat strictly on a quiet machine: bring the files back from `rejected/`,
`make-variants.mjs`, `series.mjs plan-step18.json`. A bigger lever is program switches (165–195/frame):
three's opaque sort does not group by program.

Below is the description from before the measurement (26.09), kept for a repeated strict measurement; the items "Not checked"
and "Expected effect" are closed by the measurement above.

### Census (offline, without a browser: `.runtime/perf-step18/census.mjs`, cache `bench/cache`)

The city's models are built by the real `buildModel` with the same options as `#wvmBuild`; the state key is
`materialRenderStateKey` (below). The result refutes the step 16 estimate of "4–7% from buildings":

| Branch | Materials | Distinct states inside a build | Between builds (if the textures were shared) |
| --- | ---: | ---: | ---: |
| City units (17 displayIds) | 123 | **67** (69 objects: 6 "clocked" ones are not shared) | 59 |
| M2 scenery, 60 / 120 / 300 yards | 131 / 214 / 270 | 131 / 214 / 270 (**0 duplicates**) | −2…−4% |
| + tint copies of placements (by source and RGB) | 169 / 304 / 541 | — | −3…−11 materials |
| WMO Stormwind (114 loaded groups, 1240 runs) | 140 | 140 by (url, blend, flags, interior) | — |

A character's authored batch order alternates the body atlas, hair and skin-extra (DwarfMale:
11 groups → 3 states, HumanMalGuard: 8 → 5), and the neighbors-only `coalesceAdjacentBatches` does not
join them. Scenery and WMOs have no identical states. Sharing units between builds would give another −8
materials, but it needs shared base textures (now every build loads its own, `ModelTextureLoader`
has no cache): a separate risk in texture lifetime for ~1% of the switches. It was not done.

### Inventory of the places where materials are created and changed

| Category | Creation | Changes after creation | Decision |
| --- | --- | --- | --- |
| Units: bodies, mounts, gear (`#builtUnits`) | `ModelBuild.ts:1153` (`buildMaterial`) from `WorldRenderer3D.ts:9769` (`#wvmBuild`) | at build: `applyBlendMode`, `applyShaderSteps` :1255, `applyWorldLight` (`WorldLighting.ts:494`), `updateBatchAppearance(t=0)`; every frame: `updateBatchAppearance` :483 (moving batches only); per unit: fade/stealth/invisibility/ghost — `borrowFadedMaterials`/`updateBorrowedMaterials`/`returnBorrowedMaterials` (`WorldRenderer3D.ts:2284/2299/2309`, call :7355, game objects :7417), enchant glow — a clone :11673, portraits — `cloneMaterialForPortrait` (`WorldLighting.ts:478`), shadows — read only (:7483) | already shared by units of one appearance; **new: identical states inside a build → one object**; "clocked" batches and the passes of a layered submesh are pinned; everything per unit is copies only |
| M2 scenery (`#builtModels`: doodads, animated ones, instance buckets, grass, sky) | the same `buildMaterial`; wind :824, grass fade :826 | tint copies of a placement (`ModelPlacementTint.ts:123/171/210`, synchronization :256), the local-light instance :9370 (`#updateInstances`), sky clones :5449, the preview ghost :1752 | already shared per model; 0 duplicates → **not touched** |
| WMO runs | `WorldRenderer3D.ts:10145` through `WorldMaterialCache` | globally: wet surfaces (`setWmoWetness`), interior fog and world light (shared uniforms) | already shared by (WMO, index, url, blend, flags, interior); nothing to merge → **not touched** |
| Legacy runs | :9707 | — | shared per run; none in the city → not touched |
| Terrain | `buildTerrainMaterial` :2732 + `TerrainSplat.ts:441/527` | the tile's splat textures, wetness | never (unique) |
| Liquids | `Water.ts:1335`, :8577 | shader profile, ripples (global) | already one per class |
| Particles/ribbons | `ParticleRender.ts:259` | the emitter's uniforms/texture every frame | never |
| Spell effects | `buildModel` :6372 (own texture views, fantasy glow, own clock) | `updateBatchAppearance` by the visual's clock, `setBuiltModelFantasyGlow` `ModelBuild.ts:1043` | never |
| Stand-ins, selection/target/duel rings, fallbacks | :11098, :6112/6164/6217, :3555–3561 | color/opacity per unit (:12772, :7355) | never / already one |
| Shadows | `WebGLShadowMap.getDepthMaterial` (cache by source uuid), the stand-ins of `ProgramWarmup` | — | belong to three; fewer sources → fewer depth variants |

There is no hover highlight on a material (the selection ring is a separate mesh); "death" changes the visibility of the
stand-in/arrow, not a material; the body atlas is an external texture, and its redraw reached
all users of the appearance before as well.

### Implementation

- `SharedMaterials.ts` (new): `materialRenderStateKey` is a key from the **finished** material: all of its
  own properties except `uuid/name/version/_listeners/id`; textures — the identity of `Source` +
  all sampler/matrix fields; `customProgramCacheKey()`; the hook signatures. An accessor, a function, an object
  of an unknown class, an own `onBeforeRender`, an unsigned `onBeforeCompile` (or a chain with
  an unsigned link) → the material is not shared. `signMaterialCompileHook` is called by the installers:
  `applyShaderSteps` (substitutions without uniforms) and `applyWorldLight` (id of the uniform object + mode);
  wind, grass fade, fantasy glow and wetness are not signed → their materials are not shared.
  `SharedMaterialRegistry`: `openScope()` per build (sharing never crosses builds),
  `share()`, a record is removed on the `dispose` event, `audit()` recomputes the state of every
  registered material (its own texture views in full, a borrowed atlas by
  identity) and returns those changed in place. `detachMaterial` is the only copy-on-write
  (the hook as is, the program key once); `cloneMaterialFaded` now goes through it.
- `ModelBuild.ts`: the option `sharedMaterials`; after `updateBatchAppearance(…, 0)` duplicates
  are replaced with the first material that has the same key, the duplicate and only its own texture views are released
  at once, `ownedTextures` contains only the survivors; groups, order and `materialSlots` do not change.
  Pinned: the materials of moving batches (their own clock) and the passes of a submesh drawn more than
  once (the depth is equal, so the order decides, and three sorts opaque by material id).
- `WorldRenderer3D.ts`: the registry, the option only for `cache === this.#builtUnits`,
  `sharedMaterialDiagnostics()`; `Harness.ts --diagnostic`: `drawsByBranch[].renderStates` and
  `sharedMaterials` (counters + a live audit).

**Draw order.** three r185: opaque — `groupOrder → renderOrder → material.id →
materialVariant → z`, programs are not sorted; transparent — `… → z → id`, the material takes no part.
A shared material makes the groups adjacent by itself; the transparent order does not change. Only the
order of different opaque materials inside a build changes, so pixels differ only at coinciding depth,
which is why layered passes are pinned (in the 17 city builds and display 49 there are 0 such submeshes).
`renderOrder`/id were not touched.

**Release.** A shared material is an element of `built.materials` of one build; the existing
`disposeEvictedBuiltModels` releases an object once, when no remaining build
holds it; the registry forgets it on `dispose`.

### Checks

- `tsc --noEmit`: no errors in the affected files (3 remain in `PoseEngineCore.ts`, the unfinished
  work of step 17).
- The new `tests/shared-materials.test.mjs`, 18 tests: completeness of the key (every own field of
  MeshStandard/MeshBasic and of a texture, `Source`, signed/unsigned hooks, `onBeforeRender`);
  a build draws the same ranges with the same states on fewer objects; "clocked" batches
  and layered passes are not shared; sharing does not cross builds/atlases; release exactly once;
  isolation of a twin for the appearance fade, stealth (0.35), invisibility (0), ghost (0.55), the
  preview ghost, enchant glow (the block is extracted from `WorldRenderer3D.ts`), portraits, placement
  tints, `detachMaterial`, fantasy glow, a repeated `applyWorldLight`; 11 kinds of direct write
  are caught by the audit, tuning a borrowed atlas is not.
- Related tests: 565 + 67 (render, world-renderer-submission, render-cost, program-warmup,
  wmo*, character-atlas*, world/local lighting, cinematic-post, atmosphere-effects, spawn-fade,
  coalescing, portraits, resource-accounting*, vegetation-wind, ground-cover-fade, …) — 0 failures.
- Offline parity (`.runtime/perf-step18/parity-offline.mjs`): 17 city builds with sharing and
  without — 123 groups, 0 differences both by our key and by three's independent `Material.toJSON()`;
  negative control: 95 of 106 neighboring pairs are distinguishable, the key and toJSON agree on all pairs;
  materials 123 → 69; the audit is empty. Display 49 (world-crowd/movement): 4 → 3.
- **Not checked:** the pixels of the city/crowd/movement — the A/B run itself takes the screenshots; the production bundle
  (`bench/run.mjs` builds it before every run; a separate `vite build` was not started so as not to
  load the machine during the step 17 measurement); the cost of the key when building a unit (estimate: tens of µs
  per material, under the `#unitBuildBudget`).

### Expected effect (before the measurement)

City: material switches in the main pass 465 → ~411 (units 121 → ~67), draw calls 1498 unchanged,
GPU unchanged. The material switch path is ≈12% of the profile ≈1.6 ms per 465 switches ≈3.5 µs
each → **−0.2…−0.3 ms CPU (−1.5…−2.5%), FPS +1.5…+2.5%** including part of the program switches and
the alpha-test depth variants in shadows. world-crowd-64 and movement (display 49: 4 → 3): ≈0. This probably
does not reach the acceptance threshold of 5%; measuring is mandatory, as the estimate is indirect.

### A/B plan (when the machine is free)

1. `node .runtime/perf-step18/make-variants.mjs` — from the current tree: `variant-on/browser/models/ModelBuild.ts`
   (as is) and `variant-off/browser/models/ModelBuild.ts` (one branch `if ((false as boolean) && …)`, the keys are not
   computed); both sides substitute the same file.
2. `node .runtime/perf-step18/series.mjs .runtime/perf-step18/plan-step18.json` — strict, without
   `--allow-load`: city ×4 pairs (on/off, off/on, on/off, off/on), world-crowd-64 ×2, movement ×2.
3. Diagnostics (not for FPS): `npm run bench -- --scenario city --trace --diagnostic --variant <side>`
   for both sides — `mainMaterialSwitches`/`mainProgramSwitches`, `drawsByBranch.renderStates`,
   `sharedMaterials.violations` (must be `[]`).
4. Screenshots of the pairs: `node .runtime/perf-step18/pixdiff.mjs <dir on> <dir off>`; the tolerance is the step 16 noise
   (city 0 pixels, wc64 ≤1, movement ≤~100 pixels Δ1).
5. <5% or a regression/parity mismatch → roll back with `node .runtime/perf-step18/restore.mjs` (first
   `--dry-run`): `ModelBuild.ts`/`WorldLighting.ts` from `before/`, only if their hash still equals
   `AFTER_SHA256SUMS`; from `WorldRenderer3D.ts` and `bench/Harness.ts` (step 17 edits them in parallel)
   exactly the step 18 insertions are removed; `SharedMaterials.ts` and the test are deleted.

## Step 17 — 26.09: crowd poses in a Web Worker — **accepted**

**Conditions.** The owner was playing (Deadlock 1.4–5.3 cores, then WoW.exe 1.4–2.9; with worldserver and Discord
1.9–7.1 cores of external load). A strict series waited for a "quiet" machine from 18:03 and never got it (nor did the second
strict attempt at 19:14–19:16), so, as in step 16, the decision was taken from `--variant` pairs with
alternating sides and `--allow-load`; the load of every run is in its JSON. There are no commits and no `git revert`:
snapshots before the changes are in `.runtime/perf-step17/before/` (+`SHA256SUMS`). Series
`.runtime/perf-step17/series-*.json`, runner `series.mjs` (step 16 + phases, load, worker counters),
summary `summarize.mjs`. Step 18 (shared materials) went on in the tree in parallel: its changes to
`ModelBuild.ts`/`SharedMaterials.ts`/`WorldRenderer3D.ts`/`Harness.ts` were already in the tree before the first pair;
the source hashes in all 40 runs are the same except for the substituted variant file, so the pairs compare
only the worker.

**Expectation (written down before the measurements, `plan-worker.json`).** By the city profile of step 16 the poses are advance
9.1% + compose 2.9% + global sequences 1.8% + palette 2.7% ≈ 16.4% of the frame (~2.2 ms).
Expected: units 2.8 → ~1.0 ms, city CPU 13.64 → 11.8–12.3 ms (−10…−13%), FPS +10…+14%;
world-crowd-64 −8…−12% CPU; movement neutral; screenshots unchanged.

### Cross-origin isolation (needed for SharedArrayBuffer)

`Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: credentialless`. Not
`require-corp`: all of the page's loads from the gateway (8090) are either CORS (`fetch`, Three's loaders with
`crossOrigin = "anonymous"`, fonts), where the gateway already answers with `access-control-allow-origin`, or
no-cors images/sound, which `credentialless` lets through without CORP. **The gateway did not change, no restart
is needed.** WebSocket is not subject to COEP. Where:
- `vite.config.mjs`: `server.headers` and `preview.headers` (`CROSS_ORIGIN_ISOLATION_HEADERS`;
  `WEB_CROSS_ORIGIN_ISOLATION=0` turns it off). Vite on 5173 restarted itself after the config edit, so
  an open game tab has to be refreshed;
- `bench/run.mjs`: all of the bench's responses (page, bundle, workers, assets); `--no-isolation` is without them
  (always `valid=false`); the result has `browser.crossOriginIsolationHeaders`,
  `scenarios[].hardware.crossOriginIsolated`, `scenarios[].poseWorker`;
- `electron/main.cjs`: `session.webRequest.onHeadersReceived` for the page's origin, `--no-isolation`;
- `tools/serve-performance-audit.mjs` is the only server of `dist/web` in the repository (production preview).

A check in the built-in browser on live Vite: `/?legacy-login=1`, `character-lab.html`,
`framexml.html?toc=vertical`, `glue.html` — `crossOriginIsolated === true`, not one blocked
resource (framexml: 822 requests, 572 of them fetches to 8090; the only 404s are gateway answers for
missing icons, not COEP). The character in the lab and the GlueXML screen are drawn; the pose worker
starts from Vite in 53 ms. The production build (`.runtime/perf-step17/production`, the worker is
`PoseEngine.worker-*.js`) through `serve-performance-audit.mjs` is also isolated (requests with origin 4185
are rejected by the gateway's own origin list, as they were before this step). The world was not entered: live
`/auth` and `/world` are not checked.

### Design (`PoseEngine.ts`, `PoseEngineCore.ts`, `PoseEngine.worker.ts`)

- The main thread keeps what is cheap and observable: the mixer clock, the time/weight/fades of actions and their
  events (the code of `FastPoseState.advance` up to accumulation, unchanged), and the choice of path. For every unit being
  posed it writes a small job into a shared `SharedArrayBuffer` (64 MB, fixed: WebGL refuses to upload from a
  growable one) — clips/time/weights (≤8), the root and camera matrices, the clocks of the global
  sequences — and publishes it at once, so the worker computes the first unit while the main thread
  goes on to the second.
- The worker does the expensive part: the track interpolants of the computed bones, `PropertyMixer.accumulate/apply`,
  global sequences, the hierarchy, billboards and the palette, straight into the bone texture data
  (the skeleton's texture lives in the arena; `RigSkeleton.computeBoneTexture`). Clips, programs, bind matrices and
  the tables of global channels are registered in the arena once (the key is the object; release goes through a
  `FinalizationRegistry` at a safe point of the frame).
- Everything that reads the rig (an attachment in the scene pass, an emitter, a spell, a palette upload) first
  completes its job: if it is ready, it is taken; if the worker has not reached it, the page computes it itself with the same code over the same
  memory; if the worker is computing it right now, it waits up to 0.3 ms and then takes over. The result is written into the area of
  its own role (3 local areas, 2 model areas), so a late worker does not spoil the page's
  result. A frame never shows the pose of another frame: there is no one-frame delay by construction, and the
  parity test checks the same thing (a comparison in the same frame). Safe points: before the unit walk and after
  the frame is submitted (`endFrame` finishes the unread jobs and waits for the workers to go idle).
- The main thread keeps everything that `FastPose` already handed to the ordinary path (a foreign bone read,
  an additive layer, leg strafe, a portrait frame), and the rider+mount pair (its `FastPoseState`). The transition
  between the worker pose and `FastPoseState` carries the local state over (`adopt`).
- Without isolation / SharedArrayBuffer / Worker `pagePoseEngine()` = undefined, and the former path is
  unchanged. `?poseworker=0` turns the worker off in the game, `?poseworkers=N` sets 1–4 threads. A worker failure
  (an exception, `onerror`, a hang >200 ms) turns the engine off, and the rigs return to `FastPoseState`.
- One approximation, within float32: an active binding that no action drives in this step
  is mixed in Three with a stale accumulator at weight 0 (`stale*0 + original`); here
  original is written, so the difference is only the sign of zero or an ulp of quaternion normalization (in the test for this
  case 0 numbers differed).

### Parity (`tests/pose-engine.test.mjs`, 9 tests)

- One model, 140 frames of the step 15 scenario (crossfades, time scale, LoopOnce with fadeIn, stop,
  fadeOut, stop, a global sequence, two billboards, 4 frames of the ordinary path, the root moves
  after the pose): **the palette is bit-exact (Object.is) equal to `FastPoseState`**, the attachment and an explicit bone read are
  bit-exact, and against `mixer.update` they are within a tolerance of 2e-5 as in the step 15 test; after leaving the worker path the bones
  match the mixer.
- A crowd of 12 rigs × 240 frames with staggered scenarios, **2 real threads** (`worker_threads`),
  readers in random order: bit-exact equal to `FastPoseState` (2880 jobs: worker ~2800, page
  ~60–90, takeovers 3–4). With a wait budget of 0 (the page takes over everything the worker holds): 1920
  jobs, 220–241 takeovers — bit-exact.
- Switching worker ↔ `FastPoseState` every 7 frames is bit-exact; a clip with discrete interpolation
  stays on the main thread; without isolation there is no engine; a binding without weight — 0 differences.
- 11 mutations of the engine (mixing, apply, interpolation weights, globals, billboards, the palette without the root,
  the palette with a moved root, the local area, originals, repeated bone reads) — **all 11 are caught**
  (`.runtime/perf-step17/mutations.mjs` → `mutations.json`).

### A/B (`series-worker-load.json`, `series-followup-load.json`; "baseline" = `variant-noworker`)

| Scene, pairs | Baseline FPS / CPU / units, ms | Worker FPS / CPU / units, ms | FPS by pair | CPU with the load leveled* |
| --- | ---: | ---: | --- | ---: |
| city, 4 | 50.56 / 19.40 / 4.01 | 72.45 / 13.50 / 1.04 | +58, +42, +39, +35% | **−19.4%** |
| world-crowd-64, 3 | 70.68 / 13.80 / 2.51 | 82.57 / 11.82 / 0.96 | +9, +20, +21% | **−15.3%** |
| world-crowd-200, 5 | 65.42 / 15.22 / 2.98 | 68.23 / 14.35 / 1.41 | +11, −19, −2, +22, +20% | **−12.9%** |
| movement, 3 | 82.23 / 11.58 / 0.60 | 82.12 / 11.57 / 0.31 | +1, −5, +4% | −2.3% |

\*The external load changed from run to run (1.9–6.2 cores), and the raw averages carry it: in the city
all 4 baseline runs fell on a heavier load (the phases env+visuals+evict, which the worker does not
touch, are 16% slower in the baseline), in wc200 it is the other way round (both negative worker runs went at
4.8–6.2 cores, these phases are 24% slower). The column scales the baseline CPU by the ratio of these phases.
Raw averages: city +43.3% FPS / −30.4% CPU, wc64 +16.8% / −14.3%, wc200 +4.3% / −5.7%, movement
−0.1% / −0.1%. The units phase falls in all 15 worker runs (city 4.0 → 1.0, wc200 3.0 → 1.4 ms);
in every run the worker computed all the jobs (page 0, takeovers 0, waiting ≤0.2 ms over 20 s).
A quiet reference point (a 3 s smoke at 0.5 cores, `2026-09-26T18-01-09-259Z`): city 89.9 FPS, CPU 10.85 ms,
units 0.92 ms against the quiet step 16 baseline of 71.7 / 13.64 / 2.8, the same ~−20% CPU.

Movement: 10 units, there is no gain and none was expected, and there is no regression (>30 ms 42.7 → 44.3 under a load of
4–6 cores, max CPU 32.8 → 30.3 ms on average). Controls (city, 2 pairs each): the code before step 17 against
the current one without the worker (`variant-before`) — −1.6% FPS, +0.2% CPU; it also substitutes a `WorldRenderer3D.ts`
without the step 18 insertions, so this is only a reference point for the fallback being neutral. The isolation headers
(`--no-isolation`) are within the load noise (−6%, +20% by pair; +0.5% with leveling).

Screenshots baseline ↔ worker: city 0 pixels (2 pairs), wc64 0, wc200 1 pixel Δ3, movement-0 173/338
pixels Δ1, as many as baseline ↔ baseline (179/332). The city with the crowd was looked at.

**Summary:** a gain of ≥5% in city and world-crowd-64 in all pairs, in world-crowd-200 after leveling
the load, movement is neutral, the picture does not change — **accepted**. The effect is larger than expected (−19% CPU
against −10…−13%): besides 2.2 ms of poses, the palette left the main thread's submit.

Checks: `tsc --noEmit`; `tests/pose-engine.test.mjs` (9) + `fast-pose`/`render-bone`/
`rig-pose-freeze`/`animation-palette` — 22/22; 61 test files that touch
AnimatedModel/RenderBone/FastPose/WorldRenderer3D: 789 tests, 780 passed, 9 skipped (no data),
0 failures; the production `vite build` builds `PoseEngine.worker-*.js`.

### Not done / needed from the owner

- A strict repeat without external load (`plan-strict.json`: city, wc200, wc64, movement) — it never
  got a quiet machine and was stopped to free the machine for the step 18 measurement.
- The live client: the world was not entered; check the crowd's FPS with the worker and with `?poseworker=0`.
  Refresh an open tab (Vite now sends the isolation headers).
- Rider+mount stay on the main thread (rare in a crowd); the worker can be extended with the saddle chain.

## Step 16 — 26.09: the crowd and the city on the CPU — C6a accepted, unit instancing rejected, F1 accepted

**Conditions.** WoW.exe ran on the machine for almost the whole session (1.4–3.8 cores; with worldserver and Chrome
2.4–11 cores of external load). Strict runs were rejected before the measurements
(`2026-09-26T14-20-11-903Z`: 3.34 cores), and the window waiting for a "quiet" machine never came. So all
decisions were taken from A/B `--variant` with alternating sides and `--allow-load`: both sides of every pair
ran in the same conditions, and the load of every run is written in its JSON. It was quiet (0.5–1.5 cores)
only at 15:30–15:54; the instancing series fell into that window. There are no commits and no `git revert` (at the
owner's request): snapshots before the changes are in `.runtime/perf-step16/before/` (+`SHA256SUMS`), the rollback is by copying,
and the hashes after the rollback matched. Series: `.runtime/perf-step16/series-*.json`, runner `series.mjs`
(alternates the sides, repeats a run on a resource/page error, cannot select by FPS).

### City diagnostics (trace + diagnostic, under load; `2026-09-26T14-20-59-659Z`)

World submission 10.68 ms: main draws 5.94 (skinned 2.64 over 491 draws, the rest 3.30), shadow
draws 0.79 (296, all skinned), shadow other 0.56, matrices 0.87, main skeletons 0.50, other 2.00.
465 material switches, 199 program switches. Main draws by branch: units 462 (121 materials), environment 462
(255), effects 86 (85), other 19. Profile: `setProgram` 27% inclusive, of which the material switch
path (`refreshUniformsCommon`/`upload`/fog/lights) ~12%; bone palette upload
(`texSubImage2D`, 64 textures/frame) ~3%; animation (`advance`/`evaluate`/`compose`) ~9%.
There are no new programs during the city measurement. An ordinary measurement of a quiet machine (the baseline of the instancing series):
**71.7 FPS, CPU 13.64 ms, GPU 5.97 ms, 1498 calls** (P-cores, 1920×919).

### 0. C6a (single pass for unlit additive) — **accepted**

Expectation (step 13): −42% effect draws, ≥5% FPS in a scene with effects (the city has 20 of them).
A/B: `variant-base` (the tree, C6a present) against `variant-base-noC6a` (minus 7 lines of
`ModelBuild.applyBlendMode`). `.runtime/perf-step16/series-c6a-load.json`, load 2.4–4.3 cores.

| Scene | C6a on: FPS / CPU ms | C6a off: FPS / CPU ms | Result |
| --- | ---: | ---: | --- |
| city, 3 pairs | 62.52/15.65, 59.99/16.30, 62.63/15.61 | 55.64/17.61, 57.54/17.04, 57.19/17.14 | **+8.7% FPS**, CPU −8.2% |
| world-crowd-64, 2 pairs | 79.40/12.23, 77.21/12.58 | 75.14/12.94, 71.29/13.65 | **+6.8% FPS** |

Calls in city 1582 → 1499, GPU 8.04 → 6.92 ms. All 5 pairs point the same way. Screenshots on/off: city
0 pixels, wc64 1 pixel (Δ3). Commit `3b09070` stays, the step 13 decision is closed.

### 1. Instancing units of one build — **rejected** (<5%)

First the ceiling: a diagnostic ablation (not for shipping) — in every build only the first unit draws the opaque groups,
the others are hidden together with their shadows. Under a load of ~5 cores, ABAB: CPU
20.24/19.82 → 18.55/18.01 ms, calls 1498 → 1178 (`2026-09-26T14-30-42-696Z`…`14-35-57-000Z`).
The expectation from it: −1.5 ms CPU (~8%).

Implementation (`UnitInstancing.ts`, 12 tests): per build (shared material array + shadow flags) an
`InstancedSkinnedMesh` — `isInstancedMesh` + `isSkinnedMesh`, the units' palettes are rows of one
float texture, the chunk `skinning_pars_vertex` reads row `gl_InstanceID`; transparent groups and
shadows stay on the units (for the duration of the pass the casters are in a layer only the shadow cameras see), a fade/a rider/
programs that are not warm take the ordinary path; the program is warmed up as `instanced-skinned` and
is connected only when linked. Draws in city 1498 → 1276, wc64 590 → 339; city screenshots:
3.4% of the pixels, 86% of them by 1 level, max 78 on edges, average shift 0 (float order in
the shader); wc64 351/813 pixels, max 13/8. The "full" variant (shadows as instances too) — 1181 calls.

A quiet machine, 3 ABC triples of city + 2 wc64 + 2 movement (`series-inst-load.json`):

| Scene | Baseline FPS / CPU / GPU | Instancing | Full |
| --- | ---: | ---: | ---: |
| city | 71.66 / 13.64 / 5.97 | 73.42 / 13.29 / 5.68 (**+2.5%**) | 73.36 / 13.31 / 5.43 |
| world-crowd-64 | 94.24 / 10.30 / 3.75 | 97.34 / 9.92 / 3.01 (+3.3%) | 96.24 / 10.03 / 2.76 |
| movement | 119.8 / 8.01 | 99.5 / 10.63* | 101.9 / 10.67* |

\*the second movement pair fell under an external load of 5–6 cores; the first pair is 132.7 / 131.1 / 137.9.
The CPU gain is 0.35 ms at −222 draws: a call with the same material and program is cheap, and copying the
palettes plus the extra texture uploads eat the rest. This is the same conclusion as from the prototype of 22.09.
The change was removed (the hashes matched), the implementation is kept in `.runtime/perf-step16/rejected-instancing/`.
**Do not repeat** without also cutting the cost of a material switch.

### 2. F1 — program compilation inside a frame on the movement route — **accepted**

A movement trace (`2026-09-26T15-04-58-363Z`), programs linked inside a draw:
(1) at 0.4 s a `MeshDepthMaterial` with uv (the shadow of an alpha-tested caster): frame CPU 49 ms; the
warm-up had never covered shadows; (2) at 6.0 s two `MeshBasicMaterial |wmo-interior-fog-v1`: a frame of
48 ms — a new WMO room is registered in the warm-up and drawn in the same frame.
Expectation: both peaks go away, max CPU of the route −30–50%, the city unchanged.

Fix (`ProgramWarmup.ts`, `WorldRenderer3D.ts`):
- for every registered lit/opaque material the warm-up builds a depth stand-in the way
  `WebGLShadowMap.getDepthMaterial` does (side, alphaTest, map/alphaMap) and compiles it into an
  offscreen target with the world light, without fog/environment; the variants are deduplicated, ≤32;
- a new WMO room is hidden until `ProgramWarmup.isLinked` confirms the programs of all its
  run materials, but for no longer than 30 frames (after that, the old behavior); a hidden room counts
  in `wmoGroupsPending` as not yet built. The room appears 1–3 frames later.

A/B, 4 movement pairs (`series-f1-load.json`, load 5.7–8.9 cores):

| Metric | Baseline | F1 |
| --- | ---: | ---: |
| max frame CPU, ms | 60.7 / 54.1 / 77.3 / 64.5 (avg 64.2) | 44.7 / 35.7 / 39.5 / 49.5 (avg **42.4, −34%**) |
| p99.9 CPU, ms | avg 59.7 | avg **39.2 (−34%)** |
| frame at 0.4 s (depth) | +1 program, 55.8/54.1/77.3/64.5 ms | no program |
| frame at ~6.0 s (WMO) | +2 programs at the draw, 60.7/53.9/65.2/63.3 ms | 2 warm-up programs over 2 frames, 16.7–27.8 ms |
| FPS / CPU avg | 59.14 / 16.20 | 60.85 / 15.73 (+2.9%) |

Frames >30 ms are set by the external load (192 → 186 intervals), not by compilation. City, 4 pairs
(including the reverse order): 34.87 → 34.90 FPS, neutral, no programs during the measurement (80 instead of 66
because of the depth variants, all created during preparation); wc64 1 pair 39.6 → 43.2 (load noise).
Screenshots: movement 27/502 pixels with Δ1 (baseline against baseline is 99 pixels Δ1), city 0.
In the F1 trace (`2026-09-26T15-59-19-005Z`) all new programs are created by the warm-up (`compile`), not
one in `render`. What remains is a warm-up program at ~5.7 s: a frame of 29–41 ms in both versions
(building the shader and `compileShader` on the main thread); the next step of F1 is to split it or move it
to an idle frame.

Checks: `tsc --noEmit`; source tests 240/240 (warmup, submission, render-cost, readiness,
WMO residency/materials, shadows, lighting, glow/god rays, animation, fast-pose, spawn fade);
the new `tests/program-warmup-shadow-depth.test.mjs` (5).

### Not done / needs the owner's decision

- **A strict repeat** of C6a and F1 without external load (`npm run bench -- --scenario city` and
  `movement`): both were accepted from alternating pairs under load.
- **Material switches** (465/frame ≈ the number of visible materials, opaque is already sorted by id; the switch
  path is ~12% of the profile): they can only be reduced by merging identical materials of different builds/WMOs
  (texture + blend + flags). Estimate −0.5–1 ms (4–7%), it affects animated batches and caches.
- **Poses in a Worker** (C): `units` is 2.8 ms of 13.6. `SharedArrayBuffer` needs cross-origin isolation:
  the page (Vite 5173 dev and production) — `Cross-Origin-Opener-Policy:
  same-origin` + `Cross-Origin-Embedder-Policy: require-corp` (or `credentialless`); the responses of gateway
  8090 are already CORS (`access-control-allow-origin`), no-cors loads need
  `Cross-Origin-Resource-Policy: cross-origin`; `electron/main.cjs` can set the same headers
  through `session.webRequest.onHeadersReceived`. Without SAB, the transfer goes through `postMessage` with the
  pose delayed by a frame. This is an architectural decision, it was not done.
- Palette uploads (`texSubImage2D` ×64, ~0.3 ms) are below the 5% threshold.

## Step 15 — 24.09: a crowd without animation stutter, the original FrameXML interface

The owner's complaint after step 14: the crowd is faster only on P-cores, and creatures at the screen edge
and far away have "jerky" animation. This is the pose LOD (full rate only within 16 yards, 6 in a crowd,
and 8–20 poses/s beyond). The second request: the original interface (FrameXML) is slow, the character's
stats do not arrive in places, and tooltips have no style.

### The crowd

1. **`RenderBone` is back in V8's fast mode.** The lazy Euler of step 14 redefined `rotation`
   through `Object.defineProperty` on the instance, which moves every bone to dictionary mode
   (`%HasFastProperties` = false), and any read of `position/quaternion/matrix` becomes a
   hash lookup. Offline, 64 real city models, full rate: the ordinary path 9.3 → 6.0 ms.
   A test checks that the bone's properties remain data properties.
2. **A flat pose (`FastPose.ts`) for the crowd.** The same clocks, interpolants and `PropertyMixer.accumulate`
   of Three, but only for the bones that are drawn or read (the palette + attachments + emitters
   and their ancestors: a guard has 148 of 228), without writing to `Object3D` and without a scene walk; the hierarchy
   is composed in a Float64Array in parent order, like `calculateBoneMatrices` in
   `CPPClientExample/wowee`. Billboards, global sequences (`writeGlobalSequenceLocals`) and
   the mount (the saddle first) are in flat data. Bone objects are reread only when the set of
   active bindings changes or after the ordinary path. What falls back to the ordinary path: a foreign read of a bone outside the
   program (permanently for that model), an additive layer, leg turning while strafing, a portrait frame.
   A test compares the palette, an attachment and an explicit bone read with `mixer.update` over 140 frames
   (crossfades, time scale, LoopOnce, fadeOut, stop, return to the ordinary path); 8 mutations are caught.
   Offline, 64 models: 1.6 ms against 6.0 ms of the ordinary path.
3. **Pose LOD after WoWee's scheme:** every frame within 45 yards, 30 poses/s up to 90, 20 poses/s beyond
   (it was 16/6 yards and 8–20 poses/s). The city now has 64 poses per frame instead of 26–32.

City A/B (`--variant` with the old LOD and the ordinary path, both sides with fix 1):
E-cores 20.49/20.73 → 20.02/19.86 ms CPU (47.7/47.1 → 48.7/49.2 FPS); P-cores 11.30 → 11.09 ms
(86.1 → 87.8 FPS). Relative to step 14: E-cores 22.07 → ~19.9 ms, P-cores 13.0 → 11.1 ms.

### FrameXML

Test stand: `bench/framexml-probe.mjs` (the dev page `framexml.html?toc=vertical` — the same set
of files that is mounted in the world, on a "canned" world; headless, no FPS limit).
At idle: **28 → 307 FPS**, the renderer's `sync` 24 → 1.0 ms/frame, Lua handlers 6.3 → 0.6 ms/frame.

1. **Incremental rendering.** A frame has a `renderVersion`, the bridge has structure and geometry versions,
   and every notification names the frame and the kind (paint/layout/structure). `syncFrame` reapplies
   only what changed (and the subtree of what changed); hidden subtrees and the cleanup of removed ones run only
   on structural changes, and remeasuring anchors/scroll/accessibility only on geometry changes.
   Repeating a value (`Show` of a shown frame, `SetAlpha` with the same alpha, `SetText` with the same text and so on)
   no longer notifies. Before, one pulsing alpha redrew the whole tree every frame.
2. **Calling a handler without writing 11 globals.** `__glueInvoke` wrote and restored
   `this/event/arg1..9` in `_G` on every call (a write in fengari is ~3.4 µs), and reads of `nil` globals
   went through the "floor of stubs" metamethod with a regular expression. For the world (`implicitGlobals: "referenced"`)
   these globals go only to handlers whose source mentions them, to functions not from the stock
   corpus and to addon frames (in the FrameXML corpus `this` is only in LocalizationPost.xml, there is no `argN`);
   glue screens are as before. `ActionButton_OnUpdate` 0.18 → 0.007 ms.
3. Cooldowns: the tick skips hidden and idle ones; texture paths are cached without a `new URL`
   exception on every application; in the "addons only" mode the rectangles of the native windows
   are measured when visibility changes and at most 4 times/s instead of three forced layouts per frame.

**Character stats.** The stock `VARIABLES_LOADED` does `strupper(UnitClass("player"))`;
if the interface came up before the player object, the handler failed, the CVars that select the panels
stayed empty, and `UpdatePaperdollStats` did not fill a single row until the end of the session. Now
the panel CVars, until an explicit choice, answer with the class default at the moment of reading, the mount in the world
waits for the player object (up to 5 s, without blocking), and a failure of the `/dbc/character-stats` catalog does not bring the interface down.
A test with a late class fails on the old code.

**Tooltips.** The original's colors (the title's quality, green "Equip:" («Если на персонаже»), red
unmet requirements, gold description and flavor text, colored fragments like
`|cff…|r`), `SetText` with a color, `AddDoubleLine`, `AppendText`, `SetMinimumWidth`, `SetUnit`
(the name in the `GameTooltip_UnitColor` color, the guild, the level line by the client's templates with positional
arguments), `SetHyperlink`/`GetItem`/`GetSpell`, auras, merchant/loot/quests/trainer/forms/
pet through links. A spell action shows the full spellbook tooltip (cost,
time, description). `UberTooltips = "1"` by default, as in the client: a button's tooltip is in the lower right
corner and not on top of the bar.

Checks: `tsc --noEmit`; the full `test:source` — 4060 tests, 0 failures after correcting one
expectation (the tooltip anchor under `UberTooltips`), 20 skipped; the production `vite build` passed.
5 tests that "kicked" a recalculation by repeating the same value are updated: now `bridge.touch()`.

### Not checked

- The live world: FPS of the crowd and of the interface in the game, stats on a real character (needs a login).
- `SetUnit`/aura tooltips on live data; the full spell description is visible only with a world.

## Step 14 — 24.09: the city, the hybrid CPU, hitches while moving

The live recordings of 22–23.09 were analyzed with `bench/analyze-live.mjs`. The recording of 23.09 07:40 (1920×919,
lightingQuality 2): 36.5 FPS, CPU 26 ms, renderer 24.7 ms, GPU window 11.4 ms, 1175 draw calls.
The regular `world-crowd-64` on the same code gave 165 FPS / 5.7 ms: the bench did not reproduce the city.

**The new `city` scene** (`bench/city.json`): the Trade District of Stormwind, 128 units
of 17 displayIds (64 are admitted), 1920×919, the settings of the live recording. 1290 draw calls, 64/64.
On P-cores: 75 FPS, CPU 13.0 ms, GPU 4.8 ms.

**The main cause of the gap "bench ↔ game" is E-cores.** The same `city` pinned to E-cores
(`--cpu-class slowest`): 44.4 FPS, CPU 22.07 ms, GPU window 9.4 ms (it includes CPU waits).
The phases on E-cores match the live recording: submit 14.7 (live ~15–20), units 3.7 (3.0–4.2),
visuals 1.5 (1.9–2.1), env 1.2 (1.1–1.8). An i7-12700KF under Windows 10 19045 without Thread Director:
logical CPUs 0–15 are P-cores (mask FFFF), 16–19 are E-cores. This is a setting of the owner's system,
not code; the check is to start Chrome with `start "" /affinity FFFF chrome.exe`.

**The second source: the original FrameXML interface.** The recording of 23.09 03:57: the game loop is 6–12 ms,
but `FrameXmlWorldMount.step` is 50–70 ms per frame, of which ~22 ms is forced style/layout
(`longAnimationFrames[].scripts`). 14 FPS in an empty location. It was not fixed in this step.

### Changes (the picture does not change)

1. `RenderBone`: a bone's Euler angles are solved lazily on a read. A quaternion write by the mixer
   no longer calls `setFromQuaternion`. City profile: 0.46 → 0 ms/frame.
2. `skinDemandFor` + `RenderBone.skinBranch`: bone branches without vertices of drawn geometry
   and without attachments are not walked in `updateMatrixWorld`, and the palette updates only weighted bones
   (a guard 105 of 228, a wolf 31 of 68). Explicit `updateWorldMatrix` (emitters, spells,
   billboards) works as before; `setPoseFrozen` does not touch such bones. Profile: palettes
   1.18 → 0.64 ms, multiplyMatrices 0.39 → 0.24, applyGlobalSequenceBones 0.41 → 0.23.
   A/B `--variant` (3 pairs, CPU ms): before 13.15/13.72/13.41, after 12.75/14.28*/12.83
   (*external load of 0.96 cores), a gain of ~0.4–0.6 ms, ~4%.
3. `TerrainSplat`: alpha/index/mccv are decoded by `createImageBitmap` off the main thread
   (`flipY`, no premultiply, no color correction). Before, an `<img>` was decoded again at the first
   WebGL upload: `initTexture` of a 1024² alpha map 11.5–14.3 ms, `Decode Image` 6–9 ms in the trace.
   All 44 cached splat textures matched byte for byte (`.runtime/perf-2026-09-24/splat-decode-parity.mjs`).
   The `movement` route: frames with a terrain phase peak 8 → 1.
4. `GroundCover`: a cache of grown cells (`createGroundCoverCellCache`); on a repeated build the field
   matches a fresh one exactly (a test over 12 steps with late-loading heights and a budget). Culling by
   squared radius, the grass `boundingSphere` is not recomputed (frustumCulled=false).
   A grass rebuild that falls on the same frame as an environment recomputation waits one frame (not two in a row).
   The `movement` route on P-cores, both runs with the profiler (`11-02-33` → `11-24-18`):
   the grass rebuild median 4.2 → 3.1 ms, and it no longer coincides with the environment (it was +3.5–5 ms);
   frames with CPU >12 ms 53 → 24, >16.7 ms 12 → 6; intervals >20 ms 14 → 5; terrain peaks >5 ms
   8 → 0; 1% low 48.5 → 62.7 FPS; p99 14.7 → 12.5 ms.
   Screenshots: 379/5/3 pixels with a difference of ≤13 — thin tufts at the fade boundary of the field
   (the rebuild moment shifts by a frame); the splat decode matches byte for byte.

Checks: `tsc --noEmit`; the full `test:source` 4055 tests, 0 failures, 20 skipped (no data);
the new tests catch mutations (lazy Euler, branch skipping, the palette, NaN grass cells, the postponement);
the production `vite build` in `.runtime/perf-2026-09-24/production` passed (the earlier warnings).

### Tools

`bench/run.mjs`: `--allow-load`, `--variant <dir>`, `--cpu-class slowest`; cache preparation does not
depend on the CPU policy. `Harness.sceneStats` / `textureUploads` in `--diagnostic`.
`WorldSubmissionCapture` counts material and program switches (city: 457 and 199 per 1265 draws).

### What remains

- Check on the live client with Chrome on P-cores: the expectation is ~60 FPS in the same crowd.
- FrameXML: remove the layout thrash in `FrameXmlDomRenderer` (reads of `offsetWidth`/`getBoundingClientRect`
  between writes) and measure `bridge.tick`.
- The city on P-cores: submit 8.5 ms (draws ~4 ms, 457 material switches), animation ~2.3 ms.
- The grass rebuild of ~3.5 ms: the instance matrices can be cached by cell.
- First uses of shader programs still block `GetProgramiv` for 7–27 ms.

## Step 13



**Step 13 — C6a is implemented and checked visually; acceptance by FPS is blocked by the load.**
The journal was reread in full before the step; step 12 is committed as `e3445f7`.
One change to be tested: forceSinglePass for unlit additive without depthWrite.
First a diagnostic test stand with real WVM/textures/animations, the original
and the candidate policy in one scene: different angles/phases, fog, fade, an occluder,
counters of draw calls and of calls to customProgramCacheKey (getParameters).
Expectation: 2 →1 draws per suitable DoubleSide material, 2 →0 repeated builds
of the program parameters in a warm frame. The images must match visually.
CPU probes under the current load are diagnostic; acceptance needs ≥5% of full
comparable FPS and both mandatory scenes. Do not change shipping code before the check.

The check of the mechanism is finished: `2026-09-20T14-28-32-016Z`, command
`npm run bench -- --additive-probe`. 36 instances of six real effects,
skeletons, 156 particle emitters and 24 ribbons; 36 angles/phases with spawn fade and fog.
In all 36 cases the image matched exactly; the negative control, hiding
additive, changes at least 11697 pixels, so the check does not compare empty pictures.
Draw calls 644 →368 (−42.86%), repeated builds of program parameters 600 →48
(−92%). Diagnostic submit mean 9.96 →3.88 ms, p50 9.90 →3.90 ms;
this is the CPU of isolated effects under external load, not the FPS of the whole game.
Two hundred separate rigs without effects do not exercise this cause.
The first probe `14-25-54-241Z` used a linear readback for the PNG: do not pick its times
as the best ones. Only the diagnostic target was corrected to the sRGB/RGBA8
of the world context, and a negative control was added; the final check is above.

The mechanism and the equivalence are confirmed for the assets checked. The next
minimal change inside this step: the shared applyBlendMode turns forceSinglePass on
only for MeshBasic additive One/One or SrcAlpha/One with AddEquation and no separate
alpha blending. It will cover both the mesh and the particle/ribbon path without changing geometry,
textures, animations or quality settings. The expected full gain in a crowd saturated
with effects is ≥5%, but the share of such materials in a live scene cannot yet be computed
from the capture available. Acceptance by FPS remains a separate mandatory check.
The ordinary full baseline before the change, `2026-09-20T14-29-23-967Z`, was rejected before the measurements:
8.23 external CPU cores. Under load correctness can be checked, FPS cannot be accepted.

The candidate is implemented as one change of 7 lines in ModelBuild.applyBlendMode.
The strict tsc --noEmit passed; 101 source tests passed, 9 legacy asset tests
were skipped because the unpacked v264 models are missing, failures=0.
A repeat with the current policy, `2026-09-20T14-32-18-371Z`: shippingPolicyMatchesPrototype=true,
36/36 images are exact, the counters are again 644 →368 and 600 →48. CPU 10.13 →3.88 ms
(diagnostic; external CPU 9.43 →8.03 cores). A gain in world FPS is not established.
The full diagnostic run `2026-09-20T14-33-14-974Z` is finished: movement,
crowd-10/50/200 and world-crowd-200; there are no page/asset errors and no new assets in
the measured sections. **11/11 PNGs match exactly** with step 11, including two
fresh world angles; `.runtime/perf-step13-visual-comparison.json`.
The FPS values themselves are not comparable: the profiler/diagnostic are on, the external load is above the threshold
in all five scenes; valid=false/comparable=false. Plain crowd keeps
40/200/800 calls: without additive effects this change reduces nothing.
World crowd 488 →474 calls; this is not equivalent to a real scene with 39 effects either.
The diagnostic figures are kept in the common table; they must not be declared a regression
or an improvement caused by this change. Effect probe summary: `bench/additive-single-pass-reference.json`.

The Vite production build passed (the earlier warning about large chunks), log
`.runtime/perf-step13-build.log`. The dev endpoint ModelBuild.ts answers HTTP 200
and contains the new policy. The images of the effects and of the world angle were looked at.
The ordinary `npm run bench -- --label step13-additive-ordinary` after the change:
`2026-09-20T14-40-30-286Z`, rejected before the measurements, external CPU **8.04 cores**.
The ordinary before/after runs have 0 measured scenes: there is no comparative FPS.

Decision: keep the specific checked candidate as a separate commit, **do not count it
as an accepted optimization by the 5% rule and do not announce that 60 FPS is reached**. Do not start the next
optimization until this one is decided. Acceptance/rollback needs a comparable
full measurement without external load; compare the current state with exactly
the seven C6a lines removed (hold F1a and the user's changes constant).
The snapshot before C6a is `.runtime/perf-step13-ModelBuild.before.ts`, the exact delta is
`.runtime/perf-step13-edit.json`; the check that the user's code is preserved is
`.runtime/perf-step13-stage.mjs`. The real FPS after the change is not recorded yet.
The threshold did not change, no other processes were stopped. The task criteria remain open.

### Finished step 12

**Step 12 — a new live recording is analyzed; the main cost is localized in draw submission.**
The journal was reread before the step. The user provided
`webclient-performance-2026-09-20T14-09-14.json` (60.03 s, 1227 callbacks).
A summary without game data: `bench/live-crowd-20260920.json`, with the SHA-256 of the source inside.
To repeat: `node bench/analyze-live.mjs <capture.json> <report.json>`.
The script analyzes the input as data and does not carry over free text, network addresses or
settings unrelated to graphics. Product code does not change in this step.

Actual result: **20.44 FPS**, 1% low **8.25**, p99 RAF **111.10 ms**; all 1226 available
inter-frame intervals are >30 ms. The full callback: mean 46.66, median 43.60 ms.
After the first 10 s it stays at 20.73–22.15 FPS; this is a constant load, not only the start.
114 world samples: mean 30.53 ms, of which **main draws 14.35**, matrices 6.47,
main skeletons 3.87, shadow skeletons 0.90, shadow draws 0.70, shadow other 0.76,
other 3.47 ms. The intervals exclude nested time; the sum error is 0, failed=0.
Main draws: median **1333**, of which **639 skinned**; the median total is 1470 calls,
1.35M triangles, 64 units, 62 gameObjects, 39 effects. A skinned draw does not equal an NPC:
effects and environment models may be among them, the recording does not distinguish the owners.
The detailed cpuSections still store only the 240 slowest callbacks.
In them pose mean is 11.88 ms, portraits 0.12 ms: portraits do not explain the main drop.
GPU rolling p50 median is 15.33 ms; these are deferred windows, not paired frame measurements.
The main-thread callback dominates the GPU, but the synchronous draw CPU includes driver waits.

There are only 2 new shader programs, in warm at 2.99 s. The long callbacks at 6–9 s
have no growth in programs. F1 from movement does not explain the constant 20 FPS of this recording.
The old recording was 2560×1279/1160 calls, the new one is 1920×919/1470 calls; 19.04 →20.44 must not
be announced as a speed-up from the latest changes. The conditions and the content differ.
Even removing the main draw CPU completely would leave a callback of about 32 ms: 60 FPS
cannot be promised from this change alone. The next check should be aimed at the real draw path.

A specific open candidate, C6a: double-sided additive MeshBasic materials.
Three 0.185.1 WebGLRenderer.renderObject makes two passes, BackSide/FrontSide,
with two needsUpdate/getProgram per object per frame. ParticleRender sets
DoubleSide and calls the shared applyBlendMode; about 8/10 emitters in the original audit are
additive. The recording has 39 effects, but the share of these materials is not measured yet.
Check forceSinglePass only for unlit One/One and SrcAlpha/One without depthWrite:
the expectation is −50% draws and shader state switches for a suitable material,
the target full gain is ≥5%; the actual number of such materials is unknown.
Do not touch ordinary alpha blending, blend-add, or lit/depth-writing materials.
First a separate check of the mechanism and of visual equivalence on real assets,
then a decision on the minimal change. Matrices/animations remain the second priority;
do not repeat the rejected C1/C2/C5.

Measurement of the current external CPU: 7.98 cores (Diablo IV 7.04, worldserver 0.94).
An ordinary A/B stays blocked by the conditions; other processes were not stopped,
and the harness threshold was not lowered. This is not an established cause of the historical 20 FPS.
The goals are not reached. The recording received closes the request of step 11; do not ask for another
one like it before the specific mechanism is checked.

### Finished step 11

**Step 11 — world submission diagnostics are ready; an up-to-date recording of a real crowd is needed.**
The journal was reread before the step. C5 was rolled back with commit `db90f26`; 64 tests and the types passed.
One diagnostic change: WorldSubmissionCapture is switched on by the existing live
recording and measures the world pass once every 500 ms. Seven non-overlapping CPU intervals:
matrices, mainSkeletons, mainDraws, shadowSkeletons, shadowDraws, shadowOther, other.
The actual GL draw counts are taken from renderer.info; there are no additional GL queries.
The intercepts are installed only for the duration of one synchronous call and removed
through finally. Without a recording there is no sampler. The data already go into the existing
JSON: events.checkpoints[].renderer.worldSubmission; ageMs gives the age of the sample.
This is a meter of the cause, **not a new optimization and not proof of an FPS gain**.

A specific way in which the harness is unrepresentative was found: the historical live crowd has
64 units and a median of 1160 calls at 2560×1279, lightingQuality=2 (24 shadow casters,
shadow map 1024). The additional world-crowd has 64 active units and a median of 488 calls,
1280×720, lightingQuality=1 (12 casters, map 512), uniform HumanMale without a HUD,
network state, real gear and the activity near the tavern. The same number of
NPCs or a similar 20 FPS does not make these loads equivalent.
A summary of the old recording with its SHA-256: `bench/live-crowd-reference.json`;
it is explicitly historical=true, comparableToCurrentCode=false.

The ordinary full run `npm run bench -- --label step11-capture-disabled`:
`2026-09-20T13-37-11-710Z`, rejected before the measurements, external load 7.13 CPU cores.
This limits benchmark comparison, it is not an established cause of the user's 20 FPS.
The full diagnostic run plus the world stress:
`npm run bench -- --scenario movement,crowd-10,crowd-50,crowd-200,world-crowd-200 --trace --diagnostic --label step11-world-submission-breakdown`.
JSON `2026-09-20T13-39-21-579Z`: all five scenes ran, there are no page/asset errors,
valid=false/comparable=false because of tracing/diagnostics/external load. The FPS in the table
is not compared with the baseline or with the old game recording for accepting optimizations.

39 world samples: the average instrumented world pass is 21.44 ms, of which
matrices 8.35, main skeletons 4.96, main draws 4.15, shadow skeletons 1.07,
shadow draws 0.45, shadow other 0.66, other 1.81 ms. The sum error is **0**, render
errors **0**; installing/removing the hooks takes 0.036 ms on average. The inner timer calls
are part of the intervals and may affect the JIT; these times serve to localize the cost, not for A/B.
`.runtime/perf-step11-submission-summary.json` keeps the breakdown. Do not carry
these proportions over to a real crowd before it is recorded; the repeated palette update in shadows
is so far only an observation on the bench, not a chosen optimization.

Checks: the strict tsc --noEmit and 20 related source tests pass. A separate
WebGL QA: 64 skeletal objects with shadows, 18 changing poses/angles — all pixels,
bone palettes and draw counts match, the intercepts are restored, console errors=0.
`.runtime/perf-step11-browser-result.json`; the control images were looked at.
All **11/11** screenshots of the game harness match the corresponding
baseline bit for bit (the original nine and two fresh world-200); this includes the C5 rollback.
`.runtime/perf-step11-visual-comparison.json`. The production Vite build passed; the existing warning about large chunks remains.
Log: `.runtime/perf-step11-build.log`.

Vite 127.0.0.1:5173 already serves the updated Loop/WorldRenderer3D/WorldSubmissionCapture
(HTTP 200). The browser tools available show only an empty in-app browser;
the user's game tab is not accessible. The seven JSON files found in Downloads were created
before the latest changes; the newest is from 23:17:15 UTC of the previous day. So the current
live FPS and its main cost are not measured now. The next input needed:
refresh the game page, in the same crowd at 20 FPS turn on O → "Record freezes (60 s)" («Записать фризы
(60 с)»), close the O window, stay in place and save the JSON to Downloads. Then
analyze worldSubmission together with the full frame, and only after that choose one change.
The goals of 0 frames >30 ms / 60 FPS are not reached yet and are not declared met.

### Finished step 10

**Step 10 — C5 is rejected after the user's check; back to diagnosing the live client.**
The user reports: in the same large crowd it was about 20 FPS, it stayed about
20 FPS, there is no noticeable effect. This is an observation, not an instrumental A/B; a numeric
gain of ≥5% is not proven. C5 is rolled back through git revert in a separate commit,
without another attempt to "push it through". The correctness checks of step 9 remain in force,
but fewer operations do not replace an FPS measurement. The fix of screenshot
reproducibility in bench stays. The user's unfinished changes are preserved.
After the rollback the strict tsc --noEmit and 64 source tests of animations/matrices/
world submission/hidden units pass. This rollback does not stand in for a new FPS measurement.

The next diagnostic step must check the main game frame and how similar the
load is: the harness does not run Loop/HUD/network, contains uniform HumanMale,
1280×720 and lightingQuality=1. The last saved game recording is
webclient-performance-2026-09-19T23-17-15.json: 2560×1279, lightingQuality=2,
64 units, a median of 1160 draw calls, 19.04 FPS and a CPU average of 49.39 ms.
This recording is from BEFORE the latest changes, it does not confirm that they work.
The 240 saved slow callbacks show on average render.submit.world
31.36 ms and render.units.pose 10.78 ms; a selection of slow frames is not the
average of all frames. UI and layout are present, but this recording does not confirm
them as the main cause. The cost of world submission has to be localized on a
comparable load, and a new recording of the actual problem scene is needed.

### Finished step 9 (the decision was revised in step 10)

**Step 9 — C5 was implemented and checked for correctness; rejected in step 10.**
The journal was reread before the change. Step 8 is recorded in commit `c614ae0`.
One optimization: an optional deferred update in applyBillboardBones only
for unit/mount; a bone request for a spell attachment updates the needed chain explicitly.
Portraits, scenery and the ordinary contract of applyBillboardBones keep the current mode.
A check of the consumers: effects already call root.updateWorldMatrix(true,true),
positional spell anchors update the root, a portrait copies the local pose into a separate rig.
Expected: −11400/14592 walks on 50/64 rigs, CPU −10–20%, world FPS +11–25%.
Comparison of images/counters: `2026-09-20T12-43-07-995Z`; accepting the FPS needs an
ordinary full npm run bench at an admissible external load. Do not bypass the 5% threshold.

Only C5 is implemented. The strict tsc and 81 source tests pass, including 12 new checks:
120 frames, nested spherical/cylindrical billboards, mount/rider, global sequences,
strafe, attachments, pre-render spell/particle queries and hidden UnitSceneGroups.
The skinning matrices match exactly, world matrices are checked with a tolerance of 1e-9.
The full `npm run bench -- --label step9-c5-full` (`2026-09-20T12-49-22-784Z`)
was rejected before the measurements: 8.05 external CPU cores. The threshold was not changed.
The full diagnostic run `2026-09-20T12-51-14-850Z` passed the four original scenes:
**9/9 screenshots matched bit for bit**, there are no page/asset errors.
It is not an A/B: the external load after the scenes was 5.54–8.53 CPU cores, plus the profiler.
`2026-09-20T12-55-03-599Z` checks the in-game world-crowd:

| Objects / active rigs | updateMatrixWorld before → after | updateWorldMatrix before → after | Total reduction |
| --- | ---: | ---: | ---: |
| 50 / 50 | 11502 → 11502 | 13180.36 → 1780.38 | 46.19% |
| 200 / 64 | 14694 → 14694 | 16848.35 → 2254.97 | 46.27% |

This is **the number of operations, not a percentage of FPS gain**. The diagnostic FPS of 24.19 → 33.33
and 28.73 → 21.89 cannot accept/reject C5: the external load changed,
after the candidate it was 8.01/8.95 CPU cores. All such JSON files remain incomparable.

Two shots after the fly-through differed in 408/427 pixels (the far background; 19 pixels
of characters by only one channel level). A control before C5 with **the same sourceHash**,
`2026-09-20T13-01-14-569Z`, itself differs from the old world-200 by 656 pixels:
the environment's admission state after a fly-through depends on the RAF history, so this is not a reliable
null check of a visual regression. For world-crowd the runner now recreates
the prepared scene before the shots and writes screenshotPolicy; different policies
are not compared. The measured section did not change, the four original scenes keep
their former shots. The JS runner passes node --check.

Independent fresh scenes: before `2026-09-20T13-06-12-985Z`, after `2026-09-20T13-08-29-209Z`.
3/4 PNGs matched bit for bit; world-200 from the reverse side has 11 pixels with max delta=1
out of 255 (mean channel delta=0.00000434). There are no visible changes. Together with the original
scenes 13 angles are checked: 12 exact matches and one such minimal remainder.
Report `.runtime/perf-step9-fresh-visual-comparison.json`. The control was built with a read-only
substitution of snapshots of two files from before C5; the working sources were not switched.

Candidate C5 is kept as a separate commit with these data and **is not declared an accepted
optimization by the 5% rule**. Do not start the next optimization before a comparable A/B.
F1a remains a separate, unchanged, uncommitted delta of step 7.
The last check after closing the test Chrome: external load 8.44 CPU cores,
of which Diablo IV 7.12. Free conditions for an ordinary A/B have not come yet;
third-party processes were not changed. The goal of 60 FPS and the absence of long frames are not confirmed.

### Finished step 8

**Step 8 is finished — diagnostics of a large number of NPCs in the real world.**
The user notes that movement improved, but a crowd gives about 20 FPS. Step 7 was left
without acceptance by A/B; its two lines stay constant while NPCs are investigated.
The repeat `2026-09-20T12-20-52-660Z` was again rejected before the measurements: 9.06 external CPU cores.
Extend the harness with an additional world-crowd scene, keeping the four original scenes.
Check the contribution of the real admission/shadows/world passes on 50/200 input objects
(do not change the limit of 64). A substantial CPU cost of units/submit is expected; the original
hypothesis about updating hidden retained NPCs already has the UnitSceneGroup protection and is not
considered a confirmed cause. A diagnostic trace under load is allowed only
with an explicit comparable=false mark; do not take its FPS as an A/B.
There are no renderer changes in this step. After the diagnostics comes one optimization of animations/skeletons.

Result: the additional scene is implemented, the types and 2 metric tests pass.
Trace `2026-09-20T12-26-35-705Z` showed repeated walks through updateWorldMatrix;
the image check found an error in the preparation: the admission time stayed in the future
after the return from the last angle to the start. In the new world-crowd only, the preparation now
uses time 0, and the measurement/shots come after the five-second fade. The original four scenes
did not change. The control angles of the additional scene are opposite sides of the circle.
The corrected trace `2026-09-20T12-39-29-017Z`: world-50 CPU 37.59 / GPU 7.67ms;
world-200 CPU 49.59 / GPU 7.42ms. External load 3.32–10.27 CPU cores,
**valid=false/comparable=false**, these FPS values are not a baseline for accepting a change.
50 rigs: 11502 updateMatrixWorld + 13182 updateWorldMatrix bone calls/frame;
64 active of 200: 14694 + 16849 respectively. ~133 hidden UnitSceneGroups
really cut the walk off and do not update another 133 skeletons.
The picture of the first angle of the corrected scene was looked at: the crowd is present.
The final control `2026-09-20T12-43-07-995Z` keeps two opposite angles
from before the change of the renderer code. The images were looked at, the models and the environment are present.
World-50: 24.19 FPS / CPU 40.58ms / GPU 6.53ms; world-200: 28.73 / 34.18 / 5.65ms.
The number of walks is practically unchanged (13180/16848), but the FPS wanders together with the external
load (9.46/5.22 CPU cores afterwards). This is further confirmation of why such
timings cannot be used to accept an optimization. The source of the visual/count reference:
`bench/results/2026-09-20T12-43-07-995Z.json`; a run with --trace --diagnostic.

### Unfinished step 7

**Step 7 — F1a: the main skeletal model is not registered in the warm-up.**
Trace `2026-09-20T10-31-12-882Z`: the original opaque skinned Standard is missing among
the prepared programs; it appears at render after the fade, together with depth.
`#useSkinned` indeed does not call registerObject, unlike the neighboring paths.
One change: register instance.root after installing it, before borrowing the fade materials.
Expectation: remove the opaque link from the first peak (max CPU −30–70ms), >30ms 4 → 2–3;
depth and the later surface/foliage variants remain separate causes.
The main criterion is a ≥5% reduction of the maximum CPU duration without a regression of FPS/picture.
The first comparison run `2026-09-20T10-34-23-162Z` is not accepted for the A/B:
during the stress a considerable external load from Diablo IV (PID 31420) was observed, a measurement after the run gave 7.05 CPU seconds
per 2 wall seconds and an 11.9 GB working set. Movement had time to give max CPU 123.8 → 80.5ms,
but crowd-200, whose path did not change, fell 32.57 → 16.91 FPS. The structural `valid` of the JSON
checks assets/errors, not the external load; here **the comparison conditions are violated**.
9/9 images matched; 22 warm-up/fade tests and the strict types passed.
The step stays open until there is a comparable measurement. Do not change the other application.
After the check, `comparisonReview` was added to the first candidate's JSON and
`comparable=false` was set explicitly; the original samples, metrics and hashes are not changed.
The game process was started at 10:19:48 UTC, before the new baselines; the exact moment when its load grew
was not recorded, so a causal link with a specific frame is not proven. A repeated
measurement of the load gave 9.27 CPU seconds per 2 wall seconds. What is needed is control of the load around
the next A/B runs, not picking results by FPS.
The comparison baseline is step 5; the CPU profile is pinned and checked by step 6.
The original profile without affinity is not used for accepting new optimizations.
The rejected C1/C2 do not come back. At the end of step 7 the only uncommitted change of the task
in shipping code is the F1a model registration; it is not yet accepted on performance.

At 11:02 UTC the external load sensor was fixed: walking the processes itself took up to 12 seconds,
while the old denominator counted only the two-second sleep. So its numeric estimates
(including the 8.85 above) must not be considered exact. Now every PID has its own pair of CPU/time
samples. A repeat after the fix: 9.86 external CPU cores, of which the game is 8.61; the interval of its
samples is 10.68s, the whole walk 14.56s. The blocker is confirmed by the fixed sensor.
This is a fix of the harness outside the measured frames, not a renderer optimization.

A repeat of the full command with the fixed sensor:
`npm run bench -- --baseline bench/results/2026-09-20T10-22-26-361Z.json --label step7-opaque-warmup-load-check`.
`2026-09-20T11-14-30-428Z`: **valid=false, comparable=false, 0 scenes**, external
load 9.05 CPU cores. Watching for 15 minutes did not find a free CPU.
No new optimizations were added to shipping code: without a comparable result step 7 cannot be
finished and accepted/rejected by the 5% rule. The goals are not reached yet.
To continue, the first full run of this command without a competing
load is needed; the working sensor checks the condition itself. The working services/the game were not changed.

Step 0: `ff9a317`. Shipping code did not change until the end of the diagnostics.
Branch: `perf/optimization`, created from the current `master` without losing the working changes.
Before the task started the tree had numerous edits of the renderer, UI, protocol and tests,
as well as deletions of documents. They remain the user's changes: the commits of this
task include only its own deltas. The baseline measures the actual current sources
and not the old `HEAD`; the JSON stores the source hashes and the environment.

## How the harness will be built

1. A separate page and a Node runner in `bench/`, command `npm run bench`.
   The production bundle is built from the current TypeScript through the installed esbuild,
   without changing the renderer's algorithms. The runner itself starts a temporary loopback HTTP server
   and headless Chrome through Puppeteer, then closes only its own processes.
2. Use the real paths `WorldRenderer3D`, `Terrain`, `Visuals`, `AnimatedModel`,
   `ModelBuild` and `TextureLoad`, and the local models/textures/tiles of the current client.
   `BenchmarkReplay`, the public diagnostic methods of `WorldRenderer3D`
   and `lab/CharacterLab.ts` already exist and allow work without an account/worldserver.
   The earlier `.runtime/qa-*` probes are useful as an example but do not replace a new baseline.
3. Fix the seed, 1280×720, DPR/pixelRatio 1, the graphics settings, the time of day,
   the route and the duration of 20 seconds. The warm-up is described explicitly and excluded from the sample.
   Movement must cross a tile boundary and exercise real streaming;
   the stress profiles are 10, 50 and 200 animated characters. Do not replace them with cubes.
4. For every frame store the RAF interval, the CPU working time and renderer.info;
   JSON: average FPS, 1% low (1000 / the average of the worst 1% of intervals), p99 ms,
   frames >30 ms, calls/triangles/programs/geometries/textures, the peak JS heap.
   State the GPU/ANGLE and whether GPU timer queries are available. Do not call CPU submit GPU time.
5. `bench/results/<timestamp>.json` contains the conditions, raw samples and the summary.
   Screenshots of the same positions/moments are saved outside the measured section.
   Local client assets and heavy artifacts are not published in Git.
   The baseline JSON and its identifier are fixed after a successful full run.
6. Step 1: a separate run with `page.tracing`, analysis of long frames and CPU/GPU;
   tracing is not part of the comparison measurements, so that its overhead is not mixed in.

### Implementation and check of step 0

- `bench/run.mjs`, `bench/config.json`, `bench/metrics.mjs`, `src/browser/bench/Harness.ts`;
  Puppeteer Core 25.11.0 and esbuild 0.25.12 are pinned. The full typecheck passes,
  both checks of the metric formulas pass. The game renderer code is not changed.
- The real GPU is confirmed: RTX 5070 Ti, ANGLE D3D11, Chrome 153, pixelRatio 1.
  In the sandbox Chrome did not start; the permitted run of the benchmark outside the sandbox works.
- An existing `UNIT_BUDGET=64` was found in the game renderer.
  So movement uses the real world and 10 characters, and stress uses a separate
  laboratory scene with exactly 10/50/200 real HumanMale through the shipping code of building
  and animation. The world limit was not changed. Stress does not confirm game FPS with a HUD/server.
- The existing local client gives 228 bones and 6454 triangles per HumanMale;
  40 calls and 64540 triangles are verified for 10 models. The key screenshots of the world and the crowd
  were looked at: real textures and geometry are present.
- Defects of the harness preparation are fixed: the missing proxy route `terrain-layer`,
  concurrent writing of the same blob by several URLs, preparation of the intermediate points
  of the route. The first full run `2026-09-20T09-37-03-072Z` is **rejected**:
  9 assets were loaded for the first time during the measurement. Its figures are not a baseline.
- The repeat `2026-09-20T09-40-35-287Z` is also rejected because of one new asset at the edge of
  visibility. Automatic preparation/repeat was added only for a cache miss;
  selecting by FPS is forbidden. 200 models confirmed a constant 800 calls / 1290800 triangles.

## Hypotheses

### Open / confirmed causes in order of expected effect

**Crowd (CPU-bound):**

0. **C6 — localization confirmed: main draw submission in a live crowd.**
   The new recording: 14.35/30.53 ms of the world pass are main draws, median 1333 calls.
   Matrices 6.47 ms and palettes 4.77 ms for main/shadow together are the secondary priority.
   C6a: the mechanism is confirmed on real effects, the candidate is implemented in step 13.
   Draw calls 644 →368, parameter rebuilds 600 →48, 36/36 exact images.
   Step 16: accepted — city +8.7% FPS, world-crowd-64 +6.8% (alternating pairs under load).
   Step 19, strict: city +8.9%, world-crowd-64 +8.5%, pixels 0 — confirmed.
1. **C1 — the cause is confirmed, the optimization that was checked is rejected.** On 200 models the baseline CPU is 39.44 ms,
   GPU 5.04 ms. In the CPU profile `Object3D.updateMatrixWorld` is 34.37% self,
   `Matrix4.multiplyMatrices` is 19.75% self (54.12% together, without summing inclusive).
   There are 45600 bones. Priority: a specialized equivalent path of affine matrices
   for managed bones; keep the ordinary Three path for non-standard/manual matrices.
   Expectation: CPU 24–30 ms, FPS 33–41 (+32–64%); vertices, bones and animation rate are kept.
2. **C2 — checked in step 3, the optimization is rejected (<5%).**
   19.98% inclusive of the profile (overlaps multiplyMatrices above). Check whether
   extra shared math can be removed without excluding the bones needed. Expectation of a separate step:
   another 2–4 ms CPU on 200 models.
3. **C3 — the cost is confirmed, the decision is open: applying animations.**
   Baseline animation 12.49 ms; `PropertyMixer.apply` is 15.59% self of the profile,
   updating Euler from the quaternion is 3.64% self. Consider only exact transformations,
   without lowering the rate and without synchronizing the phases of different characters. Expectation: 2–5 ms CPU.

**Freezes while moving:**

1. **F1 — confirmed: synchronous creation of new shader programs at the first render.**
   Trace: CPU 133.2 / 83.0 ms, submit 116.4 / 74.8 ms, +2 programs in each frame.
   `GLES2Implementation::GetProgramiv` blocked the thread for 78.626 and 34.104 ms.
   The first case is depth + opaque skinned Standard after the characters appear;
   the next is new surface/foliage variants. The exact variants have to be prepared
   before their first visible use. Expectation: >30ms 3 → 0, max CPU 118.2 → <30 ms.
2. **F2 — a secondary cost is confirmed: terrain rebuild / scenery / grass.**
   Terrain is up to 17 ms in the trace, the whole frame then is 24.2 ms; baseline ground is up to 10.6 ms.
   Consider it after F1/C1 if frames >30 ms remain.
3. **F3 — a secondary load: GC.** In the trace MinorGC max is 2.702 ms,
   MajorGC 6.763 ms; they do not explain the two largest freezes.

- **C8 — crowd poses in a Web Worker (step 17): accepted.** The main thread keeps the mixer clock and the events,
  the worker computes tracks, mixing, the hierarchy, billboards and the palette in a SharedArrayBuffer (needs
  cross-origin isolation). city −19% CPU, wc64 −15%, wc200 −13% (with the load leveled), the palettes
  are bit-exact equal to `FastPoseState`. Step 19, strict: city +26.3% FPS / CPU −20.9%, wc64 +23.0%, wc200 +20.0%.
- **F1d — a new instanced variant of a doodad model is drawn only when warm (step 19): accepted.**
  The last program that the movement route built inside a frame (instanced + instanceColor,
  first draw 11 ms); max CPU −5.3%, the peak window −30%.

### Rejected (step 19)

- **C9 — opaque sort by program:** program switches 199 → 72, city FPS −0.2% (strict, 3 pairs);
  a program switch in r185 costs ~1.5 µs. The implementation is in `.runtime/perf-step19/variant-sort/`. Do not
  repeat without reducing *material* switches.

### Rejected

- **P2-10 — ARC-1 S1, shadows of the view cascades in raw WebGL2 (step 22, 09.10):** on E-cores 1.52–2.41× CPU per cascade
  against a 3× criterion, the pixels matched, frame CPU −4.5…−12 %. The prototype is in `.runtime/perf-step22/variant-arc1s1/`.
  Do not repeat in the form of S1; a narrow raw path for statics and instances only by a separate decision of the owner.
- **C7 — instancing skinned units of one build (step 16):** city +2.5% FPS, world-crowd-64
  +3.3% at −222/−251 draws; below the 5% threshold. Removed, the implementation is in
  `.runtime/perf-step16/rejected-instancing/`. Do not repeat in the same form.
- **C5 — deferred billboard traversal:** ~20 →~20 FPS by the user's observation,
  there is no comparable instrumental gain of ≥5%. Rollback `db90f26`, do not repeat.
- **C2 — PivotSkeleton:** crowd-200 25.07 → 25.34 FPS (+1.08%, less than 5%).
  Movement 138.41 → 82.82 FPS, >30ms 3 → 32. The change is rolled back and not repeated.
  JSON `2026-09-20T10-12-53-150Z`; 9/9 images matched, 60 tests and the types passed.

- **C1 — the affine path RigMatrixBone:** +50.41% crowd FPS but −30.20% route FPS
  and 3 → 24 long frames. Rolled back; do not tune this optimization again.
  Candidate `ec88233`, revert `47d3ee5`, JSON `2026-09-20T10-04-47-785Z`.
  All 9 images matched; the types and 71 tests passed.
- The GPU as the main limit of both scenes: the GPU is much faster than the CPU, a software renderer is ruled out.
- A tone mapping/render target mismatch as the cause of F1: checked, the glow target intentionally
  uses `isXRRenderTarget` + sRGB; the keys confirm the same tone mapping/colour space.
  No change was made. This hypothesis must not be "fixed" on the basis of reading Three alone.

### Diagnostic data

- C3: an isolated CPU probe of 200 real rigs / eight alternating blocks of 60 frames:
  animation alone 15.70 → 14.46 CPU ms/frame (−7.91%). `.runtime/perf-packed-cpu.json`.
  This is not browser FPS; the expected contribution to a whole frame is about 2–3%, a lower priority than C5.
- Independent preparation while step 7 waits for a comparable measurement:
  `.runtime/perf-rig-usage.json`: of HumanMale's 228 bones the draw groups actually chosen
  use 97, with parents 99; all geometry variants use 136 with parents,
  and with attachment/emitter/billboard points 182. Bones must not be removed without accounting for their consumers.
  Possible C4: update unused branches on demand while keeping
  world-space queries and dynamic attachments up to date. An isolated prototype is in `.runtime/`
  (not connected to the client/benchmark): `perf-demand-rig.mjs`, `perf-demand-rig.test.mjs`.
  Two attachment/reparent/direct-world-query checks pass. `perf-demand-model.json`:
  17 real animations × 90 frames = 1530 frames; the needed palette and all 228 world matrices
  matched exactly. FPS was not measured; this is a feasibility check of C4, not an accepted optimization.
- Additional checks of C4: the original exclusion of the whole branch update broke
  switching to manual local matrices. The prototype now keeps the ordinary update of
  local matrices every frame and defers only world/palette for the bones not needed.
  16 tests pass: a change of geometry/index/skin attributes, groups/drawRange/material,
  reparent and a forced manual matrix update. 17 animations / 1530 frames matched exactly again.
  The prototype stays isolated; the expected effect has to be recalculated before its own step.
- Preparation of C3: `.runtime/perf-packed-mixer.mjs` places the numeric buffers of the new
  PropertyMixers of one clipAction in a shared ArrayBuffer without changing Three's formulas.
  HumanMale Stand: 189 backing buffers → 1 with the same 32040 bytes; Run: 216 → 1,
  35496 bytes. Crossfade/additive/uncache-recreate and 17 animations / 1530 frames matched exactly.
  `.runtime/perf-packed-model.json` keeps the results. The FPS gain was not measured;
  fewer buffers do not prove a speed-up by themselves. Not connected to the client.
- Preparation of F1c: `.runtime/perf-shadow-probe.json` is a separate browser check that
  the depth cache key matches. Compiling with the target shadow.map and a light context without fog
  lets the first skinned shadow pass use a finished depth program (0 new).
  The negative control with the world's fog creates 1 extra depth program.
  This is a check of the context, not an FPS measurement and not an integration into WorldRenderer3D.
- Protecting the conditions: `bench/host-load.ps1` measures the external load before/after a scene,
  excluding its own processes. The threshold is 2 busy CPU cores; the check is outside the measured frames.
  `2026-09-20T10-48-02-039Z` was correctly rejected before the measurements: 8.85 external cores,
  valid=false, comparable=false, 0 scenes. This sensor does not rule out GPU contention.
- F1b is clarified: the new surface/foliage programs have `flatShading`; they are the shared fallback
  materials `#woodMaterial` / `#foliageMaterial`, not a change of tone mapping or instancing.
  In the constructor they receive WorldLight but are not registered in ProgramWarmup.
  The first peak after F1a is now 35.3ms (+1 depth), the late one 80.5ms (+2 fallback programs).
- A valid trace: `bench/results/2026-09-20T09-47-18-303Z.json`, the files
  `movement.trace.json`, `crowd-200.trace.json`, `.cpuprofile`, `analysis.json` are in the neighboring directory.
- The analysis command: `node bench/analyze.mjs bench/results/<timestamp>.json`.
- 5/5 control images matched the baseline bit for bit (0 changed pixels).
- The trace FPS is not an A/B result: the profiler changed crowd FPS 25.07 → 33.13
  with no change in the sources. For acceptance decisions use only the ordinary `npm run bench`.
- The additional shader-context capture `2026-09-20T09-53-19-144Z` stores the program keys
  and confirms the kinds of the new programs. It is invalid for comparing timings (3 cache misses).
- A read-only CPU check of real HumanMale, 120 frames: the local matrix does not change
  in 45.89% (Stand) / 57.84% (Run) of the updates; the world one in 10.96%.
  Artifact `.runtime/perf-rig-redundancy.json`. This is evidence of extra work, not a substitute for FPS.

## Table of measurements

| Step / run | Scene | FPS | 1% low | p99 ms | >30 ms | Decision |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| 0 / baseline | movement | 138.41 | 33.61 | 20.10 | 3 | Accepted |
| 0 / baseline | crowd-10 | 613.36 | 327.74 | 2.70 | 0 | Accepted |
| 0 / baseline | crowd-50 | 101.58 | 78.01 | 12.40 | 0 | Accepted |
| 0 / baseline | crowd-200 | 25.07 | 18.73 | 45.90 | 493 | Accepted |
| 2 / C1 | movement | 96.60 | 21.81 | 30.60 | 24 | Regression, revert |
| 2 / C1 | crowd-10 | 680.47 | 323.42 | 2.60 | 0 | Reverted together with C1 |
| 2 / C1 | crowd-50 | 143.08 | 86.98 | 10.00 | 0 | Reverted together with C1 |
| 2 / C1 | crowd-200 | 37.71 | 28.57 | 31.90 | 21 | Reverted together with C1 |
| 3 / C2 | movement | 82.82 | 18.56 | 31.80 | 32 | Revert: <5% / regression |
| 3 / C2 | crowd-10 | 927.20 | 292.09 | 2.40 | 0 | Revert: <5% / regression |
| 3 / C2 | crowd-50 | 143.32 | 86.18 | 9.50 | 0 | Revert: <5% / regression |
| 3 / C2 | crowd-200 | 25.34 | 17.52 | 46.60 | 494 | Revert: <5% / regression |
| 4 / control | movement | 101.44 | 22.26 | 31.40 | 33 | Spread without a change |
| 4 / control | crowd-10 | 541.08 | 241.52 | 3.60 | 0 | Spread without a change |
| 4 / control | crowd-50 | 97.44 | 50.39 | 14.90 | 4 | Spread without a change |
| 4 / control | crowd-200 | 33.54 | 19.34 | 49.10 | 175 | Spread without a change |
| 5 / P-cores | movement | 133.52 | 30.90 | 22.70 | 4 | New CPU conditions |
| 5 / P-cores | crowd-10 | 1064.13 | 319.34 | 2.70 | 0 | New CPU conditions |
| 5 / P-cores | crowd-50 | 125.37 | 69.84 | 13.30 | 0 | New CPU conditions |
| 5 / P-cores | crowd-200 | 32.57 | 18.86 | 49.50 | 242 | New CPU conditions |
| 6 / P-control | movement | 131.58 | 31.09 | 24.50 | 6 | Control ±5% |
| 6 / P-control | crowd-10 | 1047.27 | 336.22 | 2.60 | 0 | Control ±5% |
| 6 / P-control | crowd-50 | 129.29 | 73.76 | 13.00 | 0 | Control ±5% |
| 6 / P-control | crowd-200 | 31.93 | 19.27 | 49.20 | 257 | Control ±5% |
| 7 / F1a, load | movement | 131.60 | 34.46 | 23.50 | 5 | Do not accept for A/B |
| 7 / F1a, load | crowd-10 | 1063.46 | 320.54 | 2.60 | 0 | Do not accept for A/B |
| 7 / F1a, load | crowd-50 | 123.46 | 29.75 | 32.70 | 34 | Do not accept for A/B |
| 7 / F1a, load | crowd-200 | 16.91 | 12.14 | 79.20 | 338 | Do not accept for A/B |
| 8 / trace, load | world-crowd-50 | 26.07 | 14.03 | 69.00 | 400 | Diagnostics, not A/B |
| 8 / trace, load | world-crowd-200 | 19.86 | 12.87 | 70.40 | 397 | Diagnostics, not A/B |
| 8 / visual-count reference | world-crowd-50 | 24.19 | 15.65 | 58.80 | 475 | Diagnostics, not A/B |
| 8 / visual-count reference | world-crowd-200 | 28.73 | 16.65 | 53.00 | 432 | Diagnostics, not A/B |
| 9 / C5 trace, load | movement | 71.56 | 21.05 | 34.30 | 74 | Visual check only |
| 9 / C5 trace, load | crowd-10 | 363.99 | 137.84 | 5.70 | 0 | Visual check only |
| 9 / C5 trace, load | crowd-50 | 68.08 | 29.26 | 33.40 | 44 | Visual check only |
| 9 / C5 trace, load | crowd-200 | 18.59 | 12.05 | 81.10 | 366 | Visual check only |
| 9 / C5 world trace, load | world-crowd-50 | 33.33 | 19.99 | 48.90 | 246 | Counts/visual, not A/B |
| 9 / C5 world trace, load | world-crowd-200 | 21.89 | 13.56 | 70.30 | 419 | Counts/visual, not A/B |
| 10 / the user's check | a real crowd | ~20 →~20 | — | — | — | C5 rejected, revert; an observation, not A/B |
| 11 / trace, load | movement | 61.33 | 18.72 | 35.80 | 185 | Diagnostics, not A/B |
| 11 / trace, load | crowd-10 | 333.60 | 170.96 | 5.10 | 0 | Diagnostics, not A/B |
| 11 / trace, load | crowd-50 | 68.34 | 29.12 | 33.90 | 65 | Diagnostics, not A/B |
| 11 / trace, load | crowd-200 | 18.83 | 13.32 | 70.30 | 376 | Diagnostics, not A/B |
| 11 / trace, load | world-crowd-200 | 25.85 | 16.86 | 56.20 | 457 | Diagnostics, not A/B |
| 12 / the user's new recording | a real crowd, 64 active | 20.44 | 8.25 | 111.10 | 1226/1226 | Localization of main draws, not A/B |
| 13 / trace, load | movement | 59.96 | 16.95 | 40.40 | 199 | Correctness check only |
| 13 / trace, load | crowd-10 | 323.17 | 156.66 | 5.50 | 0 | Correctness check only |
| 13 / trace, load | crowd-50 | 76.68 | 31.48 | 30.30 | 16 | Correctness check only |
| 13 / trace, load | crowd-200 | 14.78 | 10.10 | 97.40 | 295 | Correctness check only |
| 13 / trace, load | world-crowd-200 | 26.54 | 14.87 | 60.00 | 443 | Correctness check only |
| 16 / C6a off → on, 3 pairs, load | city | 56.79 → 61.71 | — | — | 273 → 158 | C6a accepted |
| 16 / C6a off → on, 2 pairs, load | world-crowd-64 | 73.22 → 78.31 | — | — | 55 → 24 | C6a accepted |
| 16 / baseline → instancing, 3 pairs, quiet | city | 71.66 → 73.42 | 29.9 → 30.1 | 31.6 → 31.6 | 21 → 22 | <5%, rolled back |
| 16 / baseline → instancing, 2 pairs, quiet | world-crowd-64 | 94.24 → 97.34 | 48.3 → 40.6 | 16.3 → 16.1 | 2 → 5 | <5%, rolled back |
| 16 / baseline → F1, 4 pairs, load | movement | 59.14 → 60.85 | 21.9 → 24.7 | 36.2 → 35.4 | 193 → 186 | max CPU −34%, accepted |
| 16 / baseline → F1, 4 pairs, load | city | 34.87 → 34.90 | — | — | — | neutral |
| 17 / no worker → pose worker, 4 pairs, load | city | 50.56 → 72.45 | 28.4 → 34.5 | 34.5 → 25.5 | 86 → 51 | CPU −19% (leveled), accepted |
| 17 / no worker → pose worker, 3 pairs, load | world-crowd-64 | 70.68 → 82.57 | 29.3 → 32.1 | 33.2 → 29.8 | 89 → 39 | CPU −15%, accepted |
| 17 / no worker → pose worker, 5 pairs, load | world-crowd-200 | 65.42 → 68.23 | 28.5 → 28.9 | 33.9 → 33.5 | 141 → 135 | CPU −13% (leveled) |
| 17 / no worker → pose worker, 3 pairs, load | movement | 82.23 → 82.12 | 29.9 → 30.0 | 32.1 → 32.2 | 43 → 44 | neutral |
| 19A / without C6a → C6a, 3 pairs, strict | city | 82.38 → 89.72 | 39.7 → 46.3 | — | 7.0 → 4.7 | C6a confirmed (+8.9%) |
| 19A / without C6a → C6a, 2 pairs, strict | world-crowd-64 | 111.50 → 121.01 | 58.9 → 62.2 | — | 1.5 → 1.0 | confirmed (+8.5%) |
| 19A / without F1 → F1, 3 pairs, strict | movement | 150.32 → 150.12 | 52.1 → 55.5 | — | 2.0 → 1.0 | max CPU 38.5 → 22.1 ms, confirmed |
| 19A / no worker → worker, 3 pairs, strict | city | 78.30 → 98.90 | 49.0 → 60.9 | — | 4.7 → 1.7 | confirmed (+26.3%) |
| 19A / no worker → worker, 2 pairs, strict | world-crowd-64 | 103.95 → 127.87 | 57.6 → 71.9 | — | 1.0 → 0 | confirmed (+23.0%) |
| 19A / no worker → worker, 2 pairs, strict | world-crowd-200 | 96.03 → 115.20 | 49.3 → 61.4 | — | 1.0 → 1.0 | confirmed (+20.0%) |
| 19A / tree → step 18, 4 pairs, strict | city | 98.44 → 102.56 | 75.7 → 77.5 | — | 0.3 → 0 | +4.2% < 5%, stays rejected |
| 19B / tree → opaque by program, 3 pairs, strict | city | 98.41 → 98.22 | 78.0 → 75.1 | — | 0 → 0.3 | −0.2%, rejected |
| 19C / tree → instanced hold, 4 pairs, strict | movement | 156.61 → 154.51 | 67.4 → 66.9 | — | 0 → 0.3 | max CPU 19.2 → 18.2 ms (−5.3%), peak at 5.9 s −30%, accepted |

## Order of the next steps

Reread this file before **every** step. One step is one hypothesis, one minimal
change, one full comparison run. Before the change, write down the expected effect in numbers.
After the run, update the table/status and make a separate commit with the before/after measurements.
On an improvement of <5% or a regression, `git revert` one's own change, reject the hypothesis
and do not repeat it. Before moving on, compare the key images with the baseline.

## What remains / readiness criteria

*04.10: the list below was written on 20.09, from steps 0–13; where it diverged from steps 14–21:*
- *F1a (registering the skeletal model in the warm-up, step 7) is in the tree — `registerObject(instance.root, "unit")`
  in `#useSkinned` (`WorldRenderer3D.ts`), it went into the snapshot of 29.09; F1 was accepted in step 16 and confirmed
  by the strict repeat 19A. The item "finish step 7" is dropped.*
- *The goal "0 frames >30 ms / ≥60 FPS at 200" is met by the bench (step 19: world-crowd-200 115.2 FPS,
  movement >30 ms 0–1), but not by the live game. The single frame goal (2 periods of the 144 Hz refresh, 13.9 ms)
  is set by item 12.01 of the [work plan](WORK_PLAN.md) and by [line P](implementation/line-P.md).*
- *Since step 16 the A/B runs are strict `--variant` series against a snapshot without the change; a rejected change
  is removed from the tree with a snapshot in `.runtime/perf-step*/rejected*` (local, not in git), and not by a
  `git revert` of a separate commit (there are no commits between `3b09070` of 20.09 and the snapshot of 29.09).*

- The diagnostics are finished (step 1, `47e23dd`); C1 is checked and rejected.
- Check the confirmed hypotheses one after another, keeping the appearance.
- C5 is rejected and rolled back in step 10 (`db90f26`): the user's result is about 20 →20 FPS,
  there is no comparable instrumental speed-up. Do not return to this hypothesis.
- The new live recording is analyzed in step 12. C6a is implemented in step 13 and accepted in step 16
  (city +8.7%, world-crowd-64 +6.8%); the strict repeat of step 19 confirmed it (+8.9% / +8.5%).
- Finish step 7 with the first comparable full run once the CPU is free;
  F1a is so far in the working file as two lines, neither accepted nor committed.
  The snapshot before it: `.runtime/perf-step7-WorldRenderer3D.before.ts`; a separate snapshot before C5
  makes it possible to separate it from step 9. The user's changes are preserved.
- Reach **0 frames >30 ms** while moving and **≥60 average FPS at 200 characters**.
- Confirm that there are no visual changes and that `npm run bench` is repeatable.
- Agree on any required change of appearance first; when the goal is reached,
  stop the cycle and give a final report.

## Fixed baseline

- Full JSON: `bench/results/2026-09-20T09-43-31-511Z.json`; summary in Git: `bench/baseline.json`.
- SHA-256 of the sources: `8135c443413b273e33d846251dcebac5e265351d2f5138058ea3533a6fad0759`.
- All 4 scenes: no page/asset errors, no new assets in the measured section and no missing route heights.
- Both symptoms are reproduced. CPU/GPU and the causes of long frames are ranked in step 1.
- The command to repeat: `npm run bench`; to compare: `npm run bench -- --baseline bench/results/2026-09-20T09-43-31-511Z.json`.

## Baseline with a pinned CPU class

- JSON: `bench/results/2026-09-20T10-22-26-361Z.json`, summary `bench/baseline-pcores.json`.
- The sources are exactly equal to step 0; the new configHash accounts for CPU logical 0–15, mask 65535.
- All 9 screenshots matched step 0 bit for bit. The renderer was not changed.
- Further A/B uses this profile; the old figures are not rewritten.

### Control of the new profile

- JSON `bench/results/2026-09-20T10-27-28-963Z.json`: movement −1.45%, crowd-10 −1.58%,
  crowd-50 +3.12%, crowd-200 −1.96% relative to step 5. The renderer did not change.
- 9/9 screenshots matched. Movement's long frames 4 → 6 show the spread of the tail,
  so for freezes the cause and the maximum CPU duration are checked as well.
- The comparison baseline remains step 5 (the first one, not chosen by the best FPS).
