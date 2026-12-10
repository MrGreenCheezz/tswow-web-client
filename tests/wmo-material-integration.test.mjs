import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { assertOrder, rendererHarness, rendererMember, rendererSource, withInertFields } from "./source-pins.mjs";
import { wmoRunMaterialHarness } from "./fixtures/wmo-run-material-harness.mjs";

import { ResourceAccountingLedger } from "../dist/code/browser/render/ResourceAccounting.js";
import { ModelTextureLoader } from "../dist/code/browser/data/TextureLoad.js";
import { WorldMaterialCache } from "../dist/code/browser/render/WorldMaterialCache.js";
import {
  WMO_WORLD_TEXTURE_CACHE_COUNT_LIMIT,
  WMO_WORLD_TEXTURE_CACHE_KNOWN_BYTE_LIMIT,
  collectAttachedWmoGroupResourcePins,
  configureWmoCanonicalTexture,
  wmoRunMaterialCacheKey,
} from "../dist/code/browser/render/WorldRenderer3D.js";

function materialSpec(key, textureUrl) {
  return {
    key,
    kind: "wmo-run",
    ...(textureUrl ? { textureUrl } : {}),
    createMaterial(texture) {
      return new THREE.MeshBasicMaterial({ ...(texture ? { map: texture } : {}) });
    },
  };
}

test("WMO run keys use the exact decoded parent, not a same-name placement", () => {
  const signature = [3, "/textures/shared.blp", 2, 4, true];
  const parentA = "7|wmo-parent:1";
  const parentB = "7|wmo-parent:2";
  const keyA = wmoRunMaterialCacheKey(parentA, ...signature);
  const keyB = wmoRunMaterialCacheKey(parentB, ...signature);

  assert.notEqual(keyA, keyB, "two decoded parents with the same external name stay disjoint");
  assert.equal(wmoRunMaterialCacheKey(parentA, ...signature), keyA,
    "the same parent and exact run signature share one identity");
  assert.match(keyA, /wmo-run/);
  assert.ok(!keyA.includes("SameName.wmo"), "placement/model names are not part of the key");
});

test("distinct WMO parents share one canonical URL request but keep exact material leases", () => {
  const originalLoad = THREE.TextureLoader.prototype.load;
  let requests = 0;
  THREE.TextureLoader.prototype.load = function (_url, onLoad) {
    requests++;
    const texture = new THREE.DataTexture(new Uint8Array(8), 2, 1);
    onLoad?.(texture);
    return texture;
  };
  const textures = new ModelTextureLoader({
    cache: true,
    limits: {
      count: WMO_WORLD_TEXTURE_CACHE_COUNT_LIMIT,
      knownLogicalTextureBytes: WMO_WORLD_TEXTURE_CACHE_KNOWN_BYTE_LIMIT,
    },
  });
  const cache = new WorldMaterialCache(textures);
  try {
    const signature = [3, "/textures/shared.blp", 2, 4, true];
    const keyA = wmoRunMaterialCacheKey("7|wmo-parent:1", ...signature);
    const keyB = wmoRunMaterialCacheKey("7|wmo-parent:2", ...signature);
    const a = cache.getOrCreate(materialSpec(keyA, signature[1]));
    const b = cache.getOrCreate(materialSpec(keyB, signature[1]));
    const generation = textures.stats.generation;
    const revision = cache.revision;

    assert.notStrictEqual(a, b);
    assert.notStrictEqual(a.material, b.material);
    assert.strictEqual(a.material.map, b.material.map, "both material leases sample one canonical base");
    assert.equal(requests, 1);
    assert.equal(textures.residencyStats.activeLeases, 2);
    assert.strictEqual(cache.getOrCreate(materialSpec(keyA, signature[1])), a);
    cache.commitPins(new Set([a, b]));
    assert.deepEqual([textures.stats.generation, cache.revision], [generation, revision],
      "cache hits, touches, and pin commits do not advance readiness generation");

    const ledger = new ResourceAccountingLedger();
    cache.visitRetainedResources(ledger);
    cache.visitRetainedResources(ledger);
    assert.equal(ledger.snapshot().gpuTextures.uniqueResources, 1,
      "material maps and the dedicated base lane are identity-deduplicated");
  } finally {
    cache.dispose();
    THREE.TextureLoader.prototype.load = originalLoad;
  }
});

test("canonical WMO bases defer empty-texture uploads but configure loaded textures", () => {
  const pending = new THREE.Texture();
  const pendingBefore = pending.version;
  configureWmoCanonicalTexture(pending, 16);
  assert.equal(pending.image, null);
  assert.equal(pending.version, pendingBefore,
    "an empty base must not be marked for upload before its image arrives");
  assert.equal(pending.colorSpace, THREE.SRGBColorSpace);
  assert.equal(pending.wrapS, THREE.RepeatWrapping);
  assert.equal(pending.wrapT, THREE.RepeatWrapping);
  assert.equal(pending.flipY, false);
  assert.equal(pending.anisotropy, 16);

  const loaded = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const loadedBefore = loaded.version;
  configureWmoCanonicalTexture(loaded, 16);
  const configured = loaded.version;
  assert.notEqual(loaded.image, null);
  assert.equal(loaded.colorSpace, THREE.SRGBColorSpace);
  assert.equal(loaded.wrapS, THREE.RepeatWrapping);
  assert.equal(loaded.wrapT, THREE.RepeatWrapping);
  assert.equal(loaded.flipY, false);
  assert.equal(loaded.anisotropy, 16);
  assert.ok(configured > loadedBefore, "a loaded canonical base is marked for upload");
  configureWmoCanonicalTexture(loaded, 16);
  assert.equal(loaded.version, configured,
    "repeating the same canonical policy does not provoke another upload");
});

test("only attached WMO wrappers pin; overflow converges and re-entry uses a fresh material", () => {
  const cache = new WorldMaterialCache(new ModelTextureLoader({ cache: true }), {
    limits: { count: 1 },
  });
  const a = cache.getOrCreate(materialSpec("a"));
  const b = cache.getOrCreate(materialSpec("b"));
  let oldADisposals = 0;
  a.material.addEventListener("dispose", () => { oldADisposals++; });

  const parent = new THREE.Group();
  const geometryA = Object.freeze({ key: "geometry-a" });
  const geometryB = Object.freeze({ key: "geometry-b" });
  const meshA = new THREE.Mesh(new THREE.BufferGeometry(), a.material);
  const meshB = new THREE.Mesh(new THREE.BufferGeometry(), b.material);
  const wrappers = [
    { entry: geometryA, materialEntries: Object.freeze([a, a]), mesh: meshA },
    { entry: geometryB, materialEntries: Object.freeze([b]), mesh: meshB },
  ];
  parent.add(meshA, meshB);

  let geometryPins = new Set();
  let materialPins = new Set();
  assert.equal(collectAttachedWmoGroupResourcePins(
    parent, wrappers, geometryPins, materialPins,
  ), 2);
  assert.deepEqual(geometryPins, new Set([geometryA, geometryB]));
  assert.deepEqual(materialPins, new Set([a, b]), "duplicate per-run refs become exact entry pins");
  assert.deepEqual(cache.commitPins(materialPins), []);
  assert.equal(cache.residencyStats.materials.overflowCount, 1,
    "live wrappers may exceed the material soft cap");

  parent.remove(meshA);
  geometryPins = new Set();
  materialPins = new Set();
  assert.equal(collectAttachedWmoGroupResourcePins(
    parent, wrappers, geometryPins, materialPins,
  ), 1, "a dormant/detached wrapper is no longer a borrower");
  assert.deepEqual(cache.commitPins(materialPins), ["a"]);
  assert.deepEqual([cache.residencyStats.materials.count, oldADisposals], [1, 1]);

  parent.remove(meshB);
  const freshA = cache.getOrCreate(materialSpec("a"));
  assert.notStrictEqual(freshA, a);
  assert.notStrictEqual(freshA.material, a.material);
  const reenteredMesh = new THREE.Mesh(new THREE.BufferGeometry(), freshA.material);
  parent.add(reenteredMesh);
  const reentered = [{
    entry: geometryA,
    materialEntries: Object.freeze([freshA]),
    mesh: reenteredMesh,
  }];
  materialPins = new Set();
  collectAttachedWmoGroupResourcePins(parent, reentered, new Set(), materialPins);
  assert.deepEqual(cache.commitPins(materialPins), ["b"]);
  assert.equal(cache.residencyStats.materials.count, 1);
  assert.strictEqual(cache.get("a"), freshA);
  cache.dispose();
});

test("P1-10c: a Map of WMO borrowers pins exactly what the array of them pins, in the same order", () => {
  const parent = new THREE.Group();
  const other = new THREE.Group();
  const material = (key) => Object.freeze({ key, kind: "wmo", material: new THREE.MeshBasicMaterial() });
  const [a, b, c, d] = ["a", "b", "c", "d"].map(material);
  const wrapper = (key, entries, owner) => {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), entries[0].material);
    owner.add(mesh);
    return { entry: Object.freeze({ key }), materialEntries: Object.freeze(entries), mesh };
  };
  const wrappers = [
    wrapper("g0", [c, a, c], parent),
    wrapper("g1", [d], other),
    wrapper("g2", [b, a], parent),
    wrapper("g3", [d, b], parent),
  ];
  const byIndex = new Map(wrappers.map((value, index) => [index * 3, value]));
  const run = (borrowers) => {
    const geometryPins = new Set();
    const materialPins = new Set();
    const count = collectAttachedWmoGroupResourcePins(parent, borrowers, geometryPins, materialPins);
    return { count, geometry: [...geometryPins].map(({ key }) => key), materials: [...materialPins].map(({ key }) => key) };
  };
  const fromArray = run(wrappers);
  assert.deepEqual(fromArray, { count: 3, geometry: ["g0", "g2", "g3"], materials: ["c", "a", "b", "d"] });
  assert.deepEqual(run(byIndex), fromArray);
  assert.deepEqual(run(byIndex.values()), fromArray);
  assert.deepEqual(run(new Map()), { count: 0, geometry: [], materials: [] });
});

test("renderer WMO cache wiring detaches before teardown and replaces the late-callback lane", async () => {
  // 13.09 (09.12, lane look): the teardown by member and order; the run's material and the stats getters on their text.
  const clear = await rendererMember("clearWorldResources");
  assertOrder(clear, ["this.#disposeEnvironment(rendered)", "this.#worldMaterials.dispose()",
    "this.#worldMaterialTextures = new ModelTextureLoader", "this.#worldMaterials = new WorldMaterialCache"],
    "the buildings detach before the cache is torn down, then a fresh lane replaces it");
  assertOrder(clear, ["this.#disposeGameObject(rendered)", "this.#worldMaterials.dispose()"]);
  assert.doesNotMatch(await rendererSource(), /#wmoRunMaterials/);

  const runMaterial = await rendererMember("#wmoRunMaterial");
  assert.doesNotMatch(runMaterial, /#loadWorldTexture/);
  const { build } = await wmoRunMaterialHarness(withInertFields);
  const plain = build({}).spec;
  assert.equal(plain.kind, "wmo-run");
  assert.equal(plain.key[0], "key:building", "keyed under the building's model");
  // 13.10 7.11: only a clamped run (MOMT 0x40/0x80) owns a private sampler view of the shared base.
  assert.equal(plain.createPrivateView, undefined);
  assert.equal(typeof build({ clampT: true }).spec.createPrivateView, "function");
  assert.equal(build({ clampT: true }, false, false, false, "").spec.createPrivateView, undefined, "no texture, no view");

  const Stats = await rendererHarness(["worldMaterialResidencyStats", "builtModelResidencyStats"]);
  const h = withInertFields(new Stats());
  const residency = { entries: 3 };
  const asked = [];
  h.worldMaterials = { residencyStats: residency, entryCount: (kind) => { asked.push(kind); return 7; } };
  assert.equal(h.worldMaterialResidencyStats, residency);
  assert.equal(h.builtModelResidencyStats.wmoGroups.materialEntries, 7);
  assert.deepEqual(asked, ["wmo-run"]);
  assert.ok((await rendererMember("#wmoGroupMesh")).includes("const materialEntries = Object.freeze([...new Set(runEntries)])"),
    "a group's runs name each entry once");
});

test("a disposed WMO lane makes old completions inert while a fresh lane can reuse the URL", () => {
  const originalLoad = THREE.TextureLoader.prototype.load;
  const requests = [];
  THREE.TextureLoader.prototype.load = function (url, onLoad, _onProgress, onError) {
    const texture = new THREE.Texture();
    requests.push({ url, texture, onLoad, onError });
    return texture;
  };
  try {
    const oldTextures = new ModelTextureLoader({ cache: true });
    const oldCache = new WorldMaterialCache(oldTextures);
    const oldEntry = oldCache.getOrCreate(materialSpec("old", "shared.blp"));
    let materialDisposals = 0;
    let baseDisposals = 0;
    oldEntry.material.addEventListener("dispose", () => { materialDisposals++; });
    requests[0].texture.addEventListener("dispose", () => { baseDisposals++; });
    oldCache.dispose();

    const freshTextures = new ModelTextureLoader({ cache: true });
    const freshCache = new WorldMaterialCache(freshTextures);
    const freshEntry = freshCache.getOrCreate(materialSpec("fresh", "shared.blp"));
    requests[0].onLoad?.(requests[0].texture);
    requests[0].onError?.(new Error("late old failure"));

    assert.deepEqual([materialDisposals, baseDisposals], [1, 1]);
    assert.equal(oldCache.residencyStats.materials.count, 0);
    assert.equal(oldTextures.stats.pending, 0);
    assert.equal(requests.length, 2, "the next realm owns a fresh request record for the same URL");
    assert.strictEqual(freshCache.get("fresh"), freshEntry);
    freshCache.dispose();
  } finally {
    THREE.TextureLoader.prototype.load = originalLoad;
  }
});
