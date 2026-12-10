import assert from "node:assert/strict";
import test from "node:test";
import {
  assertGuard, assertOrder, callArguments, methodHarness, rendererMember, rendererSource, topLevelSource,
  withInertFields,
} from "./source-pins.mjs";
import * as THREE from "three";
import { BuiltModelCache, knownGeometryBufferBytes } from "../dist/code/browser/models/BuiltModelCache.js";
import {
  WMO_GROUP_GEOMETRY_CACHE_COUNT_LIMIT,
  WMO_GROUP_GEOMETRY_CACHE_KNOWN_BUFFER_BYTE_LIMIT,
} from "../dist/code/browser/render/WorldRenderer3D.js";

function geometry(vertices = 4, indices = new Uint16Array([0, 1, 2, 1, 3, 2])) {
  const value = new THREE.BufferGeometry();
  value.setAttribute("position", new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
  value.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
  value.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(vertices * 2), 2));
  value.setAttribute("color", new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
  value.setIndex(new THREE.BufferAttribute(indices, 1));
  return value;
}

function entry(cacheKey, groupIndex, value = geometry()) {
  return Object.freeze({ cacheKey, epoch: 1, groupIndex, geometry: value });
}

function disposeGeometryEntries(evicted) {
  for (const { built } of evicted) built.geometry.dispose();
}

test("WMO group caps and exact converted buffer bytes are explicit", () => {
  assert.equal(WMO_GROUP_GEOMETRY_CACHE_COUNT_LIMIT, 256);
  assert.equal(WMO_GROUP_GEOMETRY_CACHE_KNOWN_BUFFER_BYTE_LIMIT, 64 * 1024 * 1024);
  const indices = new Uint32Array([0, 1, 2, 1, 3, 2]);
  assert.equal(knownGeometryBufferBytes(geometry(4, indices)), 44 * 4 + indices.byteLength);
});

test("WMO group residency plateaus by count and disposes each inactive geometry once", () => {
  const cache = new BuiltModelCache({
    count: WMO_GROUP_GEOMETRY_CACHE_COUNT_LIMIT,
    knownBufferBytes: WMO_GROUP_GEOMETRY_CACHE_KNOWN_BUFFER_BYTE_LIMIT,
  });
  let disposals = 0;
  for (let index = 0; index < 320; index++) {
    const value = entry(`1|parent:${index >> 7}#${index}`, index & 127);
    value.geometry.addEventListener("dispose", () => { disposals++; });
    cache.set(value.cacheKey, value);
    disposeGeometryEntries(cache.evictUnpinned(new Set()));
  }
  assert.equal(cache.stats.count, WMO_GROUP_GEOMETRY_CACHE_COUNT_LIMIT);
  assert.ok(cache.stats.knownBufferBytes <= WMO_GROUP_GEOMETRY_CACHE_KNOWN_BUFFER_BYTE_LIMIT);
  assert.deepEqual(
    [cache.stats.overflowCount, cache.stats.overflowKnownBufferBytes, disposals],
    [0, 0, 320 - WMO_GROUP_GEOMETRY_CACHE_COUNT_LIMIT],
  );
});

test("WMO group byte pressure keeps exact live pins as a visible soft overflow", () => {
  const bytes = knownGeometryBufferBytes(geometry());
  const cache = new BuiltModelCache({ count: 8, knownBufferBytes: bytes });
  const first = entry("first", 0);
  const second = entry("second", 0);
  cache.set(first.cacheKey, first).set(second.cacheKey, second);
  assert.deepEqual(cache.evictUnpinned(new Set([first, second])), []);
  assert.deepEqual(cache.stats, {
    count: 2,
    knownBufferBytes: bytes * 2,
    overflowCount: 0,
    overflowKnownBufferBytes: bytes,
  });
  disposeGeometryEntries(cache.evictUnpinned(new Set([second])));
  assert.deepEqual(cache.stats, {
    count: 1,
    knownBufferBytes: bytes,
    overflowCount: 0,
    overflowKnownBufferBytes: 0,
  });
});

test("two placements share one exact WMO entry until the last wrapper detaches", () => {
  const cache = new BuiltModelCache({ count: 1, knownBufferBytes: 1024 });
  const shared = entry("1|parent:1#0", 0);
  const material = new THREE.MeshBasicMaterial();
  const first = new THREE.Mesh(shared.geometry, material);
  const second = new THREE.Mesh(shared.geometry, material);
  cache.set(shared.cacheKey, shared);

  assert.notEqual(first, second);
  assert.equal(first.geometry, second.geometry);
  assert.equal(first.material, second.material);

  const pressure = entry("1|parent:2#0", 0);
  cache.set(pressure.cacheKey, pressure);
  let materialDisposals = 0;
  material.addEventListener("dispose", () => { materialDisposals++; });
  const pressureEvicted = cache.evictUnpinned(new Set([shared]));
  assert.deepEqual(pressureEvicted.map(({ built }) => built), [pressure],
    "one remaining placement keeps the exact shared entry pinned");
  disposeGeometryEntries(pressureEvicted);

  let sharedDisposals = 0;
  shared.geometry.addEventListener("dispose", () => { sharedDisposals++; });
  const next = entry("1|parent:3#0", 0);
  cache.set(next.cacheKey, next);
  const evicted = cache.evictUnpinned(new Set());
  assert.deepEqual(evicted.map(({ built }) => built), [shared]);
  disposeGeometryEntries(evicted);
  assert.deepEqual([sharedDisposals, materialDisposals], [1, 0],
    "geometry eviction never takes the shared run material with it");
});

test("geometry-only eviction can rebuild a WMO group without disposing its material borrower", () => {
  const cache = new BuiltModelCache({ count: 1, knownBufferBytes: 1024 });
  const material = new THREE.MeshBasicMaterial();
  const old = entry("1|parent:1#7", 7);
  let oldDisposals = 0;
  old.geometry.addEventListener("dispose", () => { oldDisposals++; });
  cache.set(old.cacheKey, old);
  cache.set("pressure", entry("pressure", 0));
  disposeGeometryEntries(cache.evictUnpinned(new Set()));
  assert.equal(oldDisposals, 1);

  const rebuilt = entry(old.cacheKey, 7);
  cache.set(rebuilt.cacheKey, rebuilt);
  const mesh = new THREE.Mesh(rebuilt.geometry, material);
  assert.notEqual(mesh.geometry, old.geometry);
  assert.equal(mesh.material, material);
});

/** 13.09 (09.12): renderer members run as written; unset fields are inert. */
async function wmoHarness(names, dependencies = {}) {
  const Harness = await methodHarness(await rendererSource(), "WorldRenderer3D", names, dependencies);
  return withInertFields(new Harness()); // not a thenable since 09.12: `withInertFields` leaves `then` unset
}

/** A recording BuiltModelCache stand-in: which keys were touched, which pins it was asked to keep. */
function recordingGeometries(evicted = []) {
  return {
    touched: [], pins: undefined,
    get(key) { this.touched.push(key); },
    evictUnpinned(pins) { this.pins = pins; return evicted; },
  };
}

test("renderer WMO integration detaches final-demand borrowers and evicts resources post-admission", async () => {
  // 13.09 (09.12): the detach, eviction and borrower walk are behaviour (their members run on recording collaborators);
  // what stays text is inside `#updateWmoGroups` (too wide to run here) and the frame order, by member and call.
  const groupUpdate = await rendererMember("#updateWmoGroups");
  // P1-12b: the wanted rooms are a mask filled from the final (portal-refined) selection.
  assert.match(groupUpdate, /wanted\[selected\[at\]!\] = 1/, "portal-refined selection is authoritative");
  assert.ok(!groupUpdate.includes("new Set(selected)"), "P1-12b: no Set per building per frame");
  assert.match(groupUpdate, /if \(this\.#wmoGeometries\.peek\(built\.entry\.cacheKey\) === built\.entry\) continue/,
    "P1-12b: a live room is checked against its exact entry without touching it or building a key");
  assertOrder(groupUpdate, ["if (!wanted[index])", "node.remove(built.mesh)", "this.#wmoGeometries.get(built.entry.cacheKey)",
    "placed.built.delete(index)"], "P1-12b: a leaving room becomes recent as it detaches");
  assert.ok(!groupUpdate.includes("this.#wmoGeometries.get(this.#wmoGroupCacheKey("),
    "P1-12b: no key string per attached room");

  const entryType = topLevelSource(await rendererSource(), "interface WmoGroupGeometryEntry");
  assert.ok(entryType.includes("readonly cacheKey: string"));
  assert.ok(!entryType.includes("WmoModel"), "an inactive renderer entry must not retain its decoded CPU parent");
  assert.ok(!entryType.includes("readonly parent"));

  // #clearWmoGroups: every wrapper leaves its node and becomes recent; nothing it borrows is disposed.
  {
    const h = await wmoHarness(["#clearWmoGroups"]);
    h.wmoGeometries = recordingGeometries();
    const disposed = [];
    const mesh = (name) => ({ name, geometry: { dispose: () => disposed.push(name) }, material: { dispose: () => disposed.push(name) } });
    const placed = { built: new Map([[0, { entry: { cacheKey: "a#0" }, mesh: mesh("a") }], [3, { entry: { cacheKey: "a#3" }, mesh: mesh("b") }]]), appliedSettled: true };
    const removed = [];
    h.clearWmoGroups(placed, { remove: (each) => removed.push(each.name) });
    assert.deepEqual(removed, ["a", "b"]);
    assert.equal(placed.built.size, 0);
    assert.deepEqual(h.wmoGeometries.touched, ["a#0", "a#3"]);
    assert.deepEqual(disposed, [], "detaching a wrapper does not dispose borrowed resources");
    assert.equal(placed.appliedSettled, false, "the next frame attaches in full");
  }
  const clear = await rendererMember("#clearWmoGroups");
  assert.ok(!clear.includes("dropWmoLiquid"), "group demand does not own placement liquid geometry");

  // #evictWmoResources: the evicted geometries are disposed, the rooms' material pins are committed as built.
  {
    const h = await wmoHarness(["#evictWmoResources"]);
    const disposed = [];
    const evictedGeometry = { dispose: () => disposed.push("wmo") };
    const roomGeometryPins = new Set(["room"]);
    const roomMaterialPins = new Set(["roomMaterial"]);
    const legacyMaterial = { dispose: () => disposed.push("material") };
    h.wmoPreparedGeometryPins = new Set();
    h.wmoGeometries = recordingGeometries([{ built: { geometry: evictedGeometry } }]);
    h.legacyGeometries = recordingGeometries([{ built: { geometry: { dispose: () => disposed.push("legacy") } } }]);
    h.wmoGroupBorrowers = () => ({ geometryPins: roomGeometryPins, materialPins: roomMaterialPins, wrapperCount: 1 });
    h.legacyResourceBorrowers = () => ({ geometryPins: new Set(), materialPins: new Set([legacyMaterial]), borrowerCount: 1 });
    let committed;
    h.worldMaterials = { commitPins: (pins) => { committed = pins; } };
    h.evictWmoResources();
    assert.equal(h.wmoGeometries.pins, roomGeometryPins, "the attached rooms are the pins");
    assert.deepEqual(disposed, ["wmo", "legacy"], "evicted geometry is disposed; no material is");
    assert.equal(committed, roomMaterialPins, "P1-10c: the room pins are committed as built, not copied");
    assert.deepEqual([...committed], ["roomMaterial", legacyMaterial]);
  }

  // #wmoGroupBorrowers: the borrower map itself is handed on, for environment and game objects alike.
  {
    const handed = [];
    const h = await wmoHarness(["#wmoGroupBorrowers"], {
      collectAttachedWmoGroupResourcePins: (_node, built) => { handed.push(built); return built.size; },
    });
    const first = new Map([[0, {}]]);
    const second = new Map([[1, {}], [2, {}]]);
    h.environment = new Map([[1, { wmo: { built: first }, node: {} }], [2, { node: {} }]]);
    h.gameObjects = new Map([[3n, { wmo: { built: second }, node: {} }]]);
    assert.equal(h.wmoGroupBorrowers().wrapperCount, 3);
    assert.equal(handed[0], first, "P1-10c: the borrower map itself is walked, no iterator per placed building");
    assert.equal(handed[1], second);
  }

  assertOrder(await rendererMember("#drawFrame"), ["this.#updateEffects(", "this.#evictWmoResources()",
    "this.#renderer.render(this.#skyScene"], "eviction runs after final admission and before submission");
});

test("renderer WMO parent and session guards cover dormancy, replacement, and reset", async () => {
  // 13.09 (09.12): by member (the two update paths, the two disposals, the world clear), order and call.
  for (const name of ["#updateEnvironment", "#updateGameObjects"]) {
    const member = await rendererMember(name);
    assert.ok(member.includes("model?.wmo === rendered.wmo.model"), `${name} requires the current exact parent`);
    assert.ok(member.includes("const replacesWmo ="), `${name} knows a replacing WMO`);
  }
  for (const name of ["#disposeEnvironment", "#disposeGameObject"]) {
    assertGuard(await rendererMember(name), "this.#clearWmoGroups(rendered.wmo, rendered.node)", ["rendered.wmo"], name);
  }

  const gameObjects = await rendererMember("#updateGameObjects");
  assertOrder(gameObjects, ["if (inRange.has(guid) && !drawn.has(guid))", "this.#clearWmoGroups(rendered.wmo, rendered.node)",
    "rendered.node.visible = false"], "a dormant game object detaches its rooms before it hides");

  const clearWorld = await rendererMember("clearWorldResources");
  assertOrder(clearWorld, ["this.#disposeEnvironment(rendered)", "this.#worldMaterials.dispose()",
    "this.#worldMaterialTextures = new ModelTextureLoader", "this.#worldMaterials = new WorldMaterialCache",
    "this.#wmoGeometries.values()", "this.#wmoModelKeys = new WeakMap"],
  "borrowers leave before the material cache is drained and rebuilt, the geometries before the keys reset");
  callArguments(clearWorld, "this.#worldMaterials.dispose"); // asserts one drain
  assert.ok(clearWorld.includes("this.#wmoModelSerial = 0"));
});
