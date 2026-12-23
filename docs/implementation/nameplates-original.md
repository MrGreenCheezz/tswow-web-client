# Nameplates, marks above heads and airborne movement as in Wow.exe (6.36, 6.37)

The owner's request of 03.11: bring the nameplates to the original's look, make quest marks above heads, fix the target pointers. And a question: is there any control of the character in the air?

## How it was captured

The test stand `F:\WowOracle`, the real Wow.exe on its own mini-server, 1280×720.

- `tools/plates-scene.mjs`, `tools/plates-scene2.mjs`: creatures of all ranks, factions and statuses in front of the character.
- `tools/plates-probe.lua`: every part of every nameplate through Lua. Sizes, anchor points, textures, coordinates, colors, fonts. The result is in `runs/plates-probe*.txt`, the frames in `runs/plates*.png`.
- `tools/air-control.mjs`, `tools/air-control2.mjs`: jumps with keys pressed in the air. The mini-server writes all movement packets to `runs/moves.log`, the summary is in `runs/air-control*.txt`.
- The rules were read from the code: 0x0098f390, 0x0098ee30, 0x0098ef10, 0x0098e6e0, 0x0098e740, 0x0072b060, 0x00715720, 0x00719310, 0x00745dd7.

## The nameplate

All sizes are in units of a screen 768 high, and the UI scale does not affect them. At 720 it is 146.9 × 36.7 pixels.

| Part | What and where |
|---|---|
| Frame | `Nameplate-Border`, 156.651 × 39.163, the whole nameplate |
| Health bar | `UI-TargetingFrame-BarFill` with a color, 125.948 × 11.005, 4.86 from the left edge, 4.90 from the bottom, under the frame, the texture is cropped by value |
| Name | FRIZQT, 15.665, white, its bottom at the middle of the nameplate, centered, a shadow (1.567; −1.567) |
| Level | FRIZQT, 14.099, the center at 14.41 from the right and 11.12 from the bottom edge |
| Skull | `UI-TargetingFrame-Skull`, 15.665, instead of the level |
| Dragon | `EliteNameplateIcon`, a piece 0.578 × 0.844, 46.055 × 33.68, 4.70 to the right of the level and 1.57 below it, under the frame |
| Raid mark | `UI-RaidTargetingIcons`, a 4 × 4 cell, 31.33, its right edge to the nameplate's left edge |
| Threat flash | `UI-TargetingFrame-Flash`, a piece, 172.316 × 45.429, status 2 orange, 3 red |
| Highlight | `Nameplate-Glow`, additive, under the mouse |
| Cast bar | the same frame, mirrored, 19.58 lower, the spell icon 15.665 in place of the level box, the bar (1; 0.7; 0) |

Rules:

- **Position.** The top of the nameplate hangs on the name point (`PlayerName`, on a mount `PlayerNameMounted`, without them the model's height) plus 2/3 of a yard (0x00715720). The offset is set in the world while the size on the screen is constant, so on distant creatures the nameplate comes down onto the model.
- **Bar color.** An enemy is red, with `ShowClassColorInNameplate` in the class color. Then a player is blue, a friend green, the rest yellow. Someone else's tap does not change the color: measured on a creature with `UnitIsTapped`, the bar is red.
- **Level color.** Relative to the player's level: ≥ +5 red, ≥ +3 orange, ≥ −2 yellow, below that green down to a threshold of 4–8 (by the player's level), then gray.
- **Skull.** The boss flag in the creature template, or an enemy 10 levels above the player. Rank 3 without the flag gives no skull; this was measured.
- **Dragon.** The boss flag, rank 1 or 2. A rare one (4) does not have it.
- **The selected target.** The other nameplates get an opacity of 127/255, and the target is drawn on top of all (frame level 20 against 10).
- **Cast bar.** Only on the target, with `ShowVKeyCastbar` (on by default).
- **Who has no nameplate.** The dead, including those with loot: the body now has a loot beam. A template with `CREATURE_TYPE_FLAG_NO_NAME_PLATE`. Everything farther than 41 yards, the target being no exception.
- **Overlap.** `nameplateAllowOverlap` is 1 by default, so nameplates overlap. The upward shift is kept only for the value 0.

Removed because the original did not have it: percentages and numbers in the bar, the flash on a hit, an enlarged target with a golden frame, rank stars, a nameplate with a bag above a body.

## Marks above heads

These are real models (`Interface\Buttons\TalkToMe*.m2`), not text. They hang on `PlayerName` (0x00719310) and scale together with the creature: measured on a creature twice the usual size.

| Status | Model |
|---|---|
| 1 unavailable | gray `!` |
| 2 low level, available | yellow `!`, only when low-level quests are tracked |
| 3 low level, reward (repeatable) | blue `?`, likewise |
| 4 low level, available (repeatable) | blue `!`, likewise |
| 5 incomplete | gray `?` |
| 6 reward (repeatable) | blue `?` |
| 7 available (repeatable) | blue `!` |
| 8 available | yellow `!` |
| 9, 10 reward | yellow `?` |

The model plays clip 190 (0x007155bb), not 0: in 190 it is half a yard higher and sways. On clip 0 the mark sat right on the nameplate's name.

Now every quest giver has a mark, not only the one with a nameplate shown.

## Target pointers

Wow.exe 3.3.5a has no such pointers in the world; this is our addition. The icon was pinned 86 pixels to the right of the head so as not to cover the nameplate, so on distant creatures it seemed to point past them. Now it stands right above the creature, at the same point as the top of the nameplate, and takes that point from the model as drawn, not from the network position.

## In the air

To answer the owner's question: the original has almost no control in the air.

Captured on Wow.exe, the character's facing 0.7:

| Case | Distance flown | Flags |
|---|---|---|
| Running, nothing | 5.87 yards along the take-off direction | 0x1001 |
| Running, W released | 5.87 | 0x1001 → 0x5001, landing 0x0 |
| Running, S pressed | 5.88 | 0x21001, landing 0x2 |
| Running, strafe in the air | 5.86 | 0x81001, landing 0x9 |
| Running, a turn in the air | 5.89, the facing reached 2.55, the flight did not change | 0x1011 |
| Standing, nothing | 0 | 0x1000, xy 0 |
| Standing, W after 0.14 s | 1.6, xy 2.5 | 0x1001 |
| Standing, S | 1.9, backward, xy 2.5 | 0x1002 |
| Standing, W with a walk speed of 4 | xy 4 | |
| Standing, W with a run speed of 14 | xy 2.5 | |
| Standing, W, then S or strafe | the same as W alone | 0x21001, 0x81001 |
| Standing, W, then a turn | along the direction at the press | |

The rule:

- Direction and speed are set at take-off: where the keys were leading, and at what speed. Without keys the direction follows the facing and the speed is 0 (0x0098bff0 does not recompute them on a fall).
- A turn in the air turns the model but not the flight.
- A standing jump accepts one key: walking speed (the smaller of walk and run, 0x00987654), in the direction it pointed at the moment of the press. This speed holds until the ground.
- The other presses and releases go into the `PENDING_*` flags and take effect on landing (`input/AirKeys.ts`).
- A fall without a jump loses speed along the wall on a collision with it (0x007612b0). A jump with a set direction does not lose it and flies on when the wall ends.

Ours was different: the keys steered the character for the whole flight, releasing W stopped them in the air, and a standing jump with W flew at running speed.

Found along the way: in the jump block on the wire the cosine of the direction comes first (measured: 0.765 and 0.644 with the facing 0.7). The names in TrinityCore are swapped, and we read and wrote them the other way around. Between our own clients this went unnoticed, but the jumps of players with the real client were drawn mirrored about the diagonal. Fixed.

## What is not done

- **A mark on game objects.** Wow.exe also hangs it on an object with point 18 (0x00744460). The permanent models of our renderer are tied to units. Quest objects have no mark yet.
- **The cast shield.** The code draws `Nameplate-CastBar-Shield` instead of the frame, but the "cannot be interrupted" flag is not stored in our casts.
- **A red name for 5 seconds** (0x0098e5b0, the timer 0x1388): what triggers it was not found out.
- **The `nameplateShow*Pets/Guardians/Totems` buttons.** Not connected; pets and totems follow the general switches.
- **The default setting.** In the original nameplates are off until V is pressed (`nameplateShowEnemies` 0); ours has enemies on. Left as is: this is the owner's setting, not the look.

## Checked

Types, the tests `tests/air-control.test.mjs`, `tests/nameplate-original.test.mjs`, `tests/quest-marks.test.mjs`, `tests/nameplate.test.mjs` and the neighboring ones. 26 mutations of the rules, all caught.

A live run on the mini-server without Wow.exe: the jump packets matched the Wow.exe recording (`JUMP 0x1000 xy 0`, `START_FORWARD 0x1001 xy 2.5`, `STOP 0x5001`, `FALL_LAND 0x0`; when running `JUMP 0x1001 xy 7`, `STOP 0x5001`). The nameplates and marks were compared with the original on enlarged frames.

Not checked: with a real server and in a city, performance with many nameplates; the highlight under the mouse and the threat flash only by tests.
