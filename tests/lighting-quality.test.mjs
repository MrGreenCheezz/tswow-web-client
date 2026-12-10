import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  lightingProfile, normaliseLightingQuality, shadowMaterialEligible,
  stabiliseDirectionalShadowCenter, unitCastsEnhancedShadow,
} from "../dist/code/browser/lighting/LightingQuality.js";
import {
  defaultSettings, parseSettings, settingDefinition,
} from "../dist/code/browser/ui/SettingsModel.js";

test("lighting quality zero preserves the renderer baseline exactly", () => {
  const profile = lightingProfile(0, { shadowMaps: true, maxTextureSize: 16384 });
  assert.equal(profile.quality, 0);
  // Not the pre-option 1.05 any more: that number was chosen against ACES, and ACES is gone.
  // The curve every profile now shares is asserted in tests/tone-mapping.test.mjs.
  assert.equal(profile.exposure, 1);
  assert.equal(profile.shadowMapSize, 0);
  assert.equal(profile.shadowCasters, 0);
});

test("balanced and high profiles change bounded shadow work, never authored light balance", () => {
  const balanced = lightingProfile(1, { shadowMaps: true, maxTextureSize: 4096 });
  const high = lightingProfile(2, { shadowMaps: true, maxTextureSize: 4096 });
  assert.equal(balanced.shadowMapSize, 512);
  assert.equal(balanced.shadowCasters, 12);
  assert.equal(high.shadowMapSize, 1024);
  assert.equal(high.shadowCasters, 24);
  assert.equal(balanced.exposure, 1);
  assert.equal(high.exposure, 1);
  assert.equal("ambientIntensity" in balanced, false);
  assert.equal("sunIntensity" in balanced, false);
  assert.equal("groundBounce" in balanced, false);

  assert.equal(unitCastsEnhancedShadow(0, 0, balanced), true);
  assert.equal(unitCastsEnhancedShadow(11, 32, balanced), true);
  assert.equal(unitCastsEnhancedShadow(12, 10, balanced), false);
  assert.equal(unitCastsEnhancedShadow(0, 32.01, balanced), false);
  assert.equal(unitCastsEnhancedShadow(-1, 10, balanced), false);
  assert.equal(unitCastsEnhancedShadow(1.5, 10, balanced), false);
});

test("lighting quality enables a bounded single-shader immersive grade without depending on shadows", () => {
  const off = lightingProfile(0, { shadowMaps: true, maxTextureSize: 4096 });
  const balanced = lightingProfile(1, { shadowMaps: true, maxTextureSize: 4096 });
  const highWithoutShadows = lightingProfile(2, { shadowMaps: false, maxTextureSize: 0 });
  assert.equal(off.immersiveStrength, 0);
  assert.equal(balanced.immersiveStrength, 0.65);
  assert.equal(highWithoutShadows.immersiveStrength, 1,
    "the ALU-only light grade must survive capability fallback independently of the shadow pass");
  assert.equal(off.godRayStrength, 0, "quality zero keeps the post-process baseline exact");
  assert.equal(balanced.godRayStrength, 0.12);
  assert.equal(highWithoutShadows.godRayStrength, 0.2,
    "the opt-in shaft ceiling is independent of shadow-map capability");
});

test("directional shadow centre snaps only in the light plane", () => {
  const direction = { x: 0, y: 1, z: 1 };
  const first = stabiliseDirectionalShadowCenter(
    { x: 10.031, y: 20.017, z: 30.009 }, direction, 32, 512);
  const alongLight = stabiliseDirectionalShadowCenter(
    { x: 10.031, y: 25.017, z: 35.009 }, direction, 32, 512);
  assert.ok(Math.abs(first.x - alongLight.x) < 1e-9);
  assert.ok(Math.abs((alongLight.y - first.y) - 5) < 1e-9);
  assert.ok(Math.abs((alongLight.z - first.z) - 5) < 1e-9);

  const nearby = stabiliseDirectionalShadowCenter(
    { x: 10.041, y: 20.017, z: 30.009 }, direction, 32, 512);
  assert.ok(Math.abs(first.x - nearby.x) < 1e-9);
  assert.ok(Math.abs(first.y - nearby.y) < 1e-9);
  assert.ok(Math.abs(first.z - nearby.z) < 1e-9);
  assert.deepEqual(
    stabiliseDirectionalShadowCenter({ x: 1, y: 2, z: 3 }, direction, 0, 512),
    { x: 1, y: 2, z: 3 },
  );
});

test("unsupported or small contexts keep enhanced light and gracefully drop shadow resolution", () => {
  const unavailable = lightingProfile(2, { shadowMaps: false, maxTextureSize: 16384 });
  assert.equal(unavailable.quality, 2);
  assert.equal(unavailable.exposure, 1);
  assert.equal(unavailable.shadowMapSize, 0);
  assert.equal(unavailable.shadowCasters, 0);

  const small = lightingProfile(2, { shadowMaps: true, maxTextureSize: 512 });
  assert.equal(small.shadowMapSize, 512, "high quality uses the largest supported bounded map");
  assert.equal(small.shadowCasters, 12, "a 512-limited context also gets the balanced draw budget");
  const tooSmall = lightingProfile(1, { shadowMaps: true, maxTextureSize: 511 });
  assert.equal(tooSmall.shadowMapSize, 0);
  const malformed = lightingProfile(2, { shadowMaps: true, maxTextureSize: Number.NaN });
  assert.equal(malformed.shadowMapSize, 0, "unknown capabilities fail closed");
});

test("quality coercion is stable for account and hand-edited values", () => {
  assert.equal(normaliseLightingQuality(-20), 0);
  assert.equal(normaliseLightingQuality(0.6), 1);
  assert.equal(normaliseLightingQuality("2"), 2);
  assert.equal(normaliseLightingQuality(99), 3); // 05.10-7.20: 3 is the comparison level
  assert.equal(normaliseLightingQuality(Number.NaN), 1);
});

test("the shadow material gate excludes unlit, blended, transparent and depthless batches", () => {
  const opaqueLit = { lit: true, transparent: false, normalBlending: true, depthWrite: true };
  assert.equal(shadowMaterialEligible(opaqueLit), true);
  assert.equal(shadowMaterialEligible({ ...opaqueLit, lit: false }), false);
  assert.equal(shadowMaterialEligible({ ...opaqueLit, transparent: true }), false);
  assert.equal(shadowMaterialEligible({ ...opaqueLit, normalBlending: false }), false);
  assert.equal(shadowMaterialEligible({ ...opaqueLit, depthWrite: false }), false);
});

test("lighting quality is an account setting with off, balanced and high values", () => {
  const definition = settingDefinition("lightingQuality");
  assert.ok(definition);
  assert.equal(definition.fallback, 2); // owner, 12.10
  assert.equal(definition.min, 0);
  assert.equal(definition.max, 3); // 05.10-7.20
  assert.equal(defaultSettings().lightingQuality, 2);
  assert.equal(parseSettings('{"lightingQuality":0}')?.lightingQuality, 0);
  assert.equal(parseSettings('{"lightingQuality":99}')?.lightingQuality, 3); // 05.10-7.20
});

test("character atlas anisotropy is an opt-in account experiment", async () => {
  const definition = settingDefinition("characterAtlasAnisotropy");
  assert.ok(definition);
  assert.equal(definition.group, "Графика");
  assert.equal(definition.kind, "boolean");
  assert.equal(definition.fallback, false);
  assert.match(definition.hint ?? "", /нагрузку на видеокарту/i);
  assert.equal(defaultSettings().characterAtlasAnisotropy, false);
  assert.equal(parseSettings('{"characterAtlasAnisotropy":false}')?.characterAtlasAnisotropy, false);
  assert.equal(parseSettings('{"characterAtlasAnisotropy":true}')?.characterAtlasAnisotropy, true);

  const settings = await readFile(new URL("../src/browser/ui/Settings.ts", import.meta.url), "utf8");
  assert.match(settings, /setCharacterAtlasAnisotropy\(settingBoolean\(values, "characterAtlasAnisotropy"\)\)/);
});

test("world integration confines shadow flags to ranked units and terrain receivers", async () => {
  const settings = await readFile(new URL("../src/browser/ui/Settings.ts", import.meta.url), "utf8");
  assert.match(settings, /setLightingQuality\(settingNumber\(values, "lightingQuality"\)\)/);
  // 13.09 (09.12, lane look): the admission by member, order and argument; the shadow policy and the terrain
  // receivers on their own text.
  const THREE = await import("three");
  const { assertOrder, callArguments, rendererHarness, rendererMember, withInertFields } = await import("./source-pins.mjs");
  const updateUnits = await rendererMember("#updateUnits");
  assertOrder(updateUnits, ["const distance = hypot2(object.position.x - player.x, object.position.y - player.y)",
    "candidates.push({", "distance: Number.isFinite(distance) ? distance : Number.MAX_VALUE",
    "const admission = selectUnitAdmission(", "admission.admitted.entries()", "this.#unitShadowCasters.decide("],
    "unit candidates flow, with their finite distance, through admission to the ranked shadow call");
  assert.deepEqual(callArguments(updateUnits, "const admission = selectUnitAdmission"), ["candidates", "UNIT_BUDGET"]);
  // 06.10-shadow: the strict rule is unitCastsEnhancedShadow, applied with hysteresis (UnitShadowCasters.ts).
  assert.deepEqual(callArguments(updateUnits, "this.#unitShadowCasters.decide"),
    ["object.guid", "rank", "distance", "this.#lightingProfile"]);

  const Policy = await rendererHarness(["#applyUnitShadow"], { shadowMaterialEligible });
  const policy = withInertFields(new Policy());
  policy.shadowCasters = new Map();
  const opaque = new THREE.Mesh(undefined, new THREE.MeshStandardMaterial());
  const glass = new THREE.Mesh(undefined, new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5 }));
  const node = new THREE.Group().add(opaque, glass);
  const before = [opaque.material, glass.material].map((m) => [m.transparent, m.alphaTest, m.opacity, m.map, m.blending]);
  const unit = { node, shadowCaster: undefined };
  policy.applyUnitShadow(unit, true);
  assert.deepEqual([opaque.castShadow, opaque.receiveShadow, glass.castShadow, glass.receiveShadow], [true, true, false, false]);
  assert.deepEqual([...policy.shadowCasters.values()], [true, false]);
  assert.deepEqual([opaque.material, glass.material].map((m) => [m.transparent, m.alphaTest, m.opacity, m.map, m.blending]), before,
    "the policy reads material traits but never rewrites authored texture/alpha state");
  policy.applyUnitShadow(unit, false);
  assert.equal(opaque.castShadow, false);

  const Quality = await rendererHarness(["setLightingQuality"], { lightingProfile });
  const h = withInertFields(new Quality());
  const terrain = new THREE.Mesh();
  Object.assign(h, {
    renderer: { getContext: () => ({ isContextLost: () => false }), capabilities: { maxTextureSize: 4096 }, shadowMap: {} },
    lightingProfile: { shadowMapSize: 0 }, sun: { shadow: {} }, worldLight: { wowLocalLightCount: {}, wowLocalLightPool: {} },
    terrains: new Map([[1, { mesh: terrain }]]), units: new Map(),
  });
  for (const quality of [0, 1, 2, 3, 0]) {
    h.setLightingQuality(quality);
    const shadows = lightingProfile(quality, { shadowMaps: true, maxTextureSize: 4096 }).shadowMapSize > 0;
    assert.equal(terrain.receiveShadow, shadows, `quality ${quality}: the terrain receives exactly when there are maps`);
  }
});
