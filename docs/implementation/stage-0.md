# Stage 0. Preparation and the owner's decisions

> Part of the [implementation plan](https://github.com/MrGreenCheezz/tswow-web-client/blob/a6ea642fe3d524aa127bfb4d2795ab2ddad7a70f/docs/archive/IMPLEMENTATION_PLAN.ru.md). The items of the stage are in the [work plan](../WORK_PLAN.md).

### 0.1 — Gateway restart
- **Approach.** An action of the owner. The agent does not restart the gateway: the owner's rule of 25.09, and the classifier refused `Stop-Process`. Ask for it before a milestone in which `src/gateway/**` changed (M-2, 10.x), and after the parallel session's work on global WMOs.
- **The owner's steps.** `bat\11 Gateway - restart.bat`: since 26.09 it rebuilds `dist/code` itself if `tools/gateway-build-stale.mjs` sees an outdated build.
- **Check.**
  - `curl -s -o NUL -w "%{http_code}" -H "Origin: http://127.0.0.1:5173" http://127.0.0.1:8090/dbc/char-titles` → 200.
  - `.runtime/node/node.exe tools/gateway-build-stale.mjs` does not print "stale".
  - `npm run doctor` → 0 errors.
- **Dependencies.** Unblocks 14.21 (titles), 7.01 (dungeons made of one WMO), all M-2 routes of the new milestones.

### 0.2 — Git: commit the work, restore the license files
- **Approach.** Only at the owner's request: a commit is the owner's decision. The proposed order:
  1. `docs/` in a separate commit (now 0 files in the index).
  2. The uncommitted diff (400 changed, 741 new files) — as a series of commits by area. Group by `git status --short` and by directory: `src/world`, `src/browser/framexml`, `src/browser/ui`, rendering, `src/gateway`, `tools`, `tests`, `electron`, `bench`.
  3. In a separate commit restore `NOTICE.md` and `tools/dbd/README.md` from `HEAD` (`git show HEAD:NOTICE.md`) or correct the references: `package.json:5` (`"license": "SEE LICENSE IN NOTICE.md"`), `LICENSE:4`, `vite.config.mjs:79` (the text `LOCAL_ONLY`), `src/generated/dbcLayouts.ts:2`, `tools/generate-dbc-layouts.mjs:28`, `tools/dbd-tables.mjs`, `tests/dbc.test.mjs:112`, `src/gateway/SoundMetadata.ts:142`.
  4. `src/browser/glue/README.md` and `src/browser/framexml/README.md` — restore them or remove the reference `GlueLua.ts:44`.
- **Check.** `git ls-files docs | wc -l` > 0; `grep -rn "NOTICE.md" package.json LICENSE vite.config.mjs` points to an existing file; `tests/dbc.test.mjs` passes.
- **Risk.** Commits made while parallel sessions are working will capture their unfinished changes. Commit in a pause, or only your own files; `git add -p` is not available here, so add files by name.

### 0.3 — Test rules in the code, not only in the hand-off
- **Approach.**
  - A new `tools/run-tests.mjs` — a single entry point for running tests:
    - sets `NODE_OPTIONS=--max-old-space-size=4096` for the child processes: the heap limit turns the former "runaway" to 101/131 GB into a quick failure of one file;
    - passes `--test-concurrency` (1 by default for a list of files, 4 for a full run) and `--test-timeout=240000`;
    - with the key `--watchdog` it polls `Win32_Process` once per 2 s and stops only `node.exe` processes with `register-test-sources` or `--test` in the command line and a working set > 6 GB; it does not touch the processes of the TSWoW console, the gateway and Vite;
    - prints the memory peak at the end.
  - `package.json`: `test` → `npm run build && node tools/run-tests.mjs --dist`; `test:source` → `node tools/run-tests.mjs --source --concurrency=4 --watchdog`; a new `test:file` → `node tools/run-tests.mjs --source <files…>`.
  - In the WebClient's `AGENTS.md` one line of the rule: "tests go through `npm run test:file`; there is one full run and only the orchestrator does it".
- **Verified.** There is no watchdog in `tools/` (Grep for `watchdog|guard|WorkingSet` finds only unrelated files). The former "built-in 6 GB guard" from hand-off §6 was a one-off script. `npm test` now starts `node --test` with the default parallelism (≈19 on 20 threads).
- **A rule for the watchdog.** Poll processes with a light query, without enumerating the modules of other processes (a global rule of the machine). `Get-CimInstance Win32_Process -Filter "Name='node.exe'"` with `CommandLine` and `WorkingSetSize` is suitable; `Process.MainModule` is forbidden.
- **Tests.** `tests/run-tests-wrapper.test.mjs` (new): argument parsing, building the environment (NODE_OPTIONS is appended to, not overwritten), the watchdog filter — a Vite, gateway or TSWoW console process is not selected by its command line. Mutation: remove the filter `register-test-sources|--test` → the test fails.
- **Size and files.** S; `tools/run-tests.mjs` (new), `package.json`, `AGENTS.md`.

### 0.4 — The owner's decisions
- **Approach.** Write the answers right into this item (date, decision); the dependent items take them from here. For each decision below — what changes in the code.
  - **a) The stock HUD by default:** the default value of `originalFrameXml` in `ui/SettingsModel.ts:269`. The parity plan allows this once P0/P1 are green (milestone V-2). It affects 3.24 and the volume of stage 4.
  - **b) TSWoW addons by default:** the default value in `SettingsModel.ts:273` and the idle branch in `EnterWorld.ts:213-215`. The price: performance measurements with and without addons differ, so the stand needs an explicit flag.
  - **c) Admission limits:** `UNIT_BUDGET`, the limits of GOs, effects and doodad animations (`WorldRenderer3D.ts ~3006-3094`). The options are a distance instead of a number; transports outside the limit. Any option comes with a measurement of its price (7.05).
  - **d) AutoQuality by default:** `SettingsModel.ts:67`, the logic of `AutoQuality.ts` (12.15, NET-5).
  - **e) Default lighting and the control profile:** quality 1 or 2 for new players; calibration by `Config.wtf` (7.20).
  - **f) Public serving:** TLS or a reverse proxy, a limit on login attempts (10.01, 10.02). Do not open it to the outside before 1.03.
  - **g) Key layout:** the stock `Bindings.xml` or the current one (4.11).
  - **h) Native HUD:** a full alternative or a fallback (stage 4, 4.09).
  - **i) Decisions of the optimization catalog §5:** MEM-1, MEM-4, MEM-5, MEM-6, MEM-8, UI-22, ENV-6, ENV-16/ARC-6, RND-4b, RND-11, NET-5, NET-21, ARC-2.
- **Check.** Every decision is written down with a date; open decisions do not block items that have a safe default behavior (it is given in the item).

### 0.5 — Outside the WebClient: notes to the owner
- **Approach.** By the rule of 25.09 the WebClient does not do this; the item is a reminder with facts.
  - Patch publishing: `npm run patches:check` — 5 errors, 12 warnings (section 6 of the audit).
  - `minimap-hub`: build it through the TSWoW console (`build addon`).
  - Installing `bot_ai.cpp`.
  - Proof that `worldserver.exe` is built from the current sources.
- **Check.** `npm run patches:check` → 0 errors (after the owner publishes); `npm run patches:status` shows `minimap-hub` in the TOC.

### 0.6 — Coordination with the parallel session
- **Approach.**
  - Before every wave check who is editing the hot files: `ListAgents`, the time of the latest edits `find src -mmin -60`.
  - The ⚑ items start after that session commits its work or hands it over (by a message through SendMessage).
  - Its area now: `WmoOcclusion.ts`, `WmoModel.ts`, `UnitActionArbiter.ts`, `SpellVisuals.ts`, `SpellVisualLifecycle.ts`, `WorldRenderer3D.ts`, `CollisionSource.ts`, `VMapProtocol.ts`, `Gateway.ts`, plus `CMSG_RESET_INSTANCES` in `WorldClient.ts`.
- **Check.** The wave's journal records which files each line holds.
