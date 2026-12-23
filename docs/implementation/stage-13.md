# Stage 13. Documentation and the repository

> Part of the [implementation plan](https://github.com/MrGreenCheezz/tswow-web-client/blob/a6ea642fe3d524aa127bfb4d2795ab2ddad7a70f/docs/archive/IMPLEMENTATION_PLAN.ru.md). The items of the stage are in the [work plan](../WORK_PLAN.md).

Common to the stage.
- Document edits need no tests: the check is reading the text and the links.
- One check is set up for the links (13.02).
- The rule for the other stages: a slice that changes behavior described in a document edits the document in the same slice. Stage 13 is only a one-time cleanup of what has piled up.

### 13.01 — Outdated statements
**Approach:** in each place replace the statement with the current one, with a reference to the code or a measurement. The places:
- `CLIENT_PARITY_PLAN.md:25, 88` — the stock HUD is turned on by the setting `originalFrameXml` (`FrameXmlWorldPolicy.ts:7`), and `?framexml=` only overrides it;
- `parity-execution.ru.md:23-26, 35, 57` — the blocker `0xC0000022` was removed by the runs of 28.09; the optimizations went in steps 14–21;
- `parity-blockers.ru.md:5, 11-16, 15` — the 320/48 limit applies to outdoor WMOs, M2 is in the quota of 1024;
- `WOWEE_OPTIMIZATION_REVIEW.ru.md:51, 65, 76-79` — PoseEngine+SAB, the WVA worker, the EnvironmentTile worker, pose LOD;
- `native-tracking-analysis.ru.md:29` — the bindings exist (`FrameXmlWorldSeam.ts:2298-2308`, `LiveWorldSeam.ts:7648-7662`);
- `PERF_STATUS.md:117-133/173-181, 588-591, 1782-1805`;
- `TSWOW_ADDON_LOADING_FIXES.ru.md` — the store check.

**Files:** the documents listed. **Size:** S.

### 13.02 — Broken links and a link check
**Approach:** correct the 14 links `.runtime/...` in `PERFORMANCE_120FPS.ru.md`, `PERFORMANCE_ROOT_CAUSE.ru.md`, `WOWEE_OPTIMIZATION_REVIEW.ru.md` — the path `../.runtime/...` or the note "a local artifact, not in git". Correct the path `parity/parity-external-resources.json` in `parity-external-resources.md:4, 9` and `tools/parity-external-resources.mjs:5`. Replace the shifted line numbers in `DISTRIBUTION_PLAN.md` with function names.

The new `tools/check-doc-links.mjs` checks the relative links of `docs/**/*.md` and `README.md`: the file exists; `.runtime/` is marked as local.

**Test:** `tests/check-doc-links.test.mjs` — a fixture with a broken and a working link (mutation: consider all links working → the test fails). **Files:** `tools/check-doc-links.mjs`, the documents. **Size:** S.

### 13.03 — Deleted files
**Approach:** by decision 0.2 restore `NOTICE.md`, `tools/dbd/README.md` (the CC BY-SA attribution), `src/browser/glue/README.md`, `src/browser/framexml/README.md` from `HEAD`, or remove the links to them. If the formal console stays, return `FORMAL_BENCHMARK_GUIDE.ru.md` to `docs/`.

**Files:** see 0.2. **Size:** S.

### 13.04 — Duplicates in `research/`
**Approach:** in the outdated copies `research/parity-*.ru.md` put the first line "Outdated, the current one is: docs/parity/…", or delete them by the owner's decision. Deletion only with the owner's consent.

**Size:** S.

### 13.05 — Architectural ideas and one stand baseline
**Approach:** `docs/OPTIMIZATION_CATALOG.md` (§3.3) already has ARC-1…ARC-8. Add the revision threshold from the agent's memory ("if after ARC-x a live city frame is > 13.9 ms, return to the question of moving to a native client") to catalog §3.5. Leave one baseline in `bench/README.md` (`baseline-pcores.json` or `baseline.json`) and say how to update it.

**Size:** S.

### 13.06 — Outdated comments in the code
**Approach:** edit a comment in the same slice as the code next to it. The remaining places go in one slice at the end of milestone V-2:
- `ui/Windows.ts:189-191`, `input/Actions.ts:108-115`, `PerformanceCapture.ts:52`, `ui/ActionBar.ts:409-413`, `ui/Totems.ts:10`, `ui/ArenaWindow.ts:5-7`, `ui/GuildBank.ts:134`;
- `FrameXmlChatApi.ts:266-268`, `LiveWorldSeam.ts:6054, 7357`, `FrameXmlWorldSeam.ts:1023, 1042`, `FrameXmlCorpus.ts:416-421, 591-593, 614-616`, `FrameXmlNeutralApi.ts:655-657`, `FrameXmlWorldMount.ts:328`, `FrameXmlSettingsCVar.ts:60`;
- `SpellProtocol.ts:154-171`, `CustomPacket.ts:73`, `WorldState.ts:611-614`, `ItemEnchantments.ts`;
- `GlueApi.ts` (`GetRandomName`, `DeclineCharacter`), `README.md:84`.

**Check:** `tsc --noEmit` (comments do not break the build), reading. **Size:** S.

### 13.07 — Keeping the plan
**Approach:**
- A closed item gets `[x]`, a date, a test and a line in `docs/parity/parity-execution.ru.md`.
- A new finding gets a number in its stage and a spec in the same format.
- A spec that diverged from the code during implementation is corrected in the plan in the same slice.
- The audit of 28.09 does not change: it is a snapshot.

**Size:** ongoing.
