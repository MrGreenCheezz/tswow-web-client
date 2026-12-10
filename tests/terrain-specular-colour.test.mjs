// 13.10 (7.16): the terrain glint's colour c[27].rgb is the world light's specular, which Wow.exe sets
// every frame (0x007816F0) from the sampled light block's band 9 (0x00D38B00 + 0xF8) — `TerrainSplat.ts`
// `setTerrainSpecularColour` — and the renderer feeds it from the light sample.
// What this does NOT prove: the glint's strength against the original's wet stone (14.25).

import assert from "node:assert/strict";
import test from "node:test";
import { assertOrder, callArguments, rendererMember } from "./source-pins.mjs";

import { setTerrainSpecularColour, terrainSpecularColourValue } from "../dist/code/browser/terrain/TerrainSplat.js";
import { renderSwitches } from "../dist/code/browser/render/RenderSwitches.js";

test("c[27].rgb: band 9's bytes over 255, the diffuse band without the v5 channels", () => {
  setTerrainSpecularColour(0xff8040, { r: 0.1, g: 0.2, b: 0.3 });
  assert.deepEqual(terrainSpecularColourValue(), [1, 0x80 / 255, 0x40 / 255]);
  setTerrainSpecularColour(0x1ff8040, { r: 0.1, g: 0.2, b: 0.3 });
  assert.deepEqual(terrainSpecularColourValue(), [1, 0x80 / 255, 0x40 / 255], "only the colour bytes");
  setTerrainSpecularColour(undefined, { r: 0.1, g: 0.2, b: 0.3 });
  assert.deepEqual(terrainSpecularColourValue(), [0.1, 0.2, 0.3]);
  setTerrainSpecularColour(Number.NaN, { r: Number.NaN, g: 0.2, b: 0.3 });
  assert.deepEqual(terrainSpecularColourValue(), [0, 0.2, 0.3], "nothing broken reaches the uniform");
});

test("the renderer feeds band 9 with the world light, and the glint is on by default", async () => {
  // 13.09 (09.12): the call's arguments inside `updateLighting`, after the world light's own uniforms.
  const lighting = await rendererMember("updateLighting");
  assert.deepEqual(callArguments(lighting, "setTerrainSpecularColour"),
    ["sample.skyChannels ? sample.sunColour : undefined", "colours.diffuse"]);
  assertOrder(lighting, ["setWorldLightUniforms(this.#worldLight, colours.ambient, colours.diffuse)", "setTerrainSpecularColour("]);
  assert.equal(renderSwitches.terrainSpecular, true);
});
