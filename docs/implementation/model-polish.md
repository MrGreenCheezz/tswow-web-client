# Improving models in advance (7.62, 04.11)

The owner's request: go over the models with tools and make them better. A trial of shading, smoothing and relief, a calculation of how much an upscale of creature and item textures weighs, then the owner's decision. The setting "Smoothed models" («Сглаженные модели») is on in enhanced graphics (the section "Shadows and relief" («Тени и рельеф»), off in the accurate profile): copies of furnishing items and creatures with shading, rounder outlines and relief on stone, `data/visual-models/` under their own names, about 1 GB.

**The upscale of creature and item textures was removed by the owner's decision of 04.11:** it was built and turned on, and there is almost no difference in the frame (see below). The setting and the code are gone, 6,709 textures and 2 GB were deleted. The compression of HD textures when serving them stayed: it works on the world set.

A change of the setting takes effect on a page reload. Players get the models with `PUBLIC_REFINED_MODELS=1` (not set now). A new page for players is built with the script `bat\20`.

## How it works

- `tools/model-polish.mjs` — three passes: shading, smoothing, relief. `tools/model-refine.mjs` — the single recipe of a copy. `tools/polish-models.mjs --all` — build everything in advance; `--out <folder> --steps smooth,relief,ao` — a trial of separate passes for `bench/lookdev.mjs --model-variants <folder>`.
- **The job decides which bytes to write by the file name**, as for the model namespaces: `refinedModelHash` in `tools/visual-model-key.mjs`, which is `refinedModelFileHash` on the gateway (`src/gateway/RefinedModelRoute.ts`; a test keeps them equal). Animations stay under the ordinary name: the clips are the same, and the copy has no separate file.
- **The client asks for a copy (`refined=1`) only if the gateway has announced `refinedModelGeneration`** in `/client/patch-status`. So a gateway without support will never put an ordinary model under a copy's URL. A model that the bake could not handle is published as the ordinary one under the same name.
- **Shading** is stored in the length of the normal (`WVM9_NORMALS_CARRY_AO`, `src/browser/models/ModelVertexAo.ts`): there is no new data stream, and the file size is the same.
- **Smoothing** is PN triangles (Vlachos 2001) over the authored normals. The old vertices do not move, the new ones get a mix of bone weights and UVs. Models larger than 8,000 triangles (HD creatures from patches) are not smoothed but do get shading.
- **Relief** is for stone only, by the path name (`isStoneModelPath`): on a barrel the hoop goes wavy even at strength 0.4.

The rules against breakage (each has a test, and each was checked by breaking the rule):

| What broke in the stills | Rule |
| --- | --- |
| Square posts swelled up like a coffin | a normal farther than 42° from its face, a crease over 65°, a turn of the normals over 55° |
| A painting's canvas went behind the wall | an edge does not bend inward; a tilted normal on a flat surface does not count as curvature |
| Cracks at UV seams | a new point is computed once per welded edge |
| An authored sharp edge | vertices with different normals on an edge forbid it |
| Foliage and transparent things | only solid and lit surfaces are subdivided |

## Final measurements

RTX 5070 Ti, `--settings enhanced`, 1600×900, 120 frames each, the whole set turned off and on alternately.

**How to read it.** Some runs go about 1.7 times faster, at random and in both variants: the browser got the performance cores (i7-12700KF, see the note on the hybrid processor). Such runs were discarded; the table has only the runs in the ordinary mode.

| Scene | Triangles | GPU off, ms | GPU on, ms | CPU off, ms | CPU on, ms | Pixels changed |
| --- | --- | --- | --- | --- | --- | --- |
| Stormwind, the square | 1,667,777 → 1,708,288 (+2 %) | 8.74 and 8.83 | 8.68 and 8.89 | 12.73 and 13.14 | 12.92 and 13.06 | 0.4 % |
| The Goldshire tavern | 1,472,696 → 1,608,798 (+9 %) | 8.90, 9.13, 8.92 | 8.91 | 12.35, 12.61, 12.24 | 12.75 | 5.3 % |
| The rocks of Elwynn | 1,250,700 → 1,543,700 (+23 %) | 3.25 and 3.43 | 3.05 and 3.13 | 4.50 and 4.84 | 4.12 and 4.16 | 53 % |
| 80 creatures | 1,522,188 → 2,029,284 (+33 %) | 9.58 and 9.75 | 10.02 and 10.19 | 15.51 and 15.67 | 16.06 and 16.57 | |

The number of draw calls is the same, and so is the video memory of textures in every scene (for example, 331.3 MB in the crowd). There is a noticeable cost only in a large crowd: about +4–5 % for both the GPU and the CPU. Weak video cards were not measured.

The effect is most noticeable up close and where there are many small items and stone. In a wide frame of a city there are almost no changes: a city consists of buildings (WMO), and the processing does not touch them. On creatures the difference is modest.

### Models

12,575 models in 1,571 s in one thread, 1.0 GB (world 362 MB, creatures 643 MB). Where the ordinary model is already on disk (6,369 of them): 539 → 635 MB, +18 %. 46 were not built: the file cannot be read in the client ("Not an MD20 model", no `.skin`), and the ordinary model is not built from it either. The gateway makes a missing copy itself on the first request (11–546 ms on the light models that were checked) and rebuilds an outdated one itself.

The source geometry: a barrel has 44 triangles, a rock 48. Characters in the HD patches already have 16,520 (5,069 in the clean client); they have no copies.

### Creature and item textures (removed 04.11)

The measurements below were taken before the removal and explain it. The `world` set again has 12,670 textures.

| | Textures | BC7 |
| --- | --- | --- |
| Creatures | 1,553 | 0.25 GB |
| Items on a model | 5,156 | 0.67 GB |

The PNG input is another 1.05 GB and is not served to players. The build takes 45 minutes: the video card 21 minutes, the rest is preparation and compression.

- **Video memory does not grow.** BC7 ×2: four pixels at one byte each, as much as one source RGBA pixel. The counter confirms it.
- **The download grows.** On the test stand 1.9 MB instead of 0.5 MB for 11 textures, about 3.8 times before compression, and only for what the player has seen. Since 04.11 HD textures go through the gateway's gzip: a rabbit's hide is 276 KB instead of 350 KB, with a source PNG of 85 KB. Over the whole world set gzip gives 69 %, brotli 67 % (150 samples). Over http the browser offers only gzip.
- **On the screen this is almost invisible.** Textures only, the same models: small creatures 0.0 % of pixels changed at the usual distance and 0.1 % up close, large creatures 0.0 % (but their hides hardly got into the frame: three of them turned out not to be in the set). A comparison of the files themselves looks convincing, but in a frame ×2 is noticeable only if a texture pixel is larger than a screen pixel, which almost never happens. Weapons on a character were not measured in a frame. The first conclusion, "very noticeable on weapons", was made from the files and turned out to be unfounded.
- **It concerns few.** In this client's tables only 501 of 7,867 creature appearances (6 %) draw a hide of up to 256 px: rabbits, frogs, cats, chickens, grells. The rest are 512–1024 from the HD patches. In Goldshire within a radius of 200 yards it is 30 of 395 creatures.
- **The set included only what is drawn:** the names from `CreatureDisplayInfo`, `ItemDisplayInfo` and the models themselves. Of the 9,552 collected, 2,843 were referenced by nothing and were discarded.
- **Not worth it:** BC1 instead of BC7. Only 26 % of the pixels are opaque, and the gain is about 13 %.
- **Not measured:** loading HD only near the player.

## What is left

The owner's live check (`docs/LIVE_CHECKS.md`), a measurement on a weak video card. The processing does not touch buildings (WMO); they have their own format.

In the owner's session of 04.11 the client requested everything as it should: in 6 minutes 150 processed models and not one ordinary one (by the files' access times).
