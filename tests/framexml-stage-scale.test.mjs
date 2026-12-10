import assert from "node:assert/strict";
import test from "node:test";
import { familyFunction, familySource, initializerOf, squeezed } from "./source-pins.mjs";
import { scaleFrameXmlStage } from "../dist/code/browser/framexml/runtime/FrameXmlStageScale.js";

// 3.52: the in-world interface's stage is scaled by `zoom`, not by a `scale()` transform. Measured in
// headless Chrome (two 128-grey pictures on black, joined where the quest window's parchment joins):
// with the transform the join pixels came out 96–114 at stage scales 1.40625, 1.265625, 1.171875 and
// 0.9375; with zoom 128 at all four. The world map's tiles inside the scaled WorldMapDetailFrame:
// 12 of 18 stage/SetScale combinations seamed with a transform inside a zoomed stage, 0 of 18 with
// zoom at both levels (see framexml-dom-scale.test.mjs for the frame level).

function stubStage() {
  return { style: { transform: "scale(1.5)", zoom: "", isolation: "" } };
}

test("the stage is zoomed to the window, with no scale transform left on it", () => {
  const stage = stubStage();
  scaleFrameXmlStage(stage, 1.40625);
  assert.equal(stage.style.zoom, "1.40625");
  assert.equal(stage.style.transform, "", "a scale transform would put every join between device pixels");
  assert.equal(stage.style.isolation, "isolate", "the stacking context the transform made is kept");
});

test("both stages that host the stock interface are scaled through it", async () => {
  // 13.09 (w2-mount): each stage's `fit` by name (the world mount; the canned page `framexml/main.ts`, part `framexmlPage`).
  for (const [part, name, family] of [["worldMount", "mountFrameXmlVertical", "worldMount"], ["framexmlPage", "main", ["browser/framexml/main.ts"]]]) {
    const fit = initializerOf(await familyFunction(family, name), "fit");
    assert.ok(squeezed(fit).includes("scaleFrameXmlStage(stage,"), `${part} scales its stage through the zoom`);
    assert.doesNotMatch(await familySource(family), /stage\.style\.transform = `scale\(/, `${part} writes no scale transform`);
  }
});
