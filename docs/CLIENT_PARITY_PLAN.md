# Plan for bringing WebClient closer to WoW 3.3.5a

This document sets the method and the acceptance criteria. The open items are in the [single work plan](WORK_PLAN.md), the owner's live checks are in [LIVE_CHECKS](LIVE_CHECKS.md). The log of slices up to 10.10, the blockers and the matrices [P0](https://github.com/MrGreenCheezz/tswow-web-client/blob/a6ea642fe3d524aa127bfb4d2795ab2ddad7a70f/docs/archive/parity/parity-p0-matrix.ru.md) and [P1](https://github.com/MrGreenCheezz/tswow-web-client/blob/a6ea642fe3d524aa127bfb4d2795ab2ddad7a70f/docs/archive/parity/parity-p1-matrix.ru.md) are in the [archive](https://github.com/MrGreenCheezz/tswow-web-client/blob/a6ea642fe3d524aa127bfb4d2795ab2ddad7a70f/docs/archive/README.md); the end-to-end scenarios of the matrices are stage 14 of the plan.

The evidence for the plan's items is in the [audit of 28.09](https://github.com/MrGreenCheezz/tswow-web-client/blob/a6ea642fe3d524aa127bfb4d2795ab2ddad7a70f/docs/archive/parity/audit-2026-09-28.ru.md); the performance details are in the [optimization catalog](OPTIMIZATION_CATALOG.md).

State of the analysis: September 23, 2026. The purpose of this document is to set verifiable work, not to declare the client's current state finished. The initial analysis was done from the working sources without running the original client and without new FPS measurements; later there was a login to the local realm through WebClient and a first browser pass. Two old frames of the chosen original client were found in `F:\Circle\Screenshots`; they are suitable for a qualitative comparison of Goldshire but do not form a synchronous pair with WebClient. The tree already has many uncommitted changes; historical results from `bench/` and the documents are not a baseline for the present tree.

## 1. What counts as the reference

The target profile: the original client **WoW 3.3.5a build 12340**, data and the `ruRU` locale from the chosen client set, a compatible TSWoW/TrinityCore from the WebClient configuration. For each comparison record the hash of the WebClient sources, the core's revision, the fingerprint of the dataset and the client assets, the realm, resolution and DPR, UI scale, graphics settings, the character and its gear. Do not include passwords, session keys or the contents of `.env` in the artifacts.

The reference has three sources:

1. **The original client**: the look, the sound, the controls, the layout of the interface, the order of the user's actions.
2. **The chosen TrinityCore/TSWoW core**: the directions and formats of packets, the authoritative outcome of game actions, the availability of functions on this particular realm.
3. **The original MPQ/DBC/FrameXML**: models, textures, animations, tables, Lua/XML and their load order.

Paired capture needs a fixed "3.3.5a" profile. By default `src/browser/ui/SettingsModel.ts` turns on several `faithful-plus` effects and a grass multiplier of 2; these settings are not suitable for an uncalibrated comparison with the original. The first control profile has already been added to the settings window: it sets render scale 100%, turns off automatic quality changes and the extra effects, and returns the grass multiplier to 1. It is **not calibrated** yet by light, camera and real frames of the original. Resolve doubtful interpretations of tables, for example grass density, by comparison with the reference and not by picking a pretty picture.

For live scenarios use a dedicated test realm or an agreed snapshot of the state. Do not treat the working DB as a disposable fixture. Check random outcomes against the permitted rules and the server's state, and deterministic fields exactly.

## 2. The current position and the risk of false "readiness"

- All 514 live incoming opcodes of the chosen core have a branch in the client; `src/generated/protocol-data/dead-opcodes.md` puts another 147 among those unused in this build. A branch is not an effect: the count of 01.10 (5.29, `src/world/IgnoredOpcodes.ts`, checked by `tests/opcode-coverage.test.mjs` against the header of `OpcodeBacklog.ts`) is 485 with an effect, 18 without an effect by design, 0 planned, 11 without a plan item (05.10: SMSG_MIRRORIMAGE_DATA dresses the unit, 6.11b; 02.10: SPELLLOGEXECUTE and ENCHANTMENTLOG went to the combat log, 3.01; five handlers of 5.22 got the reaction of Wow.exe, SERVER_FIRST_ACHIEVEMENT is by design: only a chat line); at run time they are counted by `webclientIgnoredOpcodes()`. `tests/opcode-coverage.test.mjs` counts the presence of `OPCODES.NAME` in the sources and forbids "parse and return true" branches outside the registry. A name in the code does not confirm correct parsing, state, UI and the outcome of the action. `src/world/WorldClient.ts` records handling errors and continues the session. Check opcode coverage with live scenarios and `webclientUnhandledOpcodes()` together with packet errors.
- The world already has terrain, WMO, M2, water, lighting, weather, effects and streaming. First measure the specific gaps and frame differences; the admission limits in `src/browser/render/WorldRenderer3D.ts` can hide objects even when the asset is present.
- The GlueXML login screens are used by default. The stock **world** FrameXML is turned on by the setting "Original WoW interface" («Оригинальный интерфейс WoW», `originalFrameXml` in `src/browser/ui/SettingsModel.ts`, off by default); the parameter `?framexml=1` / `?framexml=0` only overrides it for diagnostics (`frameXmlFlagEnabled` in `src/browser/framexml/runtime/FrameXmlWorldPolicy.ts`). Without the setting the HUD is our own DOM. FrameXML loads a limited part of the stock TOC and uses a mixed UI in places (`FrameXmlCorpus.ts`, `FrameXmlWorldMount.ts`).
- The known unfinished user paths at the start of the work: the FrameXML vendor excluded goods with `ItemExtendedCost` (`FrameXmlMerchantMetadata.ts`); `ArenaRegistrarFrame` is excluded from the current TOC because of a missing packet seam (`FrameXmlCorpus.ts`). In the current slice the extended cost and the stock purchase confirmation were checked on a mounted MPQ/canned seam; the server-side charge was not checked. Buying a skill from a trainer **already has** the path `BuyTrainerService` → `WorldClient.learnFromTrainer` → `CMSG_TRAINER_BUY_SPELL`; the assumption of a no-op written down earlier was wrong. The live result of both paths still has to be checked. Check their status in the alternative DOM UI separately.
- `bench/run.mjs` already gives a reproducible A/B **between versions of WebClient** at 1280×720 with fixed assets. Its PNG comparison is not a comparison with the original WoW. The formal loop (`BenchmarkManifest.ts`, `FormalRenderBenchmarkRunner.ts`) is still waiting for approved replay fixtures, including Goldshire and Stormwind. Do not carry old baselines over to the current changed tree.

## 3. The unit of work and tracking of progress

The unit of work is an **end-to-end game scenario**, not a separate file, screen or opcode. For each scenario start a record:

| Field | What to write down |
| --- | --- |
| Environment | Revisions, the fingerprint of assets and dataset, the character, the starting state, the settings |
| Actions | The player's exact steps in the original and in WebClient |
| Network | Outgoing/incoming packets, required fields, parsing errors, unexpected and unhandled opcodes |
| World | The server's authoritative state before/after, objects, items, auras, currencies, position |
| Screen/sound/input | Reference frames or a short recording, the reaction of elements and keys, the expected sounds |
| Quality | Load time, RAF p50/p95/p99, 1% low, frames >50/100 ms, CPU/GPU, memory |
| Result | `not checked` / `differs` / `fixed` / `accepted`, links to the artifacts |

A scenario is accepted when the request reaches the server, its result matches the core's rules, the world model and the screen reflect the result, repeating/closing/reconnecting does not break the state, and all the packet errors noticed in this scenario have been analyzed. For nondeterministic outcomes document the invariants. A successful unit test alone, or the presence of an opcode handler, does not close a scenario.

### The initial register of scenarios

**P0, continuous play:** login → character selection/creation → entering the world; moving/turning/jumping/swimming/changing zones/teleport; target selection, auto-attack, an ordinary and a ground-targeted spell, auras/cooldowns, death and resurrection; an NPC → accepting a quest → progress → turning in → the reward; loot, bags and equipment; logout, disconnect and repeated login. Check a single player and a second player where the result is visible to others.

**P1, the ordinary systems of Wrath:** a vendor with gold and `ItemExtendedCost`, a trainer, talents/the spellbook, the bank, mail, the auction house, a group, chat, trade, a guild, a pet, transport, LFG and the PvP queue. Check the error dialogs: no money, a wrong target, a full bag, a cancel, an expired invitation.

**P2, full coverage of the chosen realm:** arenas and charters, professions and crafting, achievements/the calendar, macros and TSWoW addons, rare states of combat, weather, dungeons and transport. Refine the P2 priority by what this core really offers and what players use.

P0/P1/P2 denote the order of checking and do not claim that an implementation is absent. If a module already exists, first check it with an end-to-end scenario and record the specific defect.

For the current stage, "the game looks and feels like 3.3.5a", the scope of completion is **all the listed P0 and P1**, the mandatory reference scenes from section 4 and the quality threshold from section 6. P2 remains a separate list for widening the completeness of the chosen realm. A defect inside the stage gets a severity: `S0`, the action is impossible or the server's result is wrong; `S1`, a visible mandatory object/animation/UI element is missing or the scenario regularly hangs; `S2`, a local visual or convenience difference in a working scenario. At the end of the stage 0 open S0/S1 are required; an S2 must have a reference, a reproduction and a priority. Inside P0/P1 first fix the S0/S1 that players meet most often; take the estimate of effort into account after the defect is confirmed.

## 4. Comparing the look and the interface

Put together a catalog of reference scenes: login/character selection; Goldshire and Stormwind; a WMO interior; a shore and an underwater camera; rain/snow; a dense crowd; a fight with several effects; characters of different races/genders, gear and poses. `character-lab.html` is suitable for a separate matrix of characters, while game scenes check streaming and the HUD.

For each scene fix the position and orientation of the camera, FOV/distance, time, weather, NPCs and their state, resolution, UI scale and settings. Take several repeats of the original to determine the natural spread caused by animation and time. First compare the set and placement of objects, then geometry/animation, materials/color/light/fog, effects, UI and sound. Use a paired overlay, marked regions and similarity metrics whose thresholds are fixed after the repeats are calibrated. The difference between WebGL and the old renderer makes an exact pixel match unsuitable as the only criterion. For WebClient before/after regressions a bitwise comparison in deterministic scenes remains useful.

For paired PNGs there is already `tools/compare-parity-png.mjs`: it gives an overlay, a heat map, errors by region and the range between repeats of the original. Without agreed frames it does not give the status "accepted"; keep the images outside Git.

In a warmed-up reference scene require **0 visible stand-in/stale models, 0 terminal asset errors and 0 missing mandatory objects**. Take into account the reasons from `StandIn.ts` and the admission limits of `WorldRenderer3D.ts`; raise a limit after the gap is established and the price is measured.

For the interface compare more than a screenshot: size/anchor/textures/fonts, hover/pressed/disabled, focus and keys, drag and drop, the update after a server event, closing and reopening. Make the world FrameXML the ordinary mode after the P0 UI is accepted and there are no overlaps with the mixed DOM areas; the C API stubs on these paths must have a specific check or an implementation.

## 5. Opcodes and mechanics

Do not extend the list by opcode count for the sake of a percentage. For each difference trace the chain **action → CMSG → SMSG response/updates → `WorldState` → UI**. Verify the schema against the chosen TrinityCore and the generators. Test packet fixtures, then the live result on the same server. `webclientUnhandledOpcodes()` and `onPacketError` must be empty on accepted scenarios; deliberately ignored messages must have a documented reason and a separate counter.

The game decision stays on the server. WebClient may predict movement or show a preliminary highlight, but the final health, damage, loot, money, quests and rights to an action are checked by the authoritative state. Replace a byte-exact comparison of random damage or loot with a check of the permitted outcome and the following state.

## 6. Performance without losing likeness

The first action is to take a **new** baseline of this tree: at least three identical live 60-second passes for movement/turning, a city and a crowd, an interior and a first fight; separately, a cold load and a warmed-up scene. `O` → freeze recording and `bench/analyze-live.mjs` already give a breakdown of the frame. For an A/B use `bench/run.mjs` only when the fingerprints of code/assets/browser/GPU/settings match and the comparison flag is valid. Fix the replay fixtures before applying the formal loop of 10×90 seconds.

Choose an optimization by the hot phase of the current profile: object admission, building terrain/WMO, matrices/skeletons, draw submission, shaders/textures, the HUD or the gateway. A spatial index, build quotas and LOD already exist; there is no need to introduce them again because a task's name says so. For a candidate keep the same visible objects, geometry and effects, then compare the p95/p99 of the full frame, 1% low, memory use and the visual references. An isolated CPU win does not prove that the whole game got faster.

The proposed first threshold, to be agreed for the target PC: at 1920×1080/DPR 1, with a fixed quality profile and after warm-up, **p95 RAF ≤16.7 ms, p99 ≤33.3 ms and 0 frames >100 ms in 60 seconds** in all P0 scenes; no constant growth of resident textures/geometry over three repeated routes. The project's existing goal of **120 FPS** is a separate, stricter stage: p95 ≤8.33 ms on the same defined scenarios without reducing the mandatory visual completeness. Approve the numbers after the hardware is fixed and a new baseline is taken; historical results do not confirm that they are reached.

## 7. The order of execution for the next Codex tasks

1. **Fix the environment and the matrix.** Save the fingerprint of the current tree and the sources, choose a test realm, write up the P0/P1 records and 6–8 reference scenes. First get the data of the original client and fresh live recordings of WebClient.
2. **Create the 3.3.5a profile and the comparison tools.** Fix the settings, make paired frames/videos and the scenes' metadata. Bring the pending replay fixtures in `BenchmarkManifest.ts` to verified recordings.
3. **Go through P0 one scenario at a time.** Fix the errors found in packet format, world state, input and display. After each fix run a direct `tsc --noEmit`, narrow source tests, a browser scenario and, when a server is needed, a live check. Do not change generated tables by hand.
4. **Finish the stock UI.** Check P0/P1 with the setting "Original WoW interface" («Оригинальный интерфейс WoW») on (or `?framexml=1`), replace the stubs by measured use, finish the mixed areas, and make this HUD the ordinary mode only after the criteria are green.
5. **Close visual differences by class of cause.** The priority: a missing object/a wrong model or animation → camera/geometry → light/fog/material → effects → small details. After each class repeat the corresponding reference scenes.
6. **Optimize a confirmed bottleneck.** Run a comparable A/B and a check that the picture is unchanged; update the baseline only after the result is accepted. In parallel close P1/P2 by real use.
7. **The release pass.** All P0 and P1 scenarios are green, all mandatory reference scenes are without S0/S1 differences, the browser and the live realm are checked, the current FPS gate is passed. The remaining S2 and P2 are listed as a specific backlog with a reproduction and the reason for the priority.

This is a plan of execution. The first practical slice must be the matrix of reference scenarios and a new baseline: without them it is impossible to rank the other improvements honestly or to call the client similar to the original by a verifiable criterion.
