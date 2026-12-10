import assert from "node:assert/strict";
import test from "node:test";
import {
  assertOrder, callArguments, methodHarness, rendererMember, rendererSource, topLevelSource, withInertFields,
} from "./source-pins.mjs";
import * as THREE from "three";

import { buildSkinnedTemplate } from "../dist/code/browser/models/AnimatedModel.js";
import { BuiltModelCache } from "../dist/code/browser/models/BuiltModelCache.js";
import { ModelTextureLoader } from "../dist/code/browser/data/TextureLoad.js";
import { WorldMaterialCache } from "../dist/code/browser/render/WorldMaterialCache.js";
import {
  LEGACY_GEOMETRY_CACHE_COUNT_LIMIT,
  LEGACY_GEOMETRY_CACHE_KNOWN_BUFFER_BYTE_LIMIT,
  collectLegacyResourcePins,
  legacyDecodedModelReplaced,
  legacyGeometryCacheKey,
  legacyRunMaterialCacheKey,
} from "../dist/code/browser/render/WorldRenderer3D.js";

function geometry() {
  const value = new THREE.BufferGeometry();
  value.setAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3));
  value.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(9), 3));
  value.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(6), 2));
  value.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2]), 1));
  return value;
}

function geometryEntry(cacheKey, domain = "static", value = geometry(), template) {
  return Object.freeze({
    cacheKey,
    epoch: 1,
    domain,
    geometry: value,
    ...(template ? { template } : {}),
  });
}

function materialSpec(key, kind, textureUrl) {
  return {
    key,
    kind,
    ...(textureUrl ? { textureUrl } : {}),
    createMaterial(texture) {
      return new THREE.MeshBasicMaterial({ ...(texture ? { map: texture } : {}) });
    },
  };
}

function legacyRig(groups) {
  return {
    vertices: [0, 0, 0, 1, 0, 0, 0, 0, 1],
    indices: [0, 1, 2],
    uvs: [0, 0, 1, 0, 0, 1],
    textureUrls: ["zero.blp", "one.blp", "two.blp", "three.blp", "four.blp", "five.blp"],
    groups,
    visual: true,
    skeleton: {
      parents: Int16Array.from([-1]),
      pivots: Float32Array.from([0, 0, 0]),
      skinIndices: Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      skinWeights: Float32Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
      clips: [{
        animationId: 0,
        duration: 1,
        looping: true,
        channels: [{
          bone: 0,
          kind: 0,
          times: Float32Array.from([0]),
          values: Float32Array.from([0, 0, 0]),
        }],
      }],
    },
  };
}

test("legacy keys separate exact same-path parents and static/skinned ownership domains", () => {
  const parentA = "4|legacy-parent:1";
  const parentB = "4|legacy-parent:2";
  const signature = [0, 5, "/shared/model.blp", 2, 4];
  assert.notEqual(
    legacyRunMaterialCacheKey(parentA, ...signature),
    legacyRunMaterialCacheKey(parentB, ...signature),
    "replacement parents using the same external path cannot alias",
  );
  assert.notEqual(
    legacyGeometryCacheKey(parentA, "static"),
    legacyGeometryCacheKey(parentA, "skinned"),
    "unit skin attributes never alias the converted static geometry",
  );
  assert.notEqual(
    legacyRunMaterialCacheKey(parentA, 0, 5, "/shared/model.blp", 2, 4),
    legacyRunMaterialCacheKey(parentA, 1, 5, "/shared/model.blp", 2, 4),
    "repeated material indexes remain distinct per run ordinal",
  );
});

test("legacy decoded replacement detects same-key re-entry and legacy/WVM transitions", () => {
  const legacyA = { vertices: [], indices: [], visual: true };
  const legacyB = { vertices: [], indices: [], visual: true };
  const wvm = { vertices: [], indices: [], visual: true, wvm: {} };

  assert.equal(legacyDecodedModelReplaced(undefined, false, undefined), false);
  assert.equal(legacyDecodedModelReplaced(undefined, false, wvm), false,
    "an ordinary WVM identity is still governed by its appearance/build key");
  assert.equal(legacyDecodedModelReplaced(undefined, false, legacyA), true,
    "a WVM/stand-in to legacy transition invalidates the old body");
  assert.equal(legacyDecodedModelReplaced(legacyA, true, legacyA), false);
  assert.equal(legacyDecodedModelReplaced(legacyA, true, legacyB), true,
    "the same logical path re-decoded as a new legacy parent must rebuild");
  assert.equal(legacyDecodedModelReplaced(legacyA, true, wvm), true,
    "a retained legacy body must yield when the path becomes WVM");
});

test("legacy geometry plateaus at the explicit caps and re-entry owns a fresh geometry", () => {
  assert.deepEqual([
    LEGACY_GEOMETRY_CACHE_COUNT_LIMIT,
    LEGACY_GEOMETRY_CACHE_KNOWN_BUFFER_BYTE_LIMIT,
  ], [256, 64 * 1024 * 1024]);
  const cache = new BuiltModelCache({
    count: LEGACY_GEOMETRY_CACHE_COUNT_LIMIT,
    knownBufferBytes: LEGACY_GEOMETRY_CACHE_KNOWN_BUFFER_BYTE_LIMIT,
  });
  let disposals = 0;
  const first = geometryEntry("first");
  first.geometry.addEventListener("dispose", () => { disposals++; });
  cache.set(first.cacheKey, first);
  for (let index = 1; index < 300; index++) {
    const entry = geometryEntry(`entry-${index}`);
    entry.geometry.addEventListener("dispose", () => { disposals++; });
    cache.set(entry.cacheKey, entry);
    for (const { built } of cache.evictUnpinned(new Set())) built.geometry.dispose();
  }
  assert.equal(cache.stats.count, LEGACY_GEOMETRY_CACHE_COUNT_LIMIT);
  assert.equal(cache.stats.overflowCount, 0);
  assert.equal(disposals, 300 - LEGACY_GEOMETRY_CACHE_COUNT_LIMIT);

  const rebuilt = geometryEntry("first");
  assert.notStrictEqual(rebuilt.geometry, first.geometry);
  cache.set(rebuilt.cacheKey, rebuilt);
  for (const { built } of cache.evictUnpinned(new Set())) built.geometry.dispose();
  assert.strictEqual(cache.get("first"), rebuilt);
});

test("environment, dormant game object, unit fallback, and sky all contribute exact pins", () => {
  const staticGeometry = geometryEntry("static");
  const unitGeometry = geometryEntry("skinned", "skinned");
  const skyGeometry = geometryEntry("sky");
  const envMaterial = Object.freeze({ key: "env", kind: "legacy-run", material: new THREE.MeshBasicMaterial() });
  const gameMaterial = Object.freeze({ key: "game", kind: "legacy-run", material: new THREE.MeshBasicMaterial() });
  const unitMaterial = Object.freeze({ key: "unit", kind: "legacy-run", material: new THREE.MeshBasicMaterial() });
  const skyMaterial = Object.freeze({ key: "sky", kind: "legacy-run", material: new THREE.MeshBasicMaterial() });
  const borrowers = [
    { legacyGeometry: staticGeometry, materialEntries: [envMaterial] },
    { legacyGeometry: staticGeometry, materialEntries: [gameMaterial], hidden: true },
    { legacyGeometry: unitGeometry, materialEntries: [unitMaterial] },
    { legacyGeometry: skyGeometry, materialEntries: [skyMaterial] },
  ];
  const geometryPins = new Set();
  const materialPins = new Set();
  assert.equal(collectLegacyResourcePins(borrowers, geometryPins, materialPins), 4);
  assert.deepEqual(geometryPins, new Set([staticGeometry, unitGeometry, skyGeometry]));
  assert.deepEqual(materialPins, new Set([envMaterial, gameMaterial, unitMaterial, skyMaterial]));
});

test("WMO and legacy materials share one URL base while a sky clone pin keeps it alive", () => {
  const originalLoad = THREE.TextureLoader.prototype.load;
  let requests = 0;
  THREE.TextureLoader.prototype.load = function (_url, onLoad) {
    requests++;
    const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    onLoad?.(texture);
    return texture;
  };
  const textures = new ModelTextureLoader({ cache: true });
  const cache = new WorldMaterialCache(textures, { limits: { count: 2 } });
  try {
    const legacy = cache.getOrCreate(materialSpec("legacy", "legacy-run", "shared.blp"));
    const wmo = cache.getOrCreate(materialSpec("wmo", "wmo-run", "shared.blp"));
    assert.strictEqual(legacy.material.map, wmo.material.map);
    assert.equal(requests, 1);

    const clone = legacy.material.clone();
    assert.strictEqual(clone.map, legacy.material.map, "the private sky view still samples the canonical base");
    let baseDisposals = 0;
    legacy.material.map.addEventListener("dispose", () => { baseDisposals++; });
    const pressure = cache.getOrCreate(materialSpec("pressure", "legacy-run"));
    const geometryPins = new Set();
    const materialPins = new Set();
    collectLegacyResourcePins([{
      legacyGeometry: geometryEntry("sky"),
      materialEntries: [legacy],
    }], geometryPins, materialPins);
    assert.deepEqual(cache.commitPins(materialPins), ["wmo"]);
    assert.strictEqual(cache.get("legacy"), legacy);
    assert.equal(baseDisposals, 0, "a retained sky clone borrower keeps its base lease alive");
    assert.deepEqual({
      combined: cache.entryCount(),
      wmo: cache.entryCount("wmo-run"),
      legacy: cache.entryCount("legacy-run"),
    }, { combined: 2, wmo: 0, legacy: 2 });
    assert.strictEqual(cache.get("pressure"), pressure);
    clone.dispose();
  } finally {
    cache.dispose();
    THREE.TextureLoader.prototype.load = originalLoad;
  }
});

test("legacy unit template geometry is evicted and disposed exactly once after its borrower leaves", () => {
  const cache = new BuiltModelCache({ count: 1, knownBufferBytes: 1024 * 1024 });
  const template = buildSkinnedTemplate(legacyRig([{ start: 0, count: 3, material: 0 }]));
  assert.ok(template);
  const unit = geometryEntry("unit", "skinned", template.geometry, template);
  let disposals = 0;
  unit.geometry.addEventListener("dispose", () => { disposals++; });
  cache.set(unit.cacheKey, unit);
  const pressure = geometryEntry("pressure");
  cache.set(pressure.cacheKey, pressure);
  assert.deepEqual(cache.evictUnpinned(new Set([unit])).map(({ built }) => built), [pressure]);
  pressure.geometry.dispose();

  const next = geometryEntry("next");
  cache.set(next.cacheKey, next);
  const evicted = cache.evictUnpinned(new Set());
  assert.deepEqual(evicted.map(({ built }) => built), [unit]);
  for (const { built } of evicted) built.geometry.dispose();
  assert.equal(disposals, 1);
  assert.equal(cache.delete("unit"), false, "the dead owner cannot dispose the same geometry again");
});

test("legacy skinned groups address per-run material arrays by ordinal", () => {
  const template = buildSkinnedTemplate(legacyRig([
    { start: 0, count: 3, material: 5 },
    { start: 0, count: 3, material: 2 },
    { start: 0, count: 3, material: 5 },
  ]));
  assert.ok(template);
  assert.deepEqual(template.geometry.groups.map(({ materialIndex }) => materialIndex), [0, 1, 2]);
});

test("failed legacy template construction releases its geometry and is weakly tombstoned", async () => {
  const originalDispose = THREE.BufferGeometry.prototype.dispose;
  let disposals = 0;
  THREE.BufferGeometry.prototype.dispose = function () {
    disposals++;
    return originalDispose.call(this);
  };
  try {
    const malformed = legacyRig([{ start: 0, count: 3, material: 0 }]);
    malformed.skeleton.clips = [{ animationId: 0, duration: 1, looping: true, channels: [] }];
    assert.equal(buildSkinnedTemplate(malformed), undefined);
    assert.equal(disposals, 1);
  } finally {
    THREE.BufferGeometry.prototype.dispose = originalDispose;
  }

  // 13.09 (09.12): the renderer's half is behaviour — `#legacySkinnedGeometry` run as written: a model whose template
  // could not be built is tombstoned, and asked again it is not rebuilt.
  let builds = 0;
  const Harness = await methodHarness(await rendererSource(), "WorldRenderer3D", ["#legacySkinnedGeometry"], {
    buildSkinnedTemplate: () => { builds++; return undefined; },
    legacyGeometryCacheKey: (parent, domain) => `${parent}|${domain}`,
  });
  const h = withInertFields(new Harness());
  Object.assign(h, { legacySkinnedFailures: new WeakSet(), legacyGeometries: new Map(), legacyModelKey: () => "1|parent:1" });
  const model = {};
  assert.equal(h.legacySkinnedGeometry(model), undefined);
  assert.equal(h.legacySkinnedFailures.has(model), true, "the failure is tombstoned");
  assert.equal(h.legacySkinnedGeometry(model), undefined);
  assert.equal(builds, 1, "a tombstoned model is not built again");
  assert.equal(h.legacyGeometries.size, 0, "nothing is cached for it");
});

test("renderer wiring unions WMO and legacy pins once and tears borrowers down before owners", async () => {
  // 13.09 (09.12): by member, call and order. The eviction's own behaviour is wmo-geometry-residency's harness of
  // `#evictWmoResources` (legacy evicted geometry disposed, legacy material pins added to the rooms' set).
  const source = await rendererSource();
  assert.doesNotMatch(source, /#geometries\b|#modelMaterials\b|disposeCachedMaterial/);
  const legacyEntry = topLevelSource(source, "interface LegacyGeometryEntry");
  assert.doesNotMatch(legacyEntry, /EnvironmentModel|readonly parent/,
    "dormant geometry entries retain only the compact parent token embedded in their key");
  callArguments(source, "this.#worldMaterials.commitPins"); // the combined world lane has one post-admission pin commit

  const eviction = await rendererMember("#evictWmoResources");
  assert.deepEqual(callArguments(eviction, "this.#legacyGeometries.evictUnpinned"), ["legacy.geometryPins"]);
  assertOrder(eviction, ["this.#wmoGroupBorrowers()", "this.#legacyResourceBorrowers()",
    "for (const entry of legacy.materialPins) materialPins.add(entry)", "this.#worldMaterials.commitPins(materialPins)"],
  "both borrower sets are gathered and the legacy material pins joined before the one commit");

  const clear = await rendererMember("clearWorldResources");
  assertOrder(clear, ["this.#disposeEnvironment(rendered)", "this.#clearUnitNode(unit)", "this.#clearSkybox()",
    "this.#worldMaterials.dispose()", "this.#legacyGeometries.values()", "this.#legacyModelKeys = new WeakMap",
    "this.#worldMaterialTextures = new ModelTextureLoader"], "borrowers are torn down before their owners");
  assertOrder(clear, ["this.#disposeGameObject(rendered)", "this.#clearUnitNode(unit)"], "game objects before units");
  assert.match(clear, /this\.#worldMaterialGenerationOffset \+= this\.#worldMaterialTextures\.stats\.generation/);
  assert.match(clear, /this\.#legacySkinnedFailures = new WeakSet/);

  // Environment, game-object, unit, and same-path sky transitions compare exact decoded identity.
  for (const name of ["#updateEnvironment", "#updateGameObjects", "#drawUnit", "#updateSkybox"]) {
    assert.ok((await rendererMember(name)).includes("const replacesLegacy ="), `${name} compares decoded identity`);
  }
  const unitAttach = await rendererMember("#drawUnit");
  assert.deepEqual(callArguments(unitAttach, "client?.model"), ["metadata.model", "\"critical\""]);
  assert.match(unitAttach, /legacyDecodedModelReplaced\([\s\S]*unit\.decodedModel[\s\S]*unit\.legacyGeometry/);
  // S1 threaded the environment client into the attach path so a freshly built rig can start its
  // sidecar fetch immediately; the pin follows the real call shape rather than the pre-S1 one.
  assert.deepEqual(callArguments(unitAttach, "this.#attachSkinnedModel"), ["unit", "metadata", "key", "decodedModel", "client"]);
  assertOrder(await rendererMember("#attachSkinnedModel"), ["unit.decodedModel = model", "unit.legacyGeometry = legacy"],
    "the decoded parent and its legacy geometry are recorded together");
  const clearNode = await rendererMember("#clearUnitNode");
  for (const field of ["unit.wvm = undefined", "unit.visual = undefined", "unit.decodedModel = undefined",
    "unit.legacyGeometry = undefined"]) {
    assert.ok(clearNode.includes(field), `format replacement cannot retain old WVM attachment, portrait, height, or emitter sources: ${field}`);
  }
  assert.match(await rendererMember("builtModelResidencyStats"), /materialEntries:\s*this\.#worldMaterials\.entryCount\("wmo-run"\)/);
  assert.match(await rendererMember("benchmarkReadiness"),
    /worldTexturesGeneration:\s*this\.#worldTextureGeneration\s*\+\s*this\.#worldMaterialGenerationOffset/);

  const accounting = await rendererMember("visitRetainedResources");
  assertOrder(accounting, ["this.#legacyGeometries.values()", "if (entry.template) visitSkinnedTemplateResources",
    "else visitGeometryBuffers(visitor, entry, entry.geometry)"], "a legacy entry is visited as a template or as buffers");
});
