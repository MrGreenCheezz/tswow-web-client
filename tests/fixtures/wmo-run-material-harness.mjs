// 13.09 (09.12, lane look; moved by lane helpers out of the look lane's helper file): the harness of the renderer's
// `#wmoRunMaterial`, shared by tests/wmo.test.mjs, tests/wmo-material-flags.test.mjs and
// tests/wmo-material-integration.test.mjs.
import * as THREE from "three";

import { rendererHarness } from "../source-pins.mjs";

/**
 * `#wmoRunMaterial` on its own text. The run's draw state, whether it is a room's, whether it blends the sun and whether
 * it wants MOCV are the test's inputs (`build`); the hooks it installs are recorded by name (`hooks()`); the cache's
 * `getOrCreate` hands the spec back, and `createMaterial` builds three's own material.
 */
export async function wmoRunMaterialHarness(withInertFields) {
  const calls = [];
  const note = (name) => (...args) => { calls.push([name, ...args]); };
  let state, interior, blendsSun, mocv;
  const Harness = await rendererHarness(["#wmoRunMaterial"], {
    wmoRunDrawState: () => state, wmoRunBlendsSun: () => blendsSun, wmoRunIsInterior: () => interior,
    wmoGroupNeedsUnlitMocv: () => mocv, withHdWorldTexture: (url) => url, wmoRunLook: () => undefined,
    wmoRunMaterial: () => undefined, wmoRunMaterialCacheKey: (...parts) => parts, wmoRunDrawStateKey: () => "state",
    WMO_TRANSITION_PROGRAM_KEY: "transition", wmoRunReliefVariant: () => undefined, WMO_MATERIAL_UNCULLED: 0x4,
    applyBlendMode: () => undefined, applyWmoUnlitMocv: note("mocv"), applyWmoTransitionBlend: note("transition"),
    applyWmoInteriorFog: note("room fog"), applyIndoorLampsToRoom: note("lamps"), applyWorldLight: note("world light"),
    trackWmoWetSurface: note("wet"), configureWmoCanonicalTexture: note("canonical"),
    privateTextureView: (base) => ({ viewOf: base }), applyWmoRunClamp: note("clamp"),
  });
  const h = withInertFields(new Harness());
  Object.assign(h, { worldMaterials: { getOrCreate: (spec) => spec }, wmoModelKey: (model) => `key:${model.name}`, anisotropy: () => 4 });
  const run = { material: 0, blendMode: 0, materialFlags: 0 };
  const build = (drawState, inside = false, sun = false, unlitMocv = false, url = "wall.blp") => {
    state = { unlit: false, unfogged: false, clampS: false, clampT: false, ...drawState };
    interior = inside;
    blendsSun = sun;
    mocv = unlitMocv;
    calls.length = 0;
    const spec = h.wmoRunMaterial({ name: "building", textureUrls: [url] }, { mesh: {} }, run);
    return { spec, value: spec.createMaterial(new THREE.Texture()), hooks: () => calls.map(([name]) => name) };
  };
  return { build, calls };
}
