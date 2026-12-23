# Blends and movements by the bones of Wow.exe (6.33)

The owner's request of 03.11: go over the character's animations, the blends and the movements on mounts. Everything below was captured from the real Wow.exe on the test stand `F:\WowOracle`: a frame-by-frame recording of the bone palette, with a match error against the clip tracks of 0.01–0.1°. Addresses and constants were verified against the analysis in `.runtime/re-*`.

## How it is captured

In the M2 shader the bone palette starts at c31, with three registers per bone. `M_parent⁻¹ · M_bone` removes the camera and the model's position; what remains is the bone's own rotation in this frame, which can be compared with the clip's track. This gives for every frame: which clip, at which second of it, with what weight.

Wow.exe does not always take `00.skin` but the first view with no more than 64 bones per section: HumanMale is drawn from `01.skin`, RidingHorse from `00.skin`. Sections with the same set of bones are glued into one draw.

The tools are in `F:\WowOracle\tools`: `bones-series.mjs` (recording), `bones-track.mjs` and `seg.mjs` (which clip and how its clock runs), `bones-blend.mjs` (the blend's weight), `bones-parts.mjs` (legs and upper body separately), `bones-mix.mjs` (the weight of the second clip), `bones-yaw.mjs` and `bones-head.mjs` (the rotation of the body and the head), `bones-mask.mjs` (where the cut runs).

## What was captured

### The blend

| Time since the press, ms | Weight of the incoming clip | 3x²−2x³ at x = t/150 |
|---|---|---|
| 35 | 0.14 | 0.14 |
| 70 | 0.45 | 0.45 |
| 105 | 0.78 | 0.78 |
| 140 | 0.985 | 0.986 |

- The curve is 3x²−2x³, in the code at 0x00826c40 literally `(3 − 2t)·t·t`. Ours was a linear transition.
- Duration: the `blendTime` of the incoming clip (`now + sequence[+0x1c]`). Ours was the same, plus constants of 180 and 120 ms for clips without a number; now it is 150.
- The outgoing clip's clock keeps running, the incoming one starts from zero. The "frozen clock" hypothesis gives an error an order of magnitude larger.

### A change in the middle of a blend

The rule of 0x00826c40: if the weight of the outgoing clip is still at least a half, it stays, the new clip takes the place of the incoming one, and the blend's timer keeps running. Otherwise the incoming clip becomes the outgoing one entirely, and the blend starts from zero. The third clip disappears at once; this is a small jerk in the original too.

Captured: Stand→Run→Walkbackwards after 35, 70 and 105 ms, Stand→Run→Stand after 35, 70, 105 and 140 ms. In ours a second gait change waited for the end of the blend (`commitLocomotion`); this was removed.

### One-shot animations

A clip plays to its end; the next one starts from zero at the moment of the end and comes in over 150 ms on top of the held last frame. Captured on a jump, a landing, a bow, a strike, a cast. In ours the handover came 120 ms before the end.

### The upper body over the gait

A strike and a cast on the run: the bones under SpineLow (key bone 4) play the action, and the second branch (the legs) runs Run, whose clock is not disturbed. The upper body comes in by the same curve from zero and, when the clip ends, returns to the same phase of Run as the legs. Our cut matches this (`locomotionBoneMask`). In ours the first entry was a jump to half the weight; fixed.

### The flinch

A wound (id 8, 9, 10) does not blend into anything: 0x00826dd0 puts the clip into the outgoing slot with a multiplier of 0.75 (`_DAT_009e9ee4`). The weight is 0.75 at once and falls by the same curve to zero over the whole length of the clip, with the main clip running under it. Standing, it affects the whole body; on the run, only the upper body.

| Clip time, ms | 32 | 176 | 384 | 520 | 728 | 872 |
|---|---|---|---|---|---|---|
| Weight of the wound | 0.75 | 0.68 | 0.50 | 0.36 | 0.14 | 0.04 |

### Step tempo and phase

0x007385c0: a clip with a `movingSpeed` on a moving unit runs at a rate of `speed / |movingSpeed|`, with no upper or lower bound; a clip without a number runs at a rate of 1.

| Clip | Speed, yd/s | Captured | Ours was |
|---|---|---|---|
| HumanMale Walk (2.5) | 3.5 | 1.40 | 1.40 |
| HumanMale Walk (2.5) | 5 | 2.00 | 2.00 |
| HumanMale Run (6.94) | 7 | 1.008 | 1.00 |
| HumanMale Walkbackwards (0) | 4.5 and 9 | 1.000 | 0.65–1.3, borrowed the number from Run |
| HumanMale Sprint (0) | 14 | 1.000 | there was no clip |
| RidingHorse Run (6.94) | 14 | 2.01 | 1.60, the bound |
| RidingHorse Walkbackwards (−2.5) | 4.5 | 1.80 | 1.60, the bound |

If both the playing and the incoming clip have a `movingSpeed`, the new one starts from the same phase: `time · new_length / old_length`. So Walk and Run change in step; captured both ways. Run to Walkbackwards starts from zero.

The clip choice 0x00717050: backward is always Walkbackwards; a speed over 11 is Sprint; over twice the walking speed is Run, otherwise Walk. Captured: a run at 3.5 plays Walk, a run at 14 plays Sprint, a strafe at 14 does too. Our bound was 4.75.

### The body's rotation

The body has its own angle, and the gaze goes ahead of it (0x0073dab0):

- A change in the gaze direction does not move the body. It cannot lag by more than 90°: beyond that the body is dragged after the gaze. Captured: a turn with a key, 90° after half a second, and it stays so while the key is held.
- Strafe: a spring toward the target, the spring's travel (`+0xa9c`) is full.
- Forward, backward or falling: a spring toward the gaze, its travel is spent in 0.4 s, after which the body is simply on the gaze. Captured: a turn on the run without a lag, less than 0.4°.
- Standing, the body returns linearly. In the code the step is `(now − mark) ms × 0.001 × turn speed × 8`, and the mark is set by the direction setter 0x00735f60 in the same frame, so there it is 1 ms or 0: 1.44° per frame in 85 % of the frames. **The speed is tied to the frame, not to time.** The test stand runs at 29 frames per second, and a quarter turn takes 2.6–2.9 s there. Ours takes the same step at 60 frames: a quarter turn in 1.2 s.
- The return waits for: no strafe and no turning (keys or mouse). Captured: with `MouselookStart` the body stays rotated.
- Shares: SpineLow gets half the angle, the head the remainder, each no more than 45°. Captured on the active player itself at 90°, at 45° and over the whole return. A correction to the 11.10 analysis: "the active player is not split in half" is wrong; the exception holds only while `0x00ca11f4` is not 0xd, and that is the value at rest.

### Feet in place

While the body moves and the unit stands: if the body goes left or a left turn is pressed — ShuffleLeft, right — ShuffleRight, at once. When the body has arrived, the clip plays out its 500 ms and only then gives way to Stand. Captured on both sides and on a horse. The combat stance stays: `0x0071de90` lets Shuffle through only from Stand. In ours the feet stood still when turning in place.

### The saddle

The rider always plays Mount; the clip does not change with the animal's gait. The horse: the same blends, 150 ms, Shuffle in place, the tempo by the rule above.

## Which clip and which variation (6.34, 6.16c)

`CM2Model::SetBoneSequence` (0x00832ab0) looks up an animation not by the first record with that id but through the model's `sequenceLookup` table: `id % count`, then the square of the step is added. In 18 of 1227 models this is a different record (PackMule, dragons, netherdrakes, RidingHorse). Captured: JumpStart of RidingHorse runs 467 ms and comes in over 150 ms, which is the second record; the first is 833 ms and 50 ms.

Without a given variation (`param_4 == -1`) it draws a random one along the `variationNext` chain with the weight `frequency` out of 0x7fff, and 0x00826b00 decides how many times the clip will run: `min + rand·(max−min) >> 15`, no less than one. The end of a cycle calls the animation again, that is, draws again; a different variation gets an ordinary blend, the same one simply continues from zero.

Captured over 180 s of standing: Stand v1 (2.5 s, frequency 3.4 %) played 3 times, each time at a cycle boundary. v2 (5333 ms, 48 %) is indistinguishable by the bones from two cycles of v0. The rider has the same with Mount. The variation choice code itself, 0x00826e60, is absent from the analysis; the order of walking the chain was taken by meaning and matched this measurement; on strikes the frequency was not measured: 2 strikes were captured, both v0.

In the corpus (1196 models of creatures and characters): 5798 variation records, 5770 of them have a share; 767 models have variations of the stance; 164 models have 512 records with more than one repeat.

How it is done:

- The cache namespace `visual-unit-v1`: only `Creature\` and `Character\`; other models are not rebuilt. An old gateway's request by the name `visual-v24` gets the previous bytes.
- The clip extension record is 20 bytes: the variation, the frequency, `replayMin` and `replayMax` were added. Variations of the base clips travel in `.bin`, the others in `.anim.bin`. Growth: HumanMale `.bin` by about 16 %, `.anim.bin` by 10 %.
- `template.clips` still answers with the first record; the others are in `template.variations`. The randomness is reproducible, a generator like the CRT's `rand` with a constant seed, so the formal benchmark stays comparable.
- `tools/pregenerate.mjs --map 0 --tiles 0,0-0,0 --families units` builds everything in advance: on 03.11 it built 1016 models, 1.8 GB; 33 CreatureModelData rows are missing in the client, and there were no errors. After a gateway restart nobody needs the previous files of the same models under `visual-v24` any more, but there are only 175 of them, 420 MB.
- A live run on a separate gateway 8092 and the mini-server: the world, a strike, a strike back, a horse, a jump, no errors in the console; HumanMale `.bin` 1.94 MB, `.anim.bin` 10.8 MB. The change of variation itself was not observed on the live page: it is rare, and a hidden panel gives 1–2 frames; it is covered by tests with a real mixer.

## The feet after a turn and the jump chain (6.35)

Two defects that the owner noticed after 6.33.

**The feet kept stepping when the body had already turned.** The last step of the turn brings the body to the gaze and honestly reports that it moved. On the next frame the body is still, the render takes the fast path and the step is no longer called, so the turning flag stayed forever, and Shuffle with it. Now the fast path clears it (`#strafeYawIdle`).

**Running in the air and a horse frozen in a fall.** A one-shot clip blocked the choice of the pose until its end, while the previous pose was updated every frame, so a take-off or a landing during the clip was lost: a new jump during a landing went through the air in the running pose. Wow.exe reselects the clip at once when the movement word changes (0x0073ee14, including the fall 0x1000). Now, for both the unit and the mount, the transition gives way to an "on the ground or in the air" change (`airborneChanged`), and for the mount also to the start or end of movement.

The mount had its own simplified logic: any fall counted as a jump and any landing as JumpEnd, so a horse on a bump took off and stood in the landing pose for 1.1 s on the run. Now the rule is shared with the unit (`airborneTransition`). Captured on the horse RidingHorse, series m1:

| Action | Wow.exe clips |
|---|---|
| A running jump | JumpStart (record 48, 467 ms), Jump, on the ground JumpLandRun 187 from zero, a blend of 150 ms, no JumpEnd |
| A standing jump | MountSpecial 94 in full, 2000 ms; the client plays its own horse itself, the server sends the packet only to others |
| The rider | Mount all the time |

Tempo: Wow.exe takes JumpLandRun (0xbb) together with the gaits, 0x007385c0, that is, the speed divided by `movingSpeed`. A running landing now goes at the tempo of the movement (`#strideOneShot`). The declared speed `unitTravelSpeed` is taken, not a measurement at the node: in the landing frame the measurement includes the fall, and a long frame overstates it, because the frame time is clamped to 100 ms. On the test stand this gave a landing in 167 ms instead of 833.

A live run on the mini-server, a hidden panel, 3–5 frames per second, a log of the own character's clips every frame (temporary, not included in the source):

| Scenario | Clips by frame |
|---|---|
| Character, a turn with a key | Shuffle with the turn, the body arrived, Stand, the flag is 0 |
| Character, a running jump | Run, JumpStart, JumpLandRun 833 ms, Run |
| Character, a jump right after a landing | JumpLandRun, in the frame after the take-off JumpStart |
| Character, a standing jump, then a step | JumpStart, JumpEnd, on the start Run at once |
| Horse, a running jump and another one | Run, JumpStart, JumpLandRun, Run; JumpEnd does not appear; the rider Mount |
| Horse, a standing jump | MountSpecial, then Stand |
| Horse, a turn with a key | Shuffle, the body arrived, Shuffle plays out its cycle, Stand |

Stepping off a bump without a jump was not run live; it is held by a test (`tests/mount-jump.test.mjs`). The smoothness of the blend at a normal frame rate has to be seen in the game; 3–5 frames per second do not show it.

## What is not done and why

- **The right button without mouse movement.** Wow.exe keeps the body rotated all the time the button is held. The renderer does not know about the button, so ours keeps it only while the mouse moves the gaze.
- **Horse 2404 on the test stand is a different one.** The stand draws RidingHorse (dark, with a caparison), while the DBC in both `clientArchives` chains says horsemultisaddle. The cause is not established; the archive order of Wow.exe and ours differ for `patch-ruRU-*` and `patch-W…Z` (see `tools/mpq.mjs`), but the stand has no WarcraftXL either.
- **Falling, sitting, swimming.** Falling matched the previous table. The transitions of sitting and kneeling were captured (`d1`) but not compared separately. Swimming was not captured.

## Checked

Types, the area's tests (`tests/animation-blend.test.mjs` with the numbers from the tables above, mutations of the curve, the half, 0.75, the drag and the bound). A live run on the mini-server: a turn, a strafe, a horse, forward after a strafe, no errors in the console; a hidden panel gives 1–2 frames, so the curve was not measured on the live page.
