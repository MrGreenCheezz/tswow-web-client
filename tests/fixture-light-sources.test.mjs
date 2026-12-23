// 06.10-render-fix — owner, 06.10, building furniture: "the furniture likes to change color".
//
// Since the visual-tile-v5 generation (05.10-A7b-1, 7.03 slice 1) a WMO doodad that only outdoor
// groups own is `interior: false`. The renderer's fixture-light pass used `interior` as its "not a
// building's doodad" test, so every façade lamp became one of the four (enhanced) or eight
// (cinematic) nearest-to-camera point lights: Stormwind tiles carry 57–94 such lamps each
// (STORMWINDSTREETLAMP01, GENERALLANTERN01, …), and as the camera moves the nearest-N set reshuffles
// and the pools on the furniture, crates and benches around them switch on and off. Before 05.10 a
// building's doodads never lit anything (their room light is baked); this file pins that again.
import assert from "node:assert/strict";
import test from "node:test";

import { fixtureLightSource } from "../dist/code/browser/lighting/FixtureLightSources.js";

/** A WMO doodad as `generate-visual-tile.mjs` ids it: -(placement * 1e6 + ordinal + 1). */
const doodadId = (placement, ordinal) => -(placement * 1_000_000 + ordinal + 1);

test("a building's doodad never lights, indoor or outdoor", () => {
  const lamp = "WORLD\\GENERIC\\HUMAN\\PASSIVE DOODADS\\STREETLAMPS\\STORMWINDSTREETLAMP01.M2";
  // An outdoor-only façade lamp of the v5 tile (interior: false, no MODD light).
  assert.equal(fixtureLightSource({ id: doodadId(10047, 12), interior: false, name: lamp }), false);
  // The old v4 form and an indoor lamp keep being excluded.
  assert.equal(fixtureLightSource({ id: doodadId(10047, 12), interior: true, name: lamp }), false);
  assert.equal(fixtureLightSource({ id: doodadId(71414, 0), interior: true, localLight: [90, 60, 40, 255], name: lamp }), false);
});

test("a terrain lamp (ADT placement) still lights, unless it is indoors or room-lit", () => {
  assert.equal(fixtureLightSource({ id: 136661, name: "ELWYNNLAMPPOST01.M2" }), true);
  assert.equal(fixtureLightSource({ id: 136661, interior: false, name: "ELWYNNLAMPPOST01.M2" }), true);
  assert.equal(fixtureLightSource({ id: 136661, interior: true, name: "ELWYNNLAMPPOST01.M2" }), false);
  assert.equal(fixtureLightSource({ id: 136661, localLight: [1, 2, 3, 255], name: "X.M2" }), false);
});

test("the renderer's fixture-light pass asks this predicate for environment placements", async () => {
  // 13.09 (09.12, lane look): by member and argument.
  const { callArguments, rendererMember } = await import("./source-pins.mjs");
  const pass = await rendererMember("#updateFixtureLights");
  // 22.10 (7.36): the cinematic profile's flag admits a building's outdoor lamps (cinematic-lights.test.mjs).
  // 23.10 (7.46): and, on it, a building's doodad that only open-air groups name (wmo-open-air-lamps.test.mjs).
  // 23.10 (7.46 review): the answer kept on the entry, asked only of interior placements.
  assert.deepEqual(callArguments(pass, "if (!fixtureLightSource"), ["rendered.source", "cinematic",
    "cinematic && rendered.source.interior === true && rendered.source.id < 0 ? rendered.openAirLamp ?? this.#openAirDoodad(rendered.source) : false"]);
  assert.doesNotMatch(pass, /if \(rendered\.interior \|\| rendered\.source\.localLight\) continue;/);
});

test("25.10 (perf): the fixture pass keeps each placement's fixture answer instead of asking every frame", async () => {
  // 13.09 (09.12, lane look): `#updateFixtureLights` on its own text, faithful profile, one lamp placement; the shared
  // cache's answer (`modelFixtureLights`) is counted. No fixtures: the pass stops before it places a light.
  const { assertOrder, rendererHarness, rendererMember, withInertFields } = await import("./source-pins.mjs");
  let asked = 0;
  const switches = { m2Lights: true };
  const Harness = await rendererHarness(["#updateFixtureLights"], {
    fixtureLightSource, renderSwitches: switches, modelFixtureLights: () => { asked++; return []; },
  });
  const h = withInertFields(new Harness());
  const model = { lamp: 1 };
  const lamp = { source: { id: 136661, name: "ELWYNNLAMPPOST01.M2" }, wvm: model, openAirLamp: undefined, fixtureLights: undefined, node: {} };
  Object.assign(h, {
    forwardLightLimit: -1, lightingProfile: { localLights: 4, cinematicLights: 0 }, livingSpells: false,
    environment: new Map([[1, lamp]]), gameObjects: new Map(),
  });
  h.updateFixtureLights(0, undefined);
  assert.equal(asked, 1);
  assert.equal(lamp.fixtureLights?.wvm, model, "the placement keeps its answer");
  h.updateFixtureLights(16, undefined);
  assert.equal(asked, 1, "while its model and switches hold, the shared cache is not asked");
  switches.m2Lights = false;
  h.updateFixtureLights(32, undefined);
  assert.equal(asked, 2, "a switch changed: asked again");
  lamp.wvm = { lamp: 2 };
  h.updateFixtureLights(48, undefined);
  assert.equal(asked, 3, "another model: asked again");
  // A game object carries no field: its answer stays the shared cache's, nothing is allocated for it.
  const object = { wvm: model, model: "LANTERN.M2", node: { visible: true } };
  h.environment = new Map();
  h.gameObjects = new Map([[1, object]]);
  h.updateFixtureLights(64, undefined);
  h.updateFixtureLights(80, undefined);
  assert.equal(asked, 5);
  assert.equal("fixtureLights" in object, false);
  // Every environment entry is born with the field, so its hidden class never changes when the answer lands.
  assertOrder(await rendererMember("#updateEnvironment"), ["openAirLamp: undefined", "fixtureLights: undefined"]);
});
