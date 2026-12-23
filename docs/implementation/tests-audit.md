# Audit of the test suite (20.10.2026)

Read-only: not a single test was changed or deleted, there are no commits. The list below is a **proposal for the owner**; nothing is removed without the owner's approval.
Method: a static analysis of `tests/*.test.mjs` with scripts (imports, paths, exports, test names and modules, `skip` conditions) plus single runs of `node tools/run-tests.mjs tests/<file>` one at a time (96 files, 474 s in total; the full suite was not run).

## 0. Summary

| Metric | Value |
| --- | --- |
| `*.test.mjs` files | 1354 (≈16 MB of text, 9248 calls of `test(`/`it(`) |
| of them `framexml-*` / `glue-*` | 494 (5.6 MB, 2581 tests) / 47 |
| Files with a `skip` condition | 436 (337 of them with a `skip:` option on client/dataset data) |
| Tests importing `dist/code/...` (mapped to `src/` in `--source` mode) | 1278; there are no direct imports of `src/` |
| Small files (<3 KB and ≤2 tests) | 85 |

| No. | Category | Found | Recommendation |
| --- | --- | --- | --- |
| 1 | Sound and chat | 24 files by name + ≈34 by content | **Nothing to delete**: all the code is alive (see §1); merging chat −10 files |
| 2 | The subject of the test is gone | 0 files with a real dependency; 1 failing test; 11 mentions of fengari only in comments | fix 1 test, 6 comments |
| 3 | Duplicates and overlaps | 80 "stems" from 201 files → a merge map (§3) | ≈ −120 files without losing checks |
| 4 | Not executed on this machine | ≈30 files depending on modules/external data, ≈20 tests are really skipped | see §4 |
| 5 | Slow | `*-vertical` and `*-integration` | see §5 |

## 1. Out of scope: sound and chat

The owner's decision of 29.09 removed sound and chat **from the work plan**, not from the code. The check: `ChatProtocol`, `ChatDock`, `ChatFormat`, `ChatLink`, `ChatInputOwner`, `FrameXmlChatApi`, `FrameXmlChatColors`, `ChannelProtocol`, `Sound`, `SoundClient`, `WeatherSound`, `GlueAudio`, `SoundMetadata` — all the files are in place and are imported from 38 files of `src/` (`EnterWorld.ts`, `Context.ts`, `WorldClient.ts`, `Gateway.ts`, `LiveWorldSeam.ts`, `CannedWorldSeam.ts`, `FrameXmlWorldMount.ts`, `GmConsole.ts` and others). So **there are no tests that guard only removed behavior**; deleting them without deleting the code means taking the guard off living code. The decision for the owner: either leave it as it is, or first decide the fate of the code (outside the scope of this audit).

**A. They guard shared code the stock UI needs (keep):**
- `framexml-chat-api` (15 tests) — the chat C API bindings; `ChatFrame.lua` does not come up without them.
- `framexml-chat-integration`, `-stock-slash`, `-ownership`, `-dock-selection`, `-colors`, `-parentkey`, `-vertical` — the real `ChatFrame.xml/lua` from the client (colors, slash commands, ownership of the input field).
- `framexml-chat-seam` (13 tests) — the chat pump and the whisper log `GetAutoCompleteResults` (shared with autocomplete).
- `framexml-seam-minimap-chat` (26 KB) — mostly the minimap and CVars, chat is only in the name.
- `framexml-cvar-gmchat` — GM chat (plan item 8.17 "Support" is kept).
- `chat-input-owner`, `chat-key-bindings` — the owner of the Enter key and the migration of saved key tables (not only chat).
- Others where chat is a part of another subsystem: `framexml-seam-residuals` (78 mentions), `framexml-message-frame` (30), `framexml-mechanics-seam`, `framexml-auction-seam`, `framexml-achievement-live-seam`, `combat-log-filters`.

**B. They guard standalone code outside the plan (keep; move to a "rare" run if wanted):**
`chat` (the packet protocol), `chat-format`, `chat-link`, `chat-whisper`, `chat-dock-coalescing`, `channel-roster`, `sound` (87 KB, 34 tests, the gateway's `SoundMetadata`), `weather-sound`, `glue-audio`, `lfg-proposal-sound`, `framexml-play-sound`. Not all of them work without the client/dataset: `sound` reads DBC (the data is present in this environment).

**Merging (only if the owner wants fewer files):** `framexml-chat-parentkey` (1 KB) → `framexml-chat-vertical`; `chat-whisper` → `chat-format`; `framexml-play-sound` → `framexml-chat-api` or a separate `framexml-sound`.

## 2. The subject of the test is gone

- Missing files: path strings, `new URL(..., import.meta.url)`, `join/resolve(...)` were checked (47 matches, all of them inline fixtures/texts or optional external directories). One is really missing: `framexml-dom.test.mjs:1815` reads `tswow-install/.../TSAddons/custom-companions/addon/addon.lua` (the installation has no modules except `default`) — the test is skipped (`skip: !existsSync`), see §4.
- Exports: 10,576 named imports from `dist/code/*`/`src` were checked against `export` in `src/` — **not a single missing symbol** (7 hits are comments in curly braces).
- **Fails now:** `tests/gateway.test.mjs:796` "Spell DBC metadata resolves localized names, icon paths and cooldowns" — the `deepEqual` on `attributes` diverges (the expectation lags behind the `/dbc/spells` schema, which has grown to `v=20`). This is an outdated expectation, not a deletion: fix it, do not delete it.
- fengari: neither the code nor the tests have an import or a dependency. 11 files mention it **only in comments** ("historically"): `framexml-bit`, `framexml-saved-variables:423`, `glue-lua-base51`, `glue-lua-large-number`, `glue-lua-natives`, `glue-lua-next-walks`, `glue-lua-strings`, `glue-lua`, `lua-shim-cost`, `lua-wasm-api`, `vite-config:15`. The checks themselves (the order of `pairs` as in PUC, `fmod`, large numbers) guard the current WASM VM and stay. Recommendation: rename/clean up the comments and names (`glue-lua-large-number` is named "after fengari").
- Candidates for a review: `attachment-sheath` (the comment "superseded by Wow.exe 0x0072b7f0"), `camera-views-ordinary` (the comment: "real CameraRig module … gone with advanceCameraFollow") — check whether the checks still exercise real code and not a baseline copy.
- Version ladders (support for an old gateway): `visual-tile-v5`/`-v7`/`-dedupe`/`-sidecar`, `spell-metadata-v16`/`-v17`, `light-data-v5`, `terrain-splat-v2` — the route `/dbc/spells` is already at `v=20`, and v16/v17 are subsets; it is the owner's decision whether backward compatibility with an old gateway is needed.

## 3. Duplicates and the merge map

The principle: one file per subsystem, keeping every `test()` (a mechanical union, without losing checks). Suffixes by group: `-vertical` 82 files, `-seam` 72, `-controller` 20, `-metadata` 16, `-integration` 15, `-lifecycle` 13, `-model` 12, `-review` 9, `-regression` 8. The "overlaps" are confirmed by a common set of imported modules: for example, 19 files `CannedWorldSeam+FrameXmlBoot+FrameXmlCorpus+mpq+paths`, 16 files `FrameXmlBoot+GlueLoader+FrameXmlDomRenderer`, 15 files `FrameXmlBoot+GlueLoader`.

### 3.1. The proposed merge (stem → files; tests/KB in parentheses)

Large subsystems (one file `framexml-<stem>.test.mjs` each, or two: `-seam` and `-vertical`):
- **merchant** (6 files): controller, metadata, mount, mounted-token, seam, vertical → 1 (≈10 tests, ≈24 KB in all). Plus `framexml-merchant-bridge`, `-confirmation-contract`, `-live-merchant-seam`.
- **quest** (5): controller, integration, lifecycle, mount, seam → 1–2; plus `quest-poi`+`quest-poi-review`, `quest-fading-review`, `quest-log-*`.
- **achievement** (4): live-seam, mount, seam, vertical → seam+live-seam / mount+vertical (2).
- **auction** (4): controller, live-seam, seam (23 tests), vertical → 2.
- **aura** (4): integration, performance, seam, vertical; **aura-dispel** (3) → 2.
- **character** (4): controller, integration, seam, vertical → 2.
- **chat** (4): api, integration, seam, vertical (+ ownership/colors/...) → see §1.
- **friends**, **gossip**, **guildbank**, **mail**, **lfd**, **loot**, **popups**, **tradeskill**, **calendar** (3–5 files each: controller / seam / live(-seam) / vertical / model / route) → 2 files each: "seam+controller+live" (fast) and "vertical" (heavy, with the MPQ).
- **arena**, **pvp**, **spellbook**, **talent**, **castbar**, **bag**, **bank**, **honor**, **skill**, **reputation**, **encounter**, **multicast**, **minimap**, **itemtext**, **taxi**, **trade**, **trainer**, **stable**, **petition**, **hud-mechanics/mechanics**, **combatlog**, **targetframe**, **talent-preview** (2–3 files) → 1 file per stem.
- 80 stems in 201 files in all → ≈80–90 files: **−110…−120 files**.

Small "follow-up" files without a subject of their own (85 of them, <3 KB, ≤2 tests): in `framexml-*` — `arena-controller`, `character-points-seam`, `chat-parentkey`, `faction-by-id-seam`, `fallback-notices`, `get-spell-info`, `has-pet-ui-creator`, `honor-seam`, `lfd-reward-items`, `lua-compat`, `merchant-controller`, `merchant-mounted-token`, `merchant-seam`, `model-preview`, `object-type`, `paperdoll-textures`, `parent-name`, `quest-controller`, `reputation-resolver`, `setid-unchanged`, `spell-tooltip-references`, `spellbook-controller`, `spellbook-not-ready`, `spellbook-tabs`, `stage-scale`, `stub-floor-touch`, `talent-controller`, `tooltip-spellbook-load`; outside it — `battleground-client/-metadata`, `character-options-route`, `liquid-route`, `local-asset-health-nonce`, `glue-highlight-texture`, `glue-widget-anchors`, `glue-lua-large-number/-stack`, `lua-shim-cost`, `key-bindings-window`, `welcome-hints`, `parity-core-fingerprint/-external-resources/-native-profile`, `quest-failure/-giver-mark/-share-guard`, `showing-helm`, `stop-gateway`, `logout-countdown`, `unit-frame-range` and so on (the full list is the script's output: files with `size<3000 && tests<=2`). Each is merged into the nearest file of its subsystem.

### 3.2. Other groups without the framexml prefix

- The route contract "version, path and validator" is repeated in 9 files (`area-triggers`, `combat-animations`, `creature-type-metadata`, `framexml-glyph`, `framexml-pet-food-types`, `framexml-regen-stats`, `framexml-titles`, `framexml-trainer-groups`, `wmo-area`; 4 tests with the same title "the route answers through the catalog table with the Origin and version checks", 3 more — "version is pinned…"). The common `gateway-catalog-routes.test.mjs` already checks Origin 403 / `?v=` 400 / not cached / 500 — as a table. Proposal: leave only the check of the **contents** in these files and replace the common part with a row in the `gateway-catalog-routes` table.
- 29 `*-metadata`/`*-route` files (barber×2, spell-metadata×7 [`-dedupe`, `-usable`, `-v16`, `-v17`, …], battleground, dungeon-encounter, lfg-dungeon, reputation, taxi, vendor-cost, vehicle-catalog-route…) are candidates for a "route → columns" table (−10…−15 files).
- `-review`/`-regression` (17 files): `glue-rename-review` (13 tests, `glue-rename` next to it), `light-data-v5-review` (`light-data-v5` next to it), `liquid-families-review`, `mirror-image-review`, `vehicle-trajectory-review`, `framexml-quest-poi-review`, `tooltip-l4-review`, `native-item-duration-l4-review`, `spell-visual-review-e`, `*-regression` (`world-interaction`, `tab-order`, `ui-interaction`, `native-ui`, `hud-aura-quest`, `terrain-indoor-visual`, `collision-foliage`, `framexml-live-character`, `framexml-lua-error`) → merge into the subsystem's file (−17).
- Chains of one subsystem: `character-atlas-*` (5 files, one module `CharacterAtlas`) → 1; `animation-*` (clip-cache, palette, rig-performance, `rig-pose-freeze`) → 1; `terrain-request-cap/-fairness`, `terrain-probe-alloc` → 1; `environment-*` (6) + `rendered-records`, `shadow-caster-writers`, `sun`, `wmo-floor-visual-cache` (8 files on `WorldRenderer3D`) → 2; `spell-visual` + `spell-visual-lifecycle` (89 tests, 100 KB) → keep separate (because of the size); `glue-lua-*` (8 files) → 3; `group-model`+`group`, `guild-model`+`guild`, `item-tooltip`+`item`, `mail`+`mail-ui`, `render-cost`+`render` — merge in pairs; `visual-tile-v5/v7/dedupe/sidecar` → 1.
- Only 4 test titles coincide between files: there are almost no verbatim copies, so the duplicates are by **topic**, not by text.

Total for the category: ≈ −150 files with the same number of checks.

## 4. Skips on this machine

The data is in place: the client `F:\Circle` with `Data/`, `dbcDirectory` (247 DBC files, including `Vehicle`, `VehicleSeat`, `SpellMissile`, `Spell`, `SpellChainEffects`, `Map`), `maps`, `vmaps`, `luaxml/Interface`, `data/visual-dbc`, `data/horizon`, `src/generated/client-data/{animations,classIcons,globalStrings}.ts`. So the `skip` conditions on the client (≈163 places), on DBC (≈60) and on generated data **are satisfied** — these tests run. The measurement confirmed it (`# skipped 0` for `dbc`, `mpq`, `wmo`, `framexml-corpus`, `sound` and so on).

Really skipped (the run of 20.10):

| File | Skipped | Reason | Executed anywhere? |
| --- | --- | --- | --- |
| `particles` | 9 of 44 | `M2_SAMPLE_ROOT` is not set (unpacked v264 models are needed) | only if the owner unpacks the samples — otherwise nowhere |
| `m2-particles` | 4 of 8 | the same | the same |
| `window-schema` | 2 of 27 | no `CONTENT_STUDIO_DIR` / no studio screen | only with the studio configured |
| `tswow-minimap-hub-host` | 3 of 3 | no modules (`modules/` contains only `default`) and no typescript-to-lua | only with the modules installed |
| `tswow-survival-packet-routing` | 1 of 1 | no `survival` module | the same |
| `framexml-socketing` | 1 of 1 | no gem-abilities and no TSWoW libraries | the same |
| `framexml-socket-vertical` | 1 of 5 | no gem-abilities module | the same |
| `framexml-talent-addon-integration` | 2 of 4 | no retail-talents module | the same |
| `framexml-tsaddon-real-entry-backlog` | 1 of 1 | no FrameXML with TSWoW addons | the same |
| `framexml-dom` | 1 of 40 | no `custom-companions/addon.lua` | the same |
| `character-body` | 1 of 27 | "classic" requires the absence of overlay/patch-W…Z — this does not happen on the live chain | **nowhere** on the owner's machine (patch-W is legitimate) |
| `local-patches` | 1 of 12 | case-collision only on a case-sensitive file system | only on Linux/CI |

Other files that depend on modules/the TSWoW installation (not measured, by the number of mentions of `skip` reasons): `framexml-addon-metadata`, `framexml-addon-runtime`, `framexml-addons-only-messages`, `framexml-client-network`, `framexml-corpus`, `framexml-tsaddon-{contract,entry-backlog,generated,lint,loading-screen}`, `tswow-require-preload` (runs: 3/3), `module-loader`, `patch-status`, `settings-owner-defaults`, `spell-visual-review-e` — they partly depend on modules; by the rule "module tests are skipped with a reason" this is normal.

Remarks:
- 38 files contain a hard-coded path `F:\Circle`/`F:\tswowRoot` (for example `animation`, `framexml-corpus`, `framexml-vehicle`) and work only here; they should be moved to `tools/paths.mjs`.
- The recommendation on "never executed": `particles`/`m2-particles` (13 tests) — either document `M2_SAMPLE_ROOT` and the samples, or mark them as a "manual check"; `character-body` no. 14 — decide whether to replace the test with a check on the live chain.

## 5. The slowest (measured by a single run, including ≈0.5 s of startup)

The time of 96 files is 474 s, that is ≈5 s on average; the other 1250+ files were not measured. From the top:

| File | s | tests |
| --- | --- | --- |
| `framexml-popups-vertical` | 35.3 | 22 |
| `framexml-achievement-vertical` | 28.7 | 15 |
| `framexml-friends-vertical` | 24.9 | 12 |
| `framexml-mail-vertical` | 18.6 | 7 |
| `framexml-auction-vertical` | 18.1 | 9 |
| `framexml-lfd-vertical` | 16.1 | 8 |
| `framexml-calendar-vertical` | 15.7 | 11 |
| `framexml-tradeskill-addon-integration` | 13.7 | 4 |
| `framexml-petition-vertical` | 13.6 | 6 |
| `framexml-trainer-addon-integration` | 10.5 | 2 |
| `framexml-loot-vertical` | 10.0 | 10 |
| `framexml-socket-vertical` | 9.6 | 5 |
| `wmo` | 9.6 | 29 |

These 12 `*-vertical` files give ≈206 of 474 s; `*-integration` ≈80 s. The reason is the loading of the real `FrameXML`/MPQ corpus (`FrameXmlBoot` + `FrameXmlCorpus`) in every file. Conclusion: merging the `-vertical` files of one subsystem into one process will not speed things up by itself; a common corpus cache between files will (or one loaded corpus for several subsystems in one file, `concurrency` 1). In all there are 82 `*-vertical` + 15 `*-integration` + ≈30 `-addon-*` files (≈25% of the suite by time; an estimate from the sample, not a measurement).

## 6. The recommended list for approval

1. **Fix**: `gateway.test.mjs:796` (an outdated expectation).
2. **Merge without losing checks** (§3): ≈150 files → ≈ −150; first `merchant`, `quest`, `achievement`, `auction`, `friends`, `mail`, `popups` (they are also the heaviest), then the small files (<3 KB) and `*-review`/`*-regression`.
3. **A table of route contracts**: remove the duplicate Origin/`?v=` checks from 9 files (§3.2).
4. **The fengari comments** — clean up in 11 files (§2); rename `glue-lua-large-number` and `lua-shim-cost`.
5. **Sound/chat**: deleting anything is not recommended (the code is alive); the decision is to leave it or first to decide the fate of the code.
6. **Executed nowhere**: `particles`/`m2-particles` (13 tests), `character-body` no. 14 — document the data or turn them into manual checks.
7. **The paths `F:\…`** in 38 files — to `tools/paths.mjs`.
8. **Decide on the version ladders** (`spell-metadata-v16`, `visual-tile-v5`, `light-data-v5`): whether compatibility with an old gateway is needed.

## 7. Done on 20.10: the merge (item 2, in part)

The owner approved the merge. 196 files were merged into 67: the suite now has 1225 files instead of 1354, and all checks are kept. The names in the lists above are the former ones.
- FrameXML: 144 light files → 49 (`framexml-<subsystem>.test.mjs`; `framexml-live-*` went into their subsystem; where the name is already taken by a heavy file — `-core`: `framexml-calendar-core`, `framexml-dom-core`, `framexml-quest-poi-core`). Runs before/after by group: 881 tests, 0 failures, the numbers matched.
- Outside FrameXML: 52 → 18 (`character-atlas`, `environment-{models,index,admission}`, `glue-lua`, `spell-metadata`, `visual-tile`, `terrain-requests`, `animation-runtime`, the pairs `group`/`guild`/`item`/`render`/`light-data-v5`/`liquid-families`/`mirror-image`/`vehicle-trajectory`/`spell-visual`). 409 tests, the numbers matched.
- The method: the imports are lifted to the header without duplicates, and the body of each former file is in its own block `{ … }` with the label `// ── <former name>`, so helpers and module loads do not collide. References to the former names are corrected in `docs/implementation/`, in the comments of `src/`, `tools/` and the tests.
- Not merged (still separate processes): files with `before/after` hooks, those writing to `globalThis`/`process.env`, the heavy ones that load the FrameXML/MPQ corpus (`*-vertical`, `*-integration`), and `-regression` files without a host file.

Limitations: the full suite was not run; the number of skips comes from running 96 files (not all 436 with `skip`), and for the rest from a static analysis of the conditions and a check that the data is present.
