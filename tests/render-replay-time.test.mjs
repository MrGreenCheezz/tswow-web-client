import assert from "node:assert/strict";
import test from "node:test";
import { liveFrameElapsed } from "../dist/code/browser/render/LiveFrameElapsed.js";
import { assertOrder, blockAfter, callArguments, rendererMember } from "./source-pins.mjs";

import * as THREE from "three";
import {
  cloneRenderFrameTime,
  validateRenderFrameTime,
} from "../dist/code/browser/render/WorldRenderer3D.js";
import { WeatherEffect } from "../dist/code/browser/sky/WeatherEffect.js";

test("render frame time validation accepts only finite non-negative deterministic tickets", () => {
  const input = { nowMs: 1_500.25, elapsedSeconds: 1 / 60, frameIndex: 90 };
  assert.equal(validateRenderFrameTime(input), undefined);
  const cloned = cloneRenderFrameTime(input);
  assert.deepEqual(cloned, input);
  assert.notEqual(cloned, input);
  assert.equal(Object.isFrozen(cloned), true);
  assert.deepEqual(JSON.parse(JSON.stringify(cloned)), cloned);

  for (const malformed of [
    null,
    undefined,
    {},
    { ...input, nowMs: -1 },
    { ...input, nowMs: Number.NaN },
    { ...input, nowMs: Number.POSITIVE_INFINITY },
    { ...input, elapsedSeconds: -0.001 },
    { ...input, elapsedSeconds: Number.NaN },
    { ...input, elapsedSeconds: Number.POSITIVE_INFINITY },
    { ...input, frameIndex: -1 },
    { ...input, frameIndex: 1.5 },
    { ...input, frameIndex: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    assert.throws(() => validateRenderFrameTime(malformed), /RenderFrameTime|nowMs|elapsedSeconds|frameIndex/);
    assert.throws(() => cloneRenderFrameTime(malformed), /RenderFrameTime|nowMs|elapsedSeconds|frameIndex/);
  }
});

test("weather reset rewinds only its evolution clock", () => {
  const effect = new WeatherEffect(() => undefined);
  const camera = new THREE.Vector3(4, 5, 6);
  try {
    effect.update(camera, 0.375);
    const material = effect.object.material;
    const firstTime = material.uniforms.uTime.value;
    effect.update(camera, 0.375);
    assert.notEqual(material.uniforms.uTime.value, firstTime);

    effect.reset();
    effect.update(camera, 0.375);
    assert.equal(material.uniforms.uTime.value, firstTime);
    assert.deepEqual(effect.object.position.toArray(), camera.toArray());

    effect.reset(2.5);
    assert.equal(material.uniforms.uTime.value, 2.5);
    for (const seconds of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(() => effect.reset(seconds), /seconds/);
      assert.equal(material.uniforms.uTime.value, 2.5);
    }
  } finally {
    effect.dispose();
  }
});

test("draw routes supplied evolution time without replacing wall-clock telemetry", async () => {
  // 13.09 (09.12): the live step's clamp is behaviour (LiveFrameElapsed.ts); the rest by member, block, argument.
  assert.equal(liveFrameElapsed(1_016, 1_000), 0.016);
  assert.equal(liveFrameElapsed(10_000, 1_000), 0.1, "live elapsed keeps the existing clamp: a backgrounded tab does not jump");
  assert.equal(liveFrameElapsed(900, 1_000), 0, "a clock that went back steps by nothing");

  const entry = await rendererMember("draw");
  // 22.10 ARC-2 S2b: the game-object metadata revision is pushed (setRenderLookups); frameTime is the last argument.
  assert.equal(callArguments(entry, "draw").at(-1), "frameTime?: RenderFrameTime");
  assert.equal(callArguments(entry, "this.#drawFrame").at(-1), "frameTime");
  const draw = await rendererMember("#drawFrame");
  assert.match(draw, /frameTime === undefined\s*\? undefined\s*: cloneRenderFrameTime\(frameTime\)/);

  const liveBranch = blockAfter(draw, "if (evolutionTime === undefined) {");
  const suppliedBranch = blockAfter(draw, "else {", draw.indexOf(liveBranch) + liveBranch.length);
  assertOrder(liveBranch, ["now = performance.now()", "liveFrameElapsed(now, this.#lastFrame)", "this.#lastFrame = now"],
    "the live branch reads the clock once, steps by it and remembers it");
  assert.equal(liveBranch.split("performance.now()").length - 1, 1);
  assert.equal(suppliedBranch.replace(/\s+/g, " ").trim(),
    "now = evolutionTime.nowMs; elapsed = evolutionTime.elapsedSeconds;",
    "a supplied ticket is taken as given: no clock, no clamp, no last frame");

  for (const [callee, wanted] of [
    ["this.#updateEnvironment", ["elapsed"]],
    ["this.#updateGameObjects", ["now", "elapsed"]],
    ["this.#updateVisuals", ["now", "elapsed"]],
    ["this.#updateEffects", ["now", "elapsed"]],
    ["this.#updateBatchColours", ["now"]],
    ["this.#updateWeather", ["elapsed"]],
    ["updateLiquidMaterial", ["now / 1000"]],
    ["this.#updateUnits", ["now", "elapsed"]],
  ]) {
    const args = callArguments(draw, callee);
    for (const each of wanted) assert.ok(args.includes(each), `${callee} must consume the selected evolution time (${each})`);
  }

  // The wall-clock telemetry never reads the replay ticket.
  for (const name of ["beginRenderFrame", "endRenderFrame", "#closeRenderFrame", "observeFrame"]) {
    assert.equal((await rendererMember(name)).includes("frameTime"), false, `${name} keeps wall-clock time`);
  }
});
