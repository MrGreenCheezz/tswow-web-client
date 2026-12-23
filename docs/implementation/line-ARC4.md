# Line ARC-4: the interface on PUC Lua 5.1.5 in WASM instead of fengari

**Owner's decision (09.10):** adopt ARC-4 despite the memory threshold (A) of prototype P2-12, and rewrite the interface VM.
**Base:** the prototype `.runtime/perf-step23/arc4/` (its README is the full analysis) and the verdict in `PERF_STATUS.md` ("Step 23 — P2-12"):
the FrameXML bridge (OnUpdate + 20 events) 9.4–9.7 → 1.7–1.8 ms a frame (5.5×), OnUpdate alone 4.9×, loading the stock
interface 1.85×, JS heap 300 → 164 MB (−136 MB), Lua objects in the JS heap ≈ 576 thousand → 0. The corpus on both VMs is
25,046 widgets, 0 Lua and XML errors. The prototype passed 13 of 14 mandatory tests on wasm (`glue-lua` 9/10 — the silent
escapes of 5.1).

## Goal and readiness

The interface (the glue screens and the stock FrameXML with module addons) runs on PUC Lua 5.1.5 in WASM; fengari is removed.
It is ready when: (1) the whole test suite passes on wasm; (2) the corpus and the HUD give the same census as today; (3) the
`framexml-lua-bench` stand and a live recording show the bridge's gain; (4) the owner has gone through the live checklist
(login, character selection, HUD, spellbook, chat, combat log, module addons, saved variables); (5) fengari is removed from
the dependencies.

## Architecture

- `third_party/lua-5.1.5/` — a copy of the Lua 5.1.5 sources (MIT, with `COPYRIGHT`) from
  `CPPClientExample/wowee/extern/lua-5.1.5/src`, so that the build does not depend on `CPPClientExample`. The Wow.exe
  changes (number → string `%.14g` MSVC, `fistp`, the host's time zone) are applied by the build, not by editing the copy.
- `tools/lua-wasm/` — `wow_lua.c` (exports of the 5.1 API, wrappers of 5.3 calls, a trampoline for JS functions, errors
  without throwing JS through wasm frames), `wowbit.c` (`bit`), `build.mjs` (wasi-sdk 34.0 from `.runtime/tools`, the
  prototype's flags, `BUILD.json` with the SHA-256 of the sources and the result and lists of imports and exports). The
  toolchain is not part of the repository.
- `src/browser/lua/lua51.wasm` — the built artifact in git (≈ 620 KB, legacy exceptions: Node 22, Chromium ≥ 95, Electron).
- `src/browser/lua/LuaWasm.ts` — one module instance per process: in the browser `fetch(new URL("./lua51.wasm",
  import.meta.url))`, in Node a file read; WASI stubs without `node:wasi`; `heap()` with a reopening after `memory.grow`.
  Initialization is a top-level `await` (the es2022 build target allows it), so the API stays synchronous for callers.
- `src/browser/lua/LuaApi.ts` — a facade with fengari's names and signatures (`lua`, `lauxlib`, `lualib`, `to_luastring`,
  `to_jsstring`, `push`/`tojs`), a port of `fengari-facade.mjs` to TS with strict types after `src/types/fengari*.d.ts`.
  `lua_topointer` is `Map<address, token>` with an explicit release in `releaseFrame` (the prototype did not release tokens).
- `src/browser/lua/LuaVm.ts` — the point from which the glue and FrameXML modules take the Lua API. Before A6 the VM was
  chosen here (`?luavm=fengari`, `WEBCLIENT_LUA_VM`); since 12.10 there is only wasm. The API types are in
  `src/browser/lua/LuaShapes.ts` (formerly `src/types/fengari*.d.ts`).

## Stages

| Stage | What | Check | Owner needed |
| --- | --- | --- | --- |
| A1 | The artifact: `third_party/`, `tools/lua-wasm/`, `lua51.wasm`, `BUILD.json` | `tests/lua-wasm-artifact.test.mjs`: SHA-256 of the artifact and the sources, imports/exports, build determinism (two builds — one hash) | no |
| A2 | `LuaWasm.ts`, `LuaApi.ts`: porting the facade to TS | the prototype's self-checks as tests (`pcall/error`, coroutines, trampolines without table growth, `bit` against LuaBitOp, number → string against `lua51NumberText` on 10^5 cases, token release) | no |
| A3 | `LuaVm.ts`, switching nine files; fengari stays as the fallback | the whole test suite on fengari without changes; the mandatory 14 files on wasm | no |
| A4 | The 5.1 Lua texts: `LUA51_SHIMS`, `FRAMEXML_LUA51_SHIMS`, native `next/pairs/tostring/fmod`, `setfenv/getfenv/newproxy`, protected wrappers — chosen by VM; portable fixes (`coroutine.running() or "main"`, `xpcall` with arguments through a closure) — for both VMs | the whole test suite on wasm; tests of the JS emulations of 5.1 only for the fengari path; a differential run of all ≈ 116 corpus files | no |
| A5 | Browser, Electron, stand: the Vite asset, the stand's route for `.wasm`, the Electron and player app builds; measurement of `framexml-lua-bench` and of the heap in the browser | loading glue and HUD in the browser and Electron without errors; the bridge stand; glue/HUD screenshots before and after | no |
| A6 | Live check → removal of fengari (`package.json`, `BROWSER_OPTIMIZED_DEPENDENCIES`, types, the fallback path, emulation tests) | the owner's live checklist; the full suite after the removal | **done 12.10** (the owner's check 11.10, permission 12.10) |

## Risks and how to catch them

- **Differences between 5.1 and 5.3** (the prototype's list: `coroutine.running`, the arguments of `xpcall`, a yield across
  `pcall`, error texts, the order of `pairs`, `'?'` in "bad argument", `math.fmod(-2^31,-1)`): each is a test on both VMs;
  the behavior of 5.1 is closer to Wow.exe, so our code is corrected, not the VM. TSWoW modules that worked in Wow.exe must
  work here too (the rule of full module compatibility).
- **Leaks and reuse of addresses** (`lua_topointer`, the registry of JS functions): tests of the release; counters in telemetry.
- **Linear memory does not shrink** (growth up to 31 MB over 1,200 frames): `lua_gc(LUA_GCSTEP)` in the frame's slack; a measurement after an hour of play.
- **The p99 tail of the bridge** (5–7 ms in the prototype): a profile in the browser at stage A5.
- **VM poisoning** on a stack overflow (`RangeError`): a test and a clear error instead of a hang.

## Progress

- **09.10 — A1–A5 are done, the default VM is wasm.**
  - A1: `third_party/lua-5.1.5/` (MIT), `tools/lua-wasm/{build.mjs,wow_lua.c,wowbit.c,BUILD.json}`,
    `src/browser/lua/lua51.wasm` (619,426 bytes, the build is reproducible: `build.mjs --check`); the test `lua-wasm-artifact` 4/4.
    `wowbit.c` is brought in line with the corrected Lua version of `bit` (the remainder modulo 2^32 for any finite number).
  - A2: `LuaWasm.ts` (top-level `await`, Node — `process.getBuiltinModule`, from `dist/code` a fallback to `src`), `LuaApi.ts`
    (a facade with strict types; the `lua_topointer` tokens are released; fengari's decoder for broken UTF-8, so that strings
    match on both VMs; `push`/`tojs` past the `lua` object, as in fengari-interop); the test `lua-wasm-api` 8/8, mutations caught.
  - A3: `LuaVm.ts`; ten runtime modules and nine tests import Lua from here.
  - A4: the 5.1 texts (`GlueLua51NativeShims.ts`, `FrameXmlLua51NativeShims.ts`), native `next/pairs/tostring/fmod` and
    `setfenv/getfenv/newproxy` on wasm; portable fixes of the protected wrappers (`coroutine.running() or "main"`,
    `xpcall` through a closure) for both VMs; on wasm numbers from JS are pushed as double (`-0` stays `-0`, as in Wow.exe);
    the table token is released in `releaseFrame`. The tests that compared the behavior of the emulations now check 5.1 on
    wasm (the name `'?'` in "bad argument" through `pcall`, `pairs` having its own `next`, `-0` from C's `fmod`, the order of
    PUC's hash part); the tests of the emulations themselves and of their cost (`lua_sethook`) are skipped on wasm with a
    reason. The full suite on wasm has no failures except two tests with time thresholds, which pass separately.
  - A5: in the browser (Vite, `framexml.html`) wasm and fengari give one census — 25,156 widgets, 138 Lua files without
    errors, 294 handlers, 9,622 answers of the neutral API; the interface loads in **1.8 s against 11.2 s**. The Vite build
    puts `lua51-*.wasm` into `dist/web/assets`. The bridge (`bench/framexml-lua-bench.mjs`, Node, medians, ms per tick):
    `stock` 1.50 → 0.23 (6.6×, 3 pairs), `decode` 2.06 → 0.23, `api` 6.42 → 0.62, `iter` 18.8 → 0.86, `format`
    2.39 → 0.85, `tooltip` 18.1 → 7.1; the raw data is `.runtime/perf-step23/arc4-src/bridge-bench.jsonl`.
- **Left:** A6 — the owner's live check (Electron and the browser with the real world; the fallback path is `?luavm=fengari`),
  then the removal of fengari. Not checked: Electron and the player app live, a live game.
- **11.10:** the owner went through the live check in the browser (the 08.10 checklist, item ARC-4 — "+"; no Lua errors, `bit`
  and saving the key bindings — "+"). Removing the fengari fallback path waits for the owner's separate permission; Electron
  and the player app are still not checked live.
- **12.10, A6:** with the owner's permission fengari is removed. `LuaVm.ts` is wasm only (`LUA51_NATIVE`, `LUA_VM`, the switch
  and the fengari imports are gone); the types moved to `LuaShapes.ts`; from `GlueLua.ts` went the 5.3 preamble `LUA51_SHIMS`,
  the integer branch of `pushValue` and the repeated lexing with the 5.1 escape rule (`relaxLua51Escapes`, `relaxedChunks` —
  the 5.1 lexer accepts an unknown escape anyway); from `FrameXmlBoot.ts` — `FRAMEXML_LUA51_SHIMS`; from
  `GlueLuaNatives.ts`, `GlueLuaBase51.ts`, `FrameXmlLuaEnvironment.ts` — the JS emulations of `next`, `tostring`, `ipairs`, `fmod`,
  `setfenv`/`getfenv`/`newproxy`. What the wasm path uses is kept: `lua51NumberText`, `strsplit`, the native
  `string.format`. `package.json`/`package-lock.json` are without `fengari`, `fengari-interop` and their dependencies
  (`readline-sync`, `sprintf-js`, `tmp`); `BROWSER_OPTIMIZED_DEPENDENCIES` = `["three"]`, without `FENGARICONF`. The tests that
  checked only the fengari path (comparing `bit` with fengari, the instruction budget and the `format` oracle in
  `lua-shim-cost`, the `relaxLua51Escapes` tests) are deleted; the `LUA51_NATIVE` forks in the tests are replaced by the wasm
  answer. The production Vite build has no fengari code; `framexml.html` — 138 Lua files without errors. A leftover: the
  comment `tools/lua-wasm/wowbit.c:4` refers to the removed `FRAMEXML_LUA51_SHIMS` — correct it at the next rebuild of the
  artifact (editing the source changes the hash in `BUILD.json`).

## Order of work

The stages go one at a time, each with tests, mutations and a review; changes outside `src/browser/lua/` and the nine files only in A4 and A5.
The full test suite runs after A3, A4 and A6, one run at a time.
