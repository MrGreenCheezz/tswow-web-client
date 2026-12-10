import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";

import { webGlContextCanSubmit } from "../dist/code/browser/render/WorldRenderer3D.js";
import { submissionSerialExhausted } from "../dist/code/browser/render/SubmissionSerial.js";
import { TERRAIN_GRID_SIZE, terrainGridDependencyFootprint, terrainGridIndex } from "../dist/code/browser/terrain/Terrain.js";
import {
  assertOrder, assignedExpression, methodHarness, readSource, rendererMember, rendererSource, topLevelDeclarations,
  withInertFields,
} from "./source-pins.mjs";
import { streamingHarness } from "./terrain-streaming-harness.mjs";

test("context-loss submission guard is fail-closed", () => {
  assert.equal(webGlContextCanSubmit({ isContextLost: () => false }), true);
  assert.equal(webGlContextCanSubmit({ isContextLost: () => true }), false);
  assert.equal(webGlContextCanSubmit({ isContextLost: () => { throw new Error("lost"); } }), false);
  assert.equal(webGlContextCanSubmit(undefined), false);
});

test("world draw receipt is created only after both renderer submissions", async () => {
  // 13.09 (09.12): `draw` delegates its frame to `#drawFrame`; the order is pinned inside that member by call, not
  // by a slice up to the next member. The receipt's type and `draw`'s return type are the compiler's to check.
  const frame = await rendererMember("#drawFrame");
  const [, , , sky, world, overlay, compose, proof] = assertOrder(frame, [
    "if (!player?.position) {",
    "return undefined;", // missing player exits without a receipt
    // P4. `#beginFullscreenGlow` binds the offscreen buffer *before* the sky pass, or the sky would land on the
    // canvas and the world beside it.
    "const glow = this.#beginFullscreenGlow();",
    "this.#renderer.render(this.#skyScene, this.#camera)",
    "this.#renderer.render(this.#scene, this.#camera)",
    // P3. The underwater overlay is the one pass allowed between the world render and the context proof: after
    // the world so it tints a finished frame, inside the same try so it inherits `autoClear = false`, and before
    // the proof so a context lost while it draws still cannot produce a receipt.
    "this.#drawUnderwaterOverlay(now)",
    // The composite runs after the overlay, so the tint is part of the frame that blooms.
    "this.#composeFullscreenGlow(glow)",
    "if (!webGlContextCanSubmit(submissionContext)) return undefined;",
    // The release sits in `finally`, because a throw between them would otherwise leave the renderer pointed at a
    // render target and the next portrait would be drawn inside it.
    "} finally {",
    "this.#endFullscreenGlow(glow)",
    "Number.isSafeInteger(submissionSerial)",
    "this.#submissionSerial = submissionSerial;",
    "return Object.freeze({ submitted: true as const, submissionSerial })",
  ], "receipt must follow sky, world, post-render context proof, and renderer cleanup");
  assert.ok(sky < world && world < overlay && overlay < compose && compose < proof);
  assert.equal(frame.indexOf("this.#renderer.render(", overlay), -1, "no further renderer submission may follow the overlay");

  // The serial is checked before anything is submitted (the rule: SubmissionSerial.ts).
  assertOrder(frame, ["submissionSerialExhausted(this.#submissionSerial)", "const glow = this.#beginFullscreenGlow();"],
    "an exhausted serial throws before the frame is submitted");
  assert.equal(submissionSerialExhausted(0), false);
  assert.equal(submissionSerialExhausted(41), false);
  assert.equal(submissionSerialExhausted(Number.MAX_SAFE_INTEGER - 1), false, "the last serial that can still be advanced");
  assert.equal(submissionSerialExhausted(Number.MAX_SAFE_INTEGER), true, "the next would not be safe");
  assert.equal(submissionSerialExhausted(1.5), true);
  assert.equal(submissionSerialExhausted(Number.NaN), true);
  assert.equal(submissionSerialExhausted(Infinity), true);

  // Replay reset must not rewind the lifetime submission serial (was: its text must not name the field).
  const Reset = await methodHarness(await rendererSource(), "WorldRenderer3D", ["resetReplayEpoch", "#resetFrameCounters"]);
  const reset = withInertFields(new Reset());
  Object.assign(reset, { submissionSerial: 42, renderFrameDepth: 0, visuals: [], pendingVisualAnimations: [], actions: new Map(),
    gameObjectAnimations: new Map(), mountSpecials: new Map(), environment: new Map(), gameObjects: new Map(), units: new Map(),
    effects: new Map(), skyboxSkinned: undefined, drawPhaseMs: {} });
  reset.resetReplayEpoch(7);
  assert.equal(reset.submissionSerial, 42, "replay reset must not rewind the lifetime submission serial");
});

function cpuClient() {
  const calls = [];
  return {
    calls, pins: [], version: 1,
    setActiveTiles(map, grids) { calls.push(["cpu", map, grids.length]); this.pins = [...grids]; },
    tileRevision() { return this.version * 9; }, ownRevision() { return this.version; },
    heightAt() { return 1; }, isHole() { return false; }, isReady() { return true; },
  };
}
const position = (gx, fraction = 0.5) => ({ x: (32 - gx - fraction) * TERRAIN_GRID_SIZE, y: -0.5 * TERRAIN_GRID_SIZE, z: 0, orientation: 0 });

test("world terrain update pins its complete CPU dependency ring and clears invalid centres", async () => {
  // 13.09 (09.12): `#updateTerrain` run as it is (terrain-streaming-harness), not its text.
  const renderer = streamingHarness(await rendererSource());
  const cpu = cpuClient();
  const splatCalls = [];
  const splat = { stats: { active: 0 }, get() {},
    setActiveTiles: (map, tiles) => splatCalls.push({ map, tiles: tiles.length, terrains: [...renderer.terrains.keys()] }) };
  renderer.updateTerrain(position(32), 0, () => 1, cpu, splat);
  const plan = renderer.terrainPlan;
  assert.deepEqual(cpu.pins, [...plan.dependencies], "the renderer pins every dependency selected by the bounded streaming plan");
  assert.ok(plan.dependencies.length > plan.visible.length);
  for (const key of renderer.terrains.keys()) assert.ok(plan.visibleKeys.has(key), `only the plan's visible 3x3 enters foreground builds (${key})`);
  assert.equal(splatCalls.at(-1).map, 0);
  for (const key of splatCalls.at(-1).terrains) assert.ok(plan.retainedKeys.has(key),
    "old materials are detached before retained splat eviction and new tile lookup");

  // An invalid map or centre clears stale pins, materials first.
  cpu.calls.length = 0;
  splatCalls.length = 0;
  renderer.updateTerrain(position(32), undefined, () => 1, cpu, splat);
  assert.equal(renderer.terrains.size, 0, "invalid terrain detaches renderer materials");
  assert.deepEqual(splatCalls, [{ map: undefined, tiles: 0, terrains: [] }], "before splat eviction");
  assert.deepEqual(cpu.calls, [["cpu", undefined, 0]], "and CPU pin clearing");
  renderer.updateTerrain(position(32), 0, () => 1, cpu, splat);
  renderer.updateTerrain({ x: 1e9, y: 1e9, z: 0, orientation: 0 }, 0, () => 1, cpu, splat);
  assert.equal(renderer.terrains.size, 0, "a centre off the map clears too");
  assert.deepEqual(cpu.pins, []);

  // Public terrain cleanup reuses the normal removal path.
  renderer.updateTerrain(position(32), 0, () => 1, cpu, splat);
  assert.ok(renderer.terrains.size > 0);
  renderer.clearTerrain();
  assert.equal(renderer.terrains.size, 0);
  assert.equal(renderer.scene.children.length, 0, "every removed tile leaves the scene");
});

test("terrain tile builds are staggered so a tile crossing cannot hitch one frame", async () => {
  // The harness compiles the members with the renderer's budgets; these two say they are the product's.
  const source = await rendererSource();
  assert.equal(assignedExpression(source, "const TERRAIN_BUILD_BUDGET"), "1", "one tile build per frame beside the centre");
  const repairSteps = Number(assignedExpression(source, "const TERRAIN_REPAIR_STEPS"));
  assert.ok(Number.isInteger(repairSteps) && repairSteps > 0);

  const renderer = streamingHarness(source);
  const cpu = cpuClient();
  renderer.updateTerrain(position(32), 0, () => 1, cpu, undefined);
  const first = renderer.builds;
  assert.ok(first >= 1 && first <= 2, "the centre tile is exempt; one more tile at most spends the frame's budget");
  assert.ok(renderer.terrains.has(renderer.terrainPlan.visibleTileKeys[renderer.terrainPlan.visible.findIndex((grid) =>
    terrainGridIndex(position(32).x, position(32).y) === terrainGridIndex((31.5 - grid.x) * TERRAIN_GRID_SIZE, (31.5 - grid.y) * TERRAIN_GRID_SIZE))]),
  "the tile under the player is built on the first frame");
  assert.equal(renderer.terrains.size, first, "a budgeted-out tile has no entry until its build runs");
  renderer.updateTerrain(position(32), 0, () => 1, cpu, undefined);
  assert.equal(renderer.builds, first + 1, "the build count resets every frame; a skipped tile is built on a later frame");
  for (let frame = 0; frame < 10; frame++) renderer.updateTerrain(position(32), 0, () => 1, cpu, undefined);
  assert.equal(renderer.terrains.size, 9, "rather than dropped");

  // Visible repair demand resets every frame: a frame with nothing due reports none.
  cpu.version++;
  renderer.updateTerrain(position(32), 0, () => 1, cpu, undefined);
  assert.ok(renderer.terrainRepairsPending > 0);
  cpu.version--;
  for (let frame = 0; frame < 40; frame++) renderer.updateTerrain(position(32), 0, () => 1, cpu, undefined);
  assert.equal(renderer.terrainRepairsPending, 0);

  // Repair work is bounded by both the time allowance and the step cap.
  const advanced = async (clock) => {
    const Repair = await methodHarness(source, "WorldRenderer3D", ["#advanceTerrainRepair"],
      { performance: clock, TERRAIN_PREPARE_MS: 1.5, TERRAIN_REPAIR_STEPS: repairSteps });
    const repair = withInertFields(new Repair());
    let steps = 0;
    repair.terrainRepair = { steps: { next() { steps++; return { done: false }; } } };
    repair.advanceTerrainRepair();
    return steps;
  };
  assert.equal(await advanced({ now: () => 0 }), repairSteps, "a frozen clock stops at the step cap");
  let time = 0;
  assert.equal(await advanced({ now: () => (time += 1) }), 1, "a slow step stops at the time allowance");
});

test("terrain pins reuse a stable streaming plan between centre and approach changes", async () => {
  const renderer = streamingHarness(await rendererSource());
  const cpu = cpuClient();
  renderer.updateTerrain(position(32), 0, () => 1, cpu, undefined);
  const plan = renderer.terrainPlan;
  renderer.updateTerrain(position(32, 0.4), 0, () => 1, cpu, undefined);
  assert.equal(renderer.terrainPlan, plan, "the same centre keeps its plan");
  assert.equal(cpu.calls.length, 1, "pin ring and removals are skipped while the streaming plan is unchanged");
  renderer.updateTerrain(position(31), 0, () => 1, cpu, undefined);
  assert.notEqual(renderer.terrainPlan, plan);
  assert.equal(cpu.calls.length, 2, "a new centre re-pins");
});

test("missing-player draw and world teardown release renderer users before splat ownership", async () => {
  assertOrder(await rendererMember("#drawFrame"), ["if (!player?.position) {", "this.clearTerrain()",
    "splatClient?.setActiveTiles(undefined, [])", "terrainClient?.setActiveTiles(undefined, [])", "return undefined"],
  "draw without a player detaches materials before splat eviction");

  const cleanup = topLevelDeclarations(ts, await readSource("browser/game/Context.ts"), ["clearWorldContext"]).clearWorldContext.toString();
  assertOrder(cleanup, ["game.renderer?.clearTerrain()", "game.terrainSplat?.dispose()", "game.terrainSplat = undefined"],
    "world teardown drops material users, disposes splats, then drops references");

  const frame = topLevelDeclarations(ts, await readSource("browser/game/Loop.ts"), ["frame"]).frame.toString();
  assertOrder(frame, ["const player = world?.state.selfGuid", "game.renderer?.clearTerrain()",
    "game.terrainSplat?.setActiveTiles(undefined, [])", "if (world && player?.position && !worldPanel.hidden)"],
  "the live no-player path releases renderer users before emptying the splat active set");
});

test("the production loop updates terrain pins after state drain and before loading", async () => {
  const loop = await readSource("browser/game/Loop.ts");
  const frame = topLevelDeclarations(ts, loop, ["frame"]).frame.toString();
  assertOrder(frame, ["drainWorldState()", "updateTerrainActiveTiles(", "updateLoadingScreen(now)"],
    "active terrain pins must be refreshed after state drain and before loading readiness");
  assertOrder(frame, ["updateTerrainActiveTiles(", "if (renderer) {"],
    "the live terrain pin caller must be outside the renderer/WebGL branch");

  // The helper run as it is, over a recorded terrain client.
  const calls = [];
  const game = { terrain: { setActiveTiles: (map, grids) => calls.push([map, grids.length]) } };
  let subject;
  const { updateTerrainActiveTiles: update } = topLevelDeclarations(ts, loop, ["updateTerrainActiveTiles"], {
    game, viewSubject: () => subject, terrainGridIndex, terrainGridDependencyFootprint,
    lastTerrainFootprintKey: Number.NaN, NO_TERRAIN_FOOTPRINT: -1,
  });
  update(undefined);
  assert.deepEqual(calls, [[undefined, 0]], "no world, map, or player clears stale active pins");
  subject = { position: { x: position(32).x, y: position(32).y } };
  update({ mapId: 0 });
  assert.deepEqual(calls[1], [0, terrainGridDependencyFootprint(subject.position.x, subject.position.y).length],
    "valid player positions use the clipped dependency footprint");
  update({ mapId: 0 });
  assert.equal(calls.length, 2, "standing still re-pins nothing");
  subject = { position: { x: 1e9, y: 1e9 } };
  update({ mapId: 0 });
  assert.deepEqual(calls[2], [undefined, 0], "an out-of-map player centre also clears stale active pins");
});
