# Lookdev: light, shadows, light shafts and rain (2026-09-28)

The owner's request: rework shadows and lighting after the example of **WoW Forever** (Blizzard's new client:
real sun shadows from terrain and models, GI, volumetric fog with light shafts), make the shafts
noticeable, fix the "strange light in the sky" and the weather: drops flew sideways when the wind changed, a small
circle of splashes was visible around the character, and it followed the character.

The reference is Blizzard's stills (`lfcarry.com/Images/guides/wow-forever-still-{ashenvale,orgrimmar,
darkshore}-newlighting.webp`): deep cold shadow against a warm key light, wide
soft shafts through the tree crowns, a wide warm halo around a low sun, haze in the color of the sun.

## How it was checked

The owner's servers were not started during the session; all frames were taken with `bench/lookdev.mjs` (see `bench/README.md`):
the real `WorldRenderer3D` over the test stand's cache, the "Enhanced graphics" preset («Улучшенная графика»), headless Chrome on
an RTX 5070 Ti. The "before" frames are `bench/results/lookdev-before-*`, the "after" frames are `lookdev-final-*`
(the result directories are not in Git). The live check in the game is left to the owner.

## What was found and changed

| Problem | Cause | Fix |
| --- | --- | --- |
| Drops "fly sideways" when the wind changes | `WeatherEnhanced.ts` computed the position as `wind × time`; when the wind faded or turned, every drop shifted by the change of speed × all the elapsed time (after 10 minutes, tens of yards per frame) | `uOffset` is the integral of wind and fall on the CPU, wrapped around the box (`advancePrecipitationOffset`), with its own phase counter for the smoothing; both for the cloud and for the `PrecipitationLayer` layers |
| A circle of splashes around the character | `RainSplashes.ts`: a 15-yard disc with a soft edge, centered at the feet | A 42-yard field, denser under the character and thinning toward the edge (`pow(b, 0.62)`), fading with distance from the camera; a 48×2 yard height grid with bilinear sampling, rebuilt 8 rows per frame |
| The shafts are barely visible | At sunset the emission lobe sat at ~25° from the sun, and then the composite removed 75% of everything within 26°: the shafts were computed and immediately put out; shafts on the ground at the feet shone as they do in the sky | A `cos^4` lobe + a core, the guard only at the disc (~12°), gain 1.6+0.9; the contribution on geometry is weighted by the length of the ray in the air (`SHAFT_AIR_YARDS` 80, ×0.55 on geometry, ×0.45 in the sky) |
| Shadows are flat | `shadowIntensity` 0.65 left a third of the key light in shadow, a warm fill in shadow, a daytime lift of 0.24 | Quality 2: 0.85 (1: 0.72); the fill in shadow is slightly colder (`WorldLighting.ts`); lift 0.14 |
| No shadows from the terrain | The terrain tiles and the WDL horizon were not casters | The tiles cast into all cascades, the horizon into the cached far one (`SHADOW_FAR_CASTER_REACH` 1400 yards); tiles outside a cascade's light footprint are hidden while it is drawn (`setBoundedCasters`); on slopes at a grazing angle to the sun the shadow fades out below |N·L| 0.25 against acne |
| "Strange light in the sky" | Right under the sun the shafts drew a white cone on the ground; near the sun, a flat spot | The cone went away with the weighting by distance; a wide halo in the color of the sun was added (`glareWide` 0.15, `cos^14`) |

Tests: `tests/atmosphere-effects.test.mjs` (the wind integral does not jump on a turn, the splash field and
the step-by-step grid), `tests/cinematic-post.test.mjs` (the new shaft numbers; every uniform a pass
reads is declared in it: a GLSL compile error gave a white frame), the keys
`world-light-r185-v5` were updated. A full run of the source tests: 5224 tests, 5204 passed, 0 failures (the rest are skip/todo).

## Measurements

The shadow pass (`lookdev.json` → `shadowStats`, draw calls / CPU ms of the near and middle
cascades, one frame):

| Frame | Before | After |
| --- | --- | --- |
| City, golden hour | 156 / 0.82, 217 / 0.54 | 159 / 0.88, 221 / 0.62 |
| Elwynn, noon | 59 / 0.74, 80 / 0.49 | 66 / 1.02, 77 / 0.63 |

The pixel difference "shadows on/off" in the city (a `scratchpad` script on `pngjs`): at golden hour 89.6%
of pixels are darker with shadows (the whole street is in the houses' shadow with the sun at 10°), at noon 24.6%.

## Not checked

- The live game: the FPS effect of terrain tiles in the shadow pass on the owner's machine (on the CPU +0.1–0.3 ms
  per cascade on the test stand, the GPU was not measured), acne on steep slopes with a low sun, the look of rain in
  motion with real wind.
- Night and the moon were not touched; the classic (non-cinematic) shaft path is unchanged.
