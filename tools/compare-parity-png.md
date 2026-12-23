# Comparing frames of the original client and WebClient

`compare-parity-png.mjs` compares PNGs of the same resolution. The first original frame is the base for `overlay.png` (a 50/50 blend) and `heatmap.png` (red, with brightness amplified 4 times). `metrics.json` holds the figures for the whole frame and for the given regions. Keep the original frames and the result in `research/`, for example: that directory is excluded from Git. Do not add images from the original client to the repository.

An example from the project root:

```powershell
node tools/compare-parity-png.mjs `
  --original research/captures/goldshire-original-1.png `
  --original research/captures/goldshire-original-2.png `
  --original research/captures/goldshire-original-3.png `
  --webclient research/captures/goldshire-webclient.png `
  --regions research/captures/goldshire-regions.json `
  --out-dir research/compared/goldshire
```

The regions file is an array of rectangles in pixels. Regions may overlap; the full frame is added automatically:

```json
[
  { "name": "world", "x": 0, "y": 0, "width": 1280, "height": 590 },
  { "name": "action-bar", "x": 350, "y": 590, "width": 580, "height": 130 }
]
```

The metrics of each region: the normalized mean absolute RGB error (`meanAbsoluteErrorRgb`, 0–1), the normalized root mean square RGB error, the share of pixels where at least one channel deviates by more than `--threshold` (16 by default), and the maximum channel deviation (0–255). Transparent PNGs are compared as an image on a black background. `webclientToOriginal` holds the result against each original frame; `originalRepeatPairs` — all pairwise differences between the original frames. The fields `webclientMaeRange` and `originalRepeatMaeRange` give the minimum, median and maximum of these errors. With a single original frame the estimate of the natural spread is `null`.

Before capturing, fix the resolution, DPR, UI scale, character, pose, camera, time of day, weather and graphics profile. Take the repeats of the original in one state, then the matching WebClient frame. The check that the sizes match does not align the camera or the animation. The overlay helps to find a shift, the regions help to separate the world from the interface. `--threshold` sets only the diagnostic share of differing pixels; the tool does not issue an "accepted" status. Even with a small error a missing object can be critical, while rendering differences can give a large error without a gameplay defect. Acceptance criteria are set after looking at the frames and calibrating on repeats of the original.
