import assert from "node:assert/strict";
import test from "node:test";
import {
  assertGuard, assertOrder, callArguments, callArgumentsAt, functionSource, initializerOf, readSource, rendererMember,
} from "./source-pins.mjs";
import { game } from "../dist/code/browser/game/Context.js";
import {
  cancelGroundTarget,
  pendingGroundTarget,
  spellEffectRadius,
} from "../dist/code/browser/game/GroundTarget.js";

// G10: the reticle must never trap the player — Esc and right-click cancel it, and the
// SpellRadius ring (red when out of range) shows what the click would do.

test("cancelGroundTarget drops the arming and both visual pushes at once", () => {
  const cleared = [];
  const renderer = {
    setGroundTargetPreview: (preview) => cleared.push(["ground", preview]),
    setGameObjectPreview: (preview) => cleared.push(["object", preview]),
  };
  const previousRenderer = game.renderer;
  game.groundTarget = 133;
  game.groundTargetItem = { bag: 0, slot: 1, guid: 7n };
  game.renderer = renderer;
  try {
    cancelGroundTarget();
    assert.equal(pendingGroundTarget(), undefined, "no pending spell survives a cancel");
    assert.equal(game.groundTargetItem, undefined, "nor does its item");
    assert.deepEqual(cleared, [["ground", undefined], ["object", undefined]],
      "rings and ghost vanish with the arming, not on the next frame");
  } finally {
    game.renderer = previousRenderer;
    game.groundTarget = undefined;
    game.groundTargetItem = undefined;
  }
});

test("Escape backs out of the reticle before windows, target or menu", async () => {
  // 13.09 (09.12, lane units): the order of the back-out steps inside `NATIVE_BACK_OUT`, not their lines.
  const source = await readSource("browser/input/Controls.ts");
  const backOut = source.slice(source.indexOf("const NATIVE_BACK_OUT"), source.indexOf("\n];\n", source.indexOf("const NATIVE_BACK_OUT")));
  // 4.04: stock ToggleGameMenu's order — SpellStopTargeting comes before CloseAllWindows and ClearTarget.
  assertOrder(backOut, ["NATIVE_ESCAPE.stopTargeting()", "NATIVE_ESCAPE.windows()", "NATIVE_ESCAPE.clearTarget()"],
    "backOut() cancels the reticle before windows, target or menu");
});

test("right-click cancels an armed reticle instead of interacting", async () => {
  // 13.09 (09.12, lane units): by function, call arguments and guard.
  const source = await readSource("browser/input/Controls.ts");
  // 5.09: the click is worldClick(point, left, right) (was `releasedRight && clicked(2)) {` inline in releaseButtons).
  // 13.10: by the commands' click, Wow.exe 0x005f9600 (was `releasedLeft && clicked(1), releasedRight && clicked(2)`).
  assert.deepEqual(callArguments(functionSource(source, "releaseButtons"), "worldClick"),
    ["event", "click === MOUSE_CLICK_SELECT", "click === MOUSE_CLICK_INTERACT"]);
  assertGuard(functionSource(source, "worldClick"), "cancelGroundTarget();", ["right"], "an unmoved right press while armed cancels");
});

test("the live reticle draws the SpellRadius ring and reddens it out of range", async () => {
  assert.equal(spellEffectRadius({ effectRadius: [0, 10, 6] }), 10, "the widest effect wins");
  assert.equal(spellEffectRadius(undefined), 0, "no row means a point marker, not a fabricated ring");
  // 13.09 (09.12, lane units): by function, local initializer and call arguments.
  const preview = functionSource(await readSource("browser/game/GroundTargetPreview.ts"), "updateGroundTargetPreview");
  // 22.10 ARC-2 S2b: read once, for the pushed radius and the rings' sampled heights alike.
  assert.equal(initializerOf(preview, "radius"), "spellEffectRadius(metadata)", "the ring is the DBC radius");
  const pushed = callArgumentsAt(preview, "renderer.setGroundTargetPreview(point ?", "renderer.setGroundTargetPreview")[0];
  assert.match(pushed, /[{,] radius,/, "the ring is the DBC radius");
  assert.match(pushed, /groundRingHeights\(position, point, radius, sampler\)/);
  assert.match(await rendererMember("#updateGroundTargetRings"), /preview\.inRange \? 0x63d6a0 : 0xff5f4a/, "out of range is red");
});
