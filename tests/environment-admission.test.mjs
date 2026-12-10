import assert from "node:assert/strict";
import test from "node:test";
import { WARM_PRUNE_INTERVAL_FRAMES, prefetchScanDue, warmPruneDue } from "../dist/code/browser/environment/EnvironmentCadence.js";
import {
  alternativeTerms, assertGuard, assertOrder, assignedExpression, callArguments, conditionTerms, ifCondition,
  methodHarness, rendererMember, rendererSource, squeezed, withInertFields,
} from "./source-pins.mjs";
import { ENVIRONMENT_REQUEST_CRITICAL_SPARE, ENVIRONMENT_REQUEST_LIMIT, EnvironmentRequestBudget, environmentFetchPriority } from "../dist/code/browser/environment/EnvironmentRequestBudget.js";
import { BoundedTopK, stableBoundedTopKWhere } from "../dist/code/browser/render/RenderAdmission.js";
import { COLLISION_HULL_RESPONSE_LIMIT_BYTES, ENVIRONMENT_ANIMATION_ENTRY_TYPED_BACKING_LIMIT_BYTES, ENVIRONMENT_ANIMATION_TYPED_BACKING_BUDGET_BYTES, ENVIRONMENT_MODEL_ENTRY_NUMERIC_ARRAY_LIMIT_ELEMENTS, ENVIRONMENT_MODEL_ENTRY_TYPED_BACKING_LIMIT_BYTES, ENVIRONMENT_MODEL_NUMERIC_ARRAY_BUDGET_ELEMENTS, ENVIRONMENT_MODEL_TYPED_BACKING_BUDGET_BYTES, VISUAL_MODEL_RESPONSE_LIMIT_BYTES, WMO_GROUP_RESPONSE_LIMIT_BYTES, WVA_ANIMATION_RESPONSE_LIMIT_BYTES, EnvironmentClient, decodedResidencyCost } from "../dist/code/browser/terrain/Terrain.js";
import { admitEnvironmentInto, environmentCandidatesInRange, selectEnvironmentAdmission, ENVIRONMENT_RESIDENT_HYSTERESIS, environmentRankInRange, environmentResidentsInRange, ENVIRONMENT_FAR_RANGE, ENVIRONMENT_RANGE, ENVIRONMENT_SCENERY_BUDGET, ENVIRONMENT_VEGETATION_RANGE, ENVIRONMENT_WARM_EXTERIOR_BUDGET, ENVIRONMENT_WARM_INTERIOR_BUDGET, cameraAngleDelta, environmentBoundsDiagonal, environmentFarEligible, environmentObjectVisibleInFrustum, environmentVegetation, placementDistance, selectEnvironment, vegetationGrowthScale } from "../dist/code/browser/render/WorldRenderer3D.js";
import * as THREE from "three";

// Merged 2026-10-20 from 5 files; each block below is one former file,
// kept in its own scope so its helpers and module loads stay as they were.

// ── environment-admission-single-pass.test.mjs
{
// P2-04c: the renderer admits in one pass into reusable heaps and alternating arrays; the
// four-pass `selectEnvironmentAdmission` stays as the reference, and the two must pick the same
// entries in the same order.

function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const NAMES = [
  "World\\Generic\\Human\\Passive Doodads\\Barrel\\Barrel01.m2",
  "World\\Azeroth\\Elwynn\\PassiveDoodads\\Trees\\ElwynnTreeCanopy01.m2",
  "World\\Generic\\Human\\Passive Doodads\\Lamps\\StormwindStreetLamp01.m2",
  "World\\Expansion02\\Doodads\\Generic\\Bush\\Bush01.m2",
];

function placements(seed, count) {
  const next = random(seed);
  const out = [];
  for (let id = 1; id <= count; id++) {
    const kind = next() < 0.08 ? "wmo" : "m2";
    // Ties on purpose: positions on a coarse lattice.
    const x = Math.round((next() - 0.5) * 120) * 5;
    const y = Math.round((next() - 0.5) * 120) * 5;
    const object = {
      id, kind, name: kind === "wmo" ? `World\\wmo\\Building${id % 7}.wmo` : NAMES[id % NAMES.length],
      x, y, z: Math.round(next() * 20), rotationX: 0, rotationY: 0, rotationZ: next() * 6, scale: 0.5 + next(),
    };
    if (kind === "wmo") {
      const half = 10 + next() * 60;
      object.bounds = { minX: x - half, minY: y - half, minZ: -5, maxX: x + half, maxY: y + half, maxZ: 40 };
    } else if (next() < 0.5) {
      object.interior = next() < 0.6;
    }
    if (kind === "m2" && next() < 0.4) object.admissionRadius = next() * 8;
    out.push(object);
  }
  return out;
}

function frustum(next) {
  const camera = new THREE.PerspectiveCamera(60 + next() * 30, 1.6, 0.5, 900);
  camera.position.set((next() - 0.5) * 200, 20 + next() * 40, (next() - 0.5) * 200);
  camera.lookAt((next() - 0.5) * 400, 0, (next() - 0.5) * 400);
  camera.updateMatrixWorld();
  const matrix = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return new THREE.Frustum().setFromProjectionMatrix(matrix).planes;
}

test("one pass picks what four passes picked, in the same order, on 200 seeded scenes", () => {
  let picked = 0;
  const buffers = [[], []];
  for (let seed = 1; seed <= 200; seed++) {
    const next = random(seed * 7919);
    const objects = placements(seed, 200 + Math.floor(next() * 1600));
    const candidates = environmentCandidatesInRange(objects, { x: (next() - 0.5) * 100, y: (next() - 0.5) * 100, z: 0 },
      [0.5, 0.75, 1, 1.25, 1.5][seed % 5]);
    const planes = seed % 11 === 0 ? [] : frustum(next);
    const spheres = new Map();
    const retained = seed % 3 === 0 ? (object) => {
      if (!spheres.has(object)) spheres.set(object, next() < 0.5 ? undefined : { x: object.x, y: 0, z: -object.y, radius: next() * 10 });
      return spheres.get(object);
    } : undefined;
    const padding = seed % 4 === 0 ? 1.5 : 0;
    const expected = selectEnvironmentAdmission(candidates, planes, retained, padding);
    const out = buffers[seed & 1];
    const actual = admitEnvironmentInto(candidates, planes, retained, padding, out);
    assert.strictEqual(actual, out, "written into the caller's array");
    assert.equal(actual.length, expected.length, `seed ${seed}`);
    for (let index = 0; index < expected.length; index++) {
      assert.strictEqual(actual[index], expected[index], `seed ${seed}: entry ${index}`);
    }
    picked += expected.length;
  }
  assert.ok(picked > 10000, `the scenes exercise the budgets (${picked} picks)`);
});

test("the reusable heap keeps what stableBoundedTopKWhere keeps, across resets", () => {
  const heap = new BoundedTopK();
  const next = random(42);
  for (let round = 0; round < 300; round++) {
    const k = Math.floor(next() * 40);
    const items = Array.from({ length: Math.floor(next() * 120) }, (_, index) => ({ index, score: Math.round(next() * 20) }));
    const accept = (item) => item.index % 3 !== 0;
    const expected = stableBoundedTopKWhere(items, accept, k, (item) => item.score);
    heap.reset(k);
    for (const item of items) if (accept(item)) heap.offer(item, item.score);
    const out = [];
    heap.drainInto(out);
    assert.deepEqual(out, expected, `round ${round}, k ${k}`);
  }
  heap.reset(0);
  heap.offer({}, Number.NaN);
  const none = [];
  heap.drainInto(none);
  assert.deepEqual(none, [], "K = 0 keeps nothing and never reads the score");
  heap.reset(2);
  assert.throws(() => heap.offer({}, Number.POSITIVE_INFINITY), RangeError);
});
}

// ── environment-byte-budget.test.mjs
{
const settle = async (turns = 6) => {
  for (let turn = 0; turn < turns; turn++) await new Promise((resolve) => setImmediate(resolve));
};

function legacyModel(vertexCount = 1) {
  const data = new ArrayBuffer(16 + vertexCount * 20);
  const bytes = new Uint8Array(data);
  const view = new DataView(data);
  bytes.set([0x57, 0x56, 0x4d, 0x31]);
  view.setUint32(4, vertexCount, true);
  return data;
}

/** `animationId` makes otherwise equal blocks distinct: identical sidecars share one decoded set. */
function oneKeyAnimation(animationId = 0) {
  const data = new ArrayBuffer(48);
  const bytes = new Uint8Array(data);
  const view = new DataView(data);
  bytes.set([0x57, 0x56, 0x41, 0x31]);
  view.setUint32(4, data.byteLength, true);
  view.setUint16(8, 1, true);
  view.setUint16(10, 1, true);
  view.setUint16(12, animationId, true);
  view.setUint32(16, 1_000, true);
  view.setUint32(20, 1, true);
  view.setUint32(28, 1, true);
  return data;
}

function wmoHeader() {
  const data = new ArrayBuffer(64);
  const bytes = new Uint8Array(data);
  const view = new DataView(data);
  bytes.set([0x57, 0x57, 0x4d, 0x31]);
  view.setUint32(4, 1, true);
  view.setUint32(16, data.byteLength, true);
  view.setFloat32(24, -1, true);
  view.setFloat32(28, -1, true);
  view.setFloat32(32, -1, true);
  view.setFloat32(36, 1, true);
  view.setFloat32(40, 1, true);
  view.setFloat32(44, 1, true);
  view.setUint32(52, 1, true);
  return data;
}

function wmoGroup(index = 0) {
  const data = new ArrayBuffer(40);
  const view = new DataView(data);
  view.setUint32(0, 1, true);
  view.setUint8(10, 2);
  view.setUint16(12, index, true);
  view.setFloat32(16, 3, true);
  return data;
}

function responseWithArrayBuffer(data, headers) {
  return {
    ok: true,
    status: 200,
    ...(headers ? { headers } : {}),
    arrayBuffer: async () => data,
  };
}

function pathOf(url) {
  return new URL(String(url)).searchParams.get("path");
}

test("decodedResidencyCost deduplicates typed backing stores and counts only ordinary-array numbers", () => {
  const backing = new ArrayBuffer(64);
  const root = {
    first: new Uint8Array(backing, 0, 8),
    second: new Float32Array(backing, 16, 4),
    values: [1, "2", Number.NaN, [3], { scalar: 4 }],
  };
  root.values.push(root);
  assert.deepEqual(decodedResidencyCost(root), {
    typedBackingBytes: 64,
    numericArrayElements: 3,
  });
});

test("EnvironmentClient exports conservative defaults, accepts legacy calls, and validates overrides", () => {
  assert.deepEqual({
    modelTyped: ENVIRONMENT_MODEL_TYPED_BACKING_BUDGET_BYTES,
    modelNumeric: ENVIRONMENT_MODEL_NUMERIC_ARRAY_BUDGET_ELEMENTS,
    animationTyped: ENVIRONMENT_ANIMATION_TYPED_BACKING_BUDGET_BYTES,
    modelEntryTyped: ENVIRONMENT_MODEL_ENTRY_TYPED_BACKING_LIMIT_BYTES,
    modelEntryNumeric: ENVIRONMENT_MODEL_ENTRY_NUMERIC_ARRAY_LIMIT_ELEMENTS,
    animationEntryTyped: ENVIRONMENT_ANIMATION_ENTRY_TYPED_BACKING_LIMIT_BYTES,
    visualResponse: VISUAL_MODEL_RESPONSE_LIMIT_BYTES,
    groupResponse: WMO_GROUP_RESPONSE_LIMIT_BYTES,
    animationResponse: WVA_ANIMATION_RESPONSE_LIMIT_BYTES,
    hullResponse: COLLISION_HULL_RESPONSE_LIMIT_BYTES,
  }, {
    modelTyped: 128 * 1024 * 1024, // 25.10 (perf): Dalaran's footprint
    modelNumeric: 8_000_000,
    animationTyped: 64 * 1024 * 1024,
    modelEntryTyped: 32 * 1024 * 1024,
    modelEntryNumeric: 4_000_000,
    animationEntryTyped: 24 * 1024 * 1024,
    visualResponse: 4 * 1024 * 1024,
    groupResponse: 2 * 1024 * 1024,
    animationResponse: 16 * 1024 * 1024,
    hullResponse: 16 * 1024 * 1024,
  });
  assert.doesNotThrow(() => new EnvironmentClient("ws://example.test/world", Date.now, 2, 3, 4));
  for (const value of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(
      () => new EnvironmentClient("ws://example.test/world", Date.now, 2, 3, 4, { modelTypedBackingBytes: value }),
      RangeError,
    );
  }
});

test("aggregate model LRU plateaus by exact numeric elements and refetches an evicted identity", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url) => {
    requests.push(pathOf(url));
    return responseWithArrayBuffer(legacyModel());
  };
  try {
    const client = new EnvironmentClient("ws://example.test/world", Date.now, 64, 10, 10, {
      modelNumericArrayElements: 6,
      modelEntryNumericArrayElements: 100,
    });
    client.model("A.m2", "critical");
    await settle();
    client.model("B.m2", "critical");
    await settle();
    assert.deepEqual({
      resident: client.stats.residentModels,
      numeric: client.stats.modelDecodedNumericArrayElements,
      overflow: client.stats.modelDecodedNumericArrayOverflowElements,
    }, { resident: 1, numeric: 5, overflow: 0 });
    client.model("A.m2", "critical");
    await settle();
    assert.equal(requests.filter((path) => path === "A.m2").length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("active model pins publish exact overflow and converge below budget after footprint change", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => responseWithArrayBuffer(legacyModel());
  try {
    const client = new EnvironmentClient("ws://example.test/world", Date.now, 64, 10, 10, {
      modelNumericArrayElements: 6,
      modelEntryNumericArrayElements: 100,
    });
    client.beginResourceFrame();
    client.model("A.m2", "critical");
    client.model("B.m2", "critical");
    client.endResourceFrame();
    await settle();
    assert.deepEqual({
      numeric: client.stats.modelDecodedNumericArrayElements,
      overflow: client.stats.modelDecodedNumericArrayOverflowElements,
    }, { numeric: 10, overflow: 4 });
    client.beginResourceFrame();
    client.endResourceFrame();
    assert.deepEqual({
      resident: client.stats.residentModels,
      numeric: client.stats.modelDecodedNumericArrayElements,
      overflow: client.stats.modelDecodedNumericArrayOverflowElements,
    }, { resident: 1, numeric: 5, overflow: 0 });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("model and animation aggregate budgets evict independently", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => String(url).includes("/visual/animations")
    ? responseWithArrayBuffer(oneKeyAnimation(pathOf(url) === "A.m2" ? 1 : 2))
    : responseWithArrayBuffer(legacyModel());
  try {
    const client = new EnvironmentClient("ws://example.test/world", Date.now, 64, 10, 10, {
      modelNumericArrayElements: 6,
      modelEntryNumericArrayElements: 100,
      animationTypedBackingBytes: 20,
      animationEntryTypedBackingBytes: 100,
    });
    client.model("A.m2", "critical");
    client.model("B.m2", "critical");
    client.animations("A.m2", 1, "critical");
    client.animations("B.m2", 1, "critical");
    await settle();
    assert.deepEqual({
      models: client.stats.residentModels,
      modelNumeric: client.stats.modelDecodedNumericArrayElements,
      animations: client.stats.residentAnimations,
      animationTyped: client.stats.animationDecodedTypedBackingBytes,
    }, { models: 1, modelNumeric: 5, animations: 1, animationTyped: 16 });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("hard decoded entry limits are terminal for the exact model and animation identities", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url) => {
    requests.push(String(url));
    return String(url).includes("/visual/animations")
      ? responseWithArrayBuffer(oneKeyAnimation())
      : responseWithArrayBuffer(legacyModel());
  };
  try {
    const client = new EnvironmentClient("ws://example.test/world", Date.now, 64, 10, 10, {
      modelEntryNumericArrayElements: 4,
      animationEntryTypedBackingBytes: 15,
    });
    client.model("TooNumeric.m2", "critical");
    client.animations("TooTyped.m2", 1, "critical");
    await settle();
    assert.deepEqual({
      failedModels: client.stats.failedModels,
      missingModels: client.stats.knownMissingModels,
      failedAnimations: client.stats.failedAnimations,
    }, { failedModels: 1, missingModels: 0, failedAnimations: 1 });
    client.model("TooNumeric.m2", "critical");
    client.animations("TooTyped.m2", 1, "critical");
    await settle();
    assert.equal(requests.filter((url) => url.includes("TooNumeric.m2")).length, 1);
    assert.equal(requests.filter((url) => url.includes("TooTyped.m2")).length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("bounded responses reject declared, streamed, and arrayBuffer-fallback overflow without retries", async () => {
  const originalFetch = globalThis.fetch;
  const requests = new Map();
  let declaredCanceled = false;
  let streamCanceled = false;
  globalThis.fetch = async (url) => {
    const name = pathOf(url);
    requests.set(name, (requests.get(name) ?? 0) + 1);
    if (name === "Declared.m2") {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-length": "33" }),
        body: { cancel: async () => { declaredCanceled = true; } },
        arrayBuffer: async () => { throw new Error("must not allocate declared overflow"); },
      };
    }
    if (name === "Streamed.m2") {
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(20));
          controller.enqueue(new Uint8Array(20));
        },
        cancel() { streamCanceled = true; },
      }));
    }
    return responseWithArrayBuffer(new ArrayBuffer(33));
  };
  try {
    const client = new EnvironmentClient("ws://example.test/world", Date.now, 64, 10, 10, {
      visualModelResponseBytes: 32,
      animationResponseBytes: 32,
    });
    client.model("Declared.m2", "critical");
    client.model("Fallback.m2", "critical");
    client.animations("Streamed.m2", 1, "critical");
    await settle();
    assert.equal(declaredCanceled, true);
    assert.equal(streamCanceled, true);
    assert.deepEqual({ failedModels: client.stats.failedModels, failedAnimations: client.stats.failedAnimations }, {
      failedModels: 2,
      failedAnimations: 1,
    });
    client.model("Declared.m2", "critical");
    client.model("Fallback.m2", "critical");
    client.animations("Streamed.m2", 1, "critical");
    await settle();
    assert.deepEqual(Object.fromEntries(requests), {
      "Declared.m2": 1,
      "Fallback.m2": 1,
      "Streamed.m2": 1,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("collision-hull and WMO-group routes enforce their independent response limits", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url) => {
    const address = new URL(String(url));
    requests.push(String(url));
    if (address.pathname.includes("/environment/model/")) {
      return responseWithArrayBuffer(new ArrayBuffer(33));
    }
    if (address.searchParams.has("group")) return responseWithArrayBuffer(wmoGroup());
    if (address.searchParams.get("path") === "Hull.m2") return new Response(null, { status: 404 });
    return responseWithArrayBuffer(wmoHeader());
  };
  try {
    const client = new EnvironmentClient("ws://example.test/world", Date.now, 64, 10, 10, {
      collisionHullResponseBytes: 32,
      modelGroupResponseBytes: 39,
      modelEntryTypedBackingBytes: 1_000,
      modelEntryNumericArrayElements: 1_000,
    });
    client.model("Hull.m2", "critical");
    client.model("Group.wmo", "critical");
    await settle();
    client.requestModelGroups("Group.wmo", [0]);
    await settle();
    assert.deepEqual({ failedModels: client.stats.failedModels, failedGroups: client.stats.failedGroups }, {
      failedModels: 1,
      failedGroups: 1,
    });
    client.model("Hull.m2", "critical");
    client.requestModelGroups("Group.wmo", [0]);
    await settle();
    assert.equal(requests.filter((url) => pathOf(url) === "Hull.m2").length, 1);
    assert.equal(requests.filter((url) => new URL(url).pathname.includes("/environment/model/")).length, 1);
    assert.equal(requests.filter((url) => new URL(url).searchParams.has("group")).length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("WMO group growth updates totals, evicts inactive parents, and terminally rejects hard overflow", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url) => {
    const address = new URL(String(url));
    requests.push(String(url));
    return responseWithArrayBuffer(address.searchParams.has("group") ? wmoGroup() : wmoHeader());
  };
  try {
    const client = new EnvironmentClient("ws://example.test/world", Date.now, 64, 10, 10, {
      modelTypedBackingBytes: 30,
      modelEntryTypedBackingBytes: 1_000,
      modelEntryNumericArrayElements: 1_000,
    });
    client.model("A.wmo", "critical");
    client.model("B.wmo", "critical");
    await settle();
    client.requestModelGroups("A.wmo", [0]);
    await settle();
    assert.equal(client.stats.modelDecodedTypedBackingBytes, 24);
    client.requestModelGroups("B.wmo", [0]);
    await settle();
    assert.deepEqual({ resident: client.stats.residentModels, typed: client.stats.modelDecodedTypedBackingBytes }, {
      resident: 1,
      typed: 24,
    });
    client.model("A.wmo", "critical");
    await settle();
    assert.equal(requests.filter((url) => pathOf(url) === "A.wmo" && !new URL(url).searchParams.has("group")).length, 2);

    const hard = new EnvironmentClient("ws://example.test/world", Date.now, 64, 10, 10, {
      modelEntryTypedBackingBytes: 20,
      modelEntryNumericArrayElements: 1_000,
    });
    hard.model("Hard.wmo", "critical");
    await settle();
    hard.requestModelGroups("Hard.wmo", [0]);
    await settle();
    assert.equal(hard.stats.failedGroups, 1);
    assert.equal(hard.model("Hard.wmo")?.wmo?.groups[0]?.mesh, undefined);
    const before = requests.filter((url) => pathOf(url) === "Hard.wmo" && new URL(url).searchParams.has("group")).length;
    hard.requestModelGroups("Hard.wmo", [0]);
    await settle();
    assert.equal(requests.filter((url) => pathOf(url) === "Hard.wmo" && new URL(url).searchParams.has("group")).length, before);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("late group completion for an evicted parent never changes current cache totals", async () => {
  const originalFetch = globalThis.fetch;
  let releaseGroup;
  globalThis.fetch = async (url) => {
    const address = new URL(String(url));
    if (address.searchParams.has("group")) {
      return new Promise((resolve) => { releaseGroup = resolve; });
    }
    return responseWithArrayBuffer(wmoHeader());
  };
  try {
    const client = new EnvironmentClient("ws://example.test/world", Date.now, 64, 1, 10, {
      modelEntryTypedBackingBytes: 1_000,
      modelEntryNumericArrayElements: 1_000,
    });
    client.model("Old.wmo", "critical");
    await settle();
    client.requestModelGroups("Old.wmo", [0]);
    await settle(2);
    client.model("Current.wmo", "critical");
    await settle();
    assert.equal(client.stats.modelDecodedTypedBackingBytes, 0);
    releaseGroup(responseWithArrayBuffer(wmoGroup()));
    await settle();
    assert.deepEqual({ resident: client.stats.residentModels, typed: client.stats.modelDecodedTypedBackingBytes }, {
      resident: 1,
      typed: 0,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("dispose clears decoded ownership totals without mutating returned payloads", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => String(url).includes("/visual/animations")
    ? responseWithArrayBuffer(oneKeyAnimation())
    : responseWithArrayBuffer(legacyModel());
  try {
    const client = new EnvironmentClient("ws://example.test/world");
    client.model("Owned.m2", "critical");
    client.animations("Owned.m2", 1, "critical");
    await settle();
    const model = client.model("Owned.m2");
    const animations = client.animations("Owned.m2", 1);
    client.dispose();
    assert.deepEqual({
      modelTyped: client.stats.modelDecodedTypedBackingBytes,
      modelNumeric: client.stats.modelDecodedNumericArrayElements,
      animationTyped: client.stats.animationDecodedTypedBackingBytes,
      animationNumeric: client.stats.animationDecodedNumericArrayElements,
    }, { modelTyped: 0, modelNumeric: 0, animationTyped: 0, animationNumeric: 0 });
    assert.equal(model?.vertices.length, 3);
    assert.equal(animations?.[0]?.channels[0]?.values.length, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
}

// ── environment-rank-in-range.test.mjs
{
// P2-04b: the fused reselection pass gives exactly what the two reference passes give — the same
// placements, distances, leashes and order — and a candidate is the very record of its resident.

function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const NAMES = ["World\\Props\\Rock.m2", "World\\Trees\\Pine.m2", "World\\Azeroth\\Elwynn\\Bush.m2", "World\\Wmo\\Castle.wmo"];

function world(seed) {
  const next = random(seed);
  const objects = [];
  for (let index = 0, count = 50 + Math.floor(next() * 400); index < count; index++) {
    const kind = next() < 0.1 ? "wmo" : "m2";
    const x = (next() - 0.5) * 1800, y = (next() - 0.5) * 1800;
    const object = {
      id: index, kind, name: kind === "wmo" ? NAMES[3] : NAMES[Math.floor(next() * 3)],
      x, y, z: 0, rotationX: 0, rotationY: 0, rotationZ: 0, scale: 0.3 + next() * 3,
    };
    if (kind === "m2" && next() < 0.6) object.admissionRadius = next() < 0.05 ? Number.NaN : next() * 12;
    if (kind === "wmo" && next() < 0.7) {
      const half = 5 + next() * 120;
      object.bounds = { minX: x - half, maxX: x + half, minY: y - half, maxY: y + half, minZ: -10, maxZ: 40 };
    }
    if (kind === "m2" && next() < 0.08) object.interior = true;
    if (next() < 0.02) object.x = Number.NaN;
    objects.push(object);
  }
  // Placements exactly on a leash and on the resident edge: `<`, not `<=`, on both.
  objects.push({ id: "edge", kind: "m2", name: NAMES[0], x: 400, y: 0, z: 0, rotationX: 0, rotationY: 0, rotationZ: 0, scale: 1 });
  objects.push({ id: "band", kind: "m2", name: NAMES[0], x: 400 + ENVIRONMENT_RESIDENT_HYSTERESIS, y: 0, z: 0,
    rotationX: 0, rotationY: 0, rotationZ: 0, scale: 1 });
  return objects;
}

test("the fused pass equals the two reference passes on 300 random worlds and every detail step", () => {
  let candidatesSeen = 0, bandSeen = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const next = random(seed * 31);
    const objects = world(seed);
    const player = seed % 3 === 0 ? { x: 0, y: 0 } : { x: (next() - 0.5) * 600, y: (next() - 0.5) * 600 };
    const detail = [0.5, 0.75, 1, 1.25, 1.5][seed % 5];
    const fused = environmentRankInRange(objects, player, detail);
    assert.deepEqual(fused.candidates, environmentCandidatesInRange(objects, player, detail), `seed ${seed}: candidates`);
    assert.deepEqual(fused.residents, environmentResidentsInRange(objects, player, detail), `seed ${seed}: residents`);
    // A candidate is the resident's own record, in the residents' relative order.
    let at = 0;
    for (const candidate of fused.candidates) {
      while (at < fused.residents.length && fused.residents[at] !== candidate) at++;
      assert.ok(at < fused.residents.length, `seed ${seed}: candidate ${candidate.object.id} is a resident record, in order`);
    }
    candidatesSeen += fused.candidates.length;
    bandSeen += fused.residents.length - fused.candidates.length;
  }
  assert.ok(candidatesSeen > 1000 && bandSeen > 300, `both bands occur (${candidatesSeen} candidates, ${bandSeen} in the resident band)`);
});

test("leash edges: on the leash is a resident only, on the resident edge is neither", () => {
  const objects = world(7).filter((object) => object.id === "edge" || object.id === "band");
  const fused = environmentRankInRange(objects, { x: 0, y: 0 });
  assert.deepEqual(fused.candidates.map((entry) => entry.object.id), []);
  assert.deepEqual(fused.residents.map((entry) => entry.object.id), ["edge"]);
});
}

// ── environment-request-budget.test.mjs
{
test("10.21 (c): the shared environment budget admits four, a critical request one more", () => {
  assert.equal(ENVIRONMENT_REQUEST_LIMIT, 4);
  assert.equal(ENVIRONMENT_REQUEST_CRITICAL_SPARE, 1);
  const released = [];
  const budget = new EnvironmentRequestBudget(4, (kind) => released.push(kind));
  const slots = [
    budget.tryAcquire("model", "normal"),
    budget.tryAcquire("group", "normal"),
    budget.tryAcquire("animation", "background"),
    budget.tryAcquire("model", "background"),
  ];
  assert.ok(slots.every((slot) => typeof slot === "function"));
  assert.equal(budget.active, 4);
  assert.equal(budget.tryAcquire("model", "normal"), undefined, "a fifth normal request waits");
  assert.equal(budget.tryAcquire("group", "background"), undefined);
  const spare = budget.tryAcquire("animation", "critical");
  assert.equal(typeof spare, "function", "a fifth critical request takes the spare slot");
  assert.equal(budget.tryAcquire("model", "critical"), undefined, "only one spare slot");
  assert.equal(budget.active, 5);
  assert.equal(budget.peak, 5);

  slots[1]();
  assert.deepEqual(released, ["group"], "releasing names the lane that gave the slot back");
  slots[1]();
  assert.equal(budget.active, 4, "a second release of the same slot is a no-op");
  assert.deepEqual(released, ["group"]);
  assert.equal(budget.tryAcquire("model", "normal"), undefined, "the spare is still held, so 4 + 1 stays full for normal work");
  spare();
  const next = budget.tryAcquire("model", "normal");
  assert.equal(typeof next, "function", "a released slot admits the next normal request");
  assert.equal(budget.admits("normal"), false);
  assert.equal(budget.admits("critical"), true);
});

test("10.21 (c): never more than the limit plus one critical, whatever the order", () => {
  const budget = new EnvironmentRequestBudget();
  const held = [];
  let max = 0;
  const priorities = ["background", "normal", "critical"];
  const kinds = ["model", "group", "animation"];
  // A fixed pseudo-random walk of acquires and releases.
  let seed = 7;
  const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let step = 0; step < 5_000; step++) {
    if (held.length > 0 && random() < 0.45) {
      held.splice(Math.floor(random() * held.length), 1)[0]();
    } else {
      const slot = budget.tryAcquire(kinds[step % 3], priorities[Math.floor(random() * 3)]);
      if (slot) held.push(slot);
    }
    max = Math.max(max, budget.active);
    assert.equal(budget.active, held.length);
  }
  assert.equal(max, ENVIRONMENT_REQUEST_LIMIT + ENVIRONMENT_REQUEST_CRITICAL_SPARE);
  assert.equal(budget.peak, max);
});

test("10.21 (c): scenery asks Chromium for a low fetch priority, everything else keeps the default", () => {
  assert.equal(environmentFetchPriority("background"), "low");
  assert.equal(environmentFetchPriority("normal"), undefined);
  assert.equal(environmentFetchPriority("critical"), undefined);
});
}

// ── environment-visibility-admission.test.mjs
{
function bounds(minX, minY, minZ, maxX, maxY, maxZ) {
  return { minX, minY, minZ, maxX, maxY, maxZ };
}

function placement(id, x, y, options = {}) {
  return {
    id,
    kind: options.kind ?? "m2",
    name: options.name ?? `World\\Environment\\${id}.m2`,
    x,
    y,
    z: options.z ?? 0,
    rotationX: 0,
    rotationY: 0,
    rotationZ: 0,
    scale: 1,
    ...(options.interior === undefined ? {} : { interior: options.interior }),
    ...(options.bounds === undefined ? {} : { bounds: options.bounds }),
    ...options.extra,
  };
}

function plane(normal, constant) {
  return new THREE.Plane(new THREE.Vector3(...normal), constant);
}

/** Six planes for a scene-space axis-aligned box. Plane distances are non-negative inside. */
function sceneBoxPlanes(center, radius) {
  return [
    plane([1, 0, 0], -(center.x - radius)),
    plane([-1, 0, 0], center.x + radius),
    plane([0, 1, 0], -(center.y - radius)),
    plane([0, -1, 0], center.y + radius),
    plane([0, 0, 1], -(center.z - radius)),
    plane([0, 0, -1], center.z + radius),
  ];
}

function objectOf(entry) {
  return entry?.object ?? entry?.value ?? entry;
}

function entriesOf(selection) {
  if (Array.isArray(selection)) return selection;
  if (Array.isArray(selection?.admitted)) return selection.admitted;
  if (Array.isArray(selection?.selected)) return selection.selected;
  throw new TypeError("selectEnvironmentAdmission must return admitted entries");
}

function ids(entries) {
  return entries.map((entry) => objectOf(entry).id);
}

function distanceOf(entry, player) {
  return entry?.distance ?? placementDistance(objectOf(entry), player);
}

// 13.09 (09.12, lane admission): the environment pass is read member by member (`rendererMember`), never as a slice
// from one member's declaration to a comment that happened to follow the next three; rules are asked of functions.

test("environment admission exports bounded hidden budgets and preserves strict leashes", () => {
  assert.equal(ENVIRONMENT_WARM_EXTERIOR_BUDGET, 960);
  assert.equal(ENVIRONMENT_WARM_INTERIOR_BUDGET, 1080);

  const player = { x: 0, y: 0 };
  const objects = [
    placement("exterior-inside", ENVIRONMENT_RANGE - 0.001, 0),
    placement("exterior-boundary", ENVIRONMENT_RANGE, 0),
    placement("interior-inside", 59.999, 0, { interior: true }),
    placement("interior-boundary", 60, 0, { interior: true }),
    placement("negative-inside", -ENVIRONMENT_RANGE + 0.001, 0),
    placement("negative-boundary", -ENVIRONMENT_RANGE, 0),
  ];

  const candidates = environmentCandidatesInRange(objects, player);
  assert.deepEqual(ids(candidates), [
    "exterior-inside",
    "interior-inside",
    "negative-inside",
  ], "the outer and interior leashes are strict (<), including negative coordinates");
});

test("static frustum admission uses wire AABB, scene mapping, and fail-open categories", () => {
  const rejectAll = [plane([1, 0, 0], -100)];

  const valid = placement("valid", 0, 0, {
    z: 0,
    bounds: bounds(-1, -1, -1, 1, 1, 1),
  });
  const inverted = placement("inverted", 0, 0, {
    bounds: bounds(2, -1, -1, 1, 1, 1),
  });
  const malformed = placement("malformed", 0, 0, {
    bounds: { minX: 0, minY: 0, minZ: 0, maxX: Number.NaN, maxY: 1, maxZ: 1 },
  });
  const missing = placement("missing", 0, 0);

  assert.equal(environmentObjectVisibleInFrustum(valid, rejectAll), false);
  assert.equal(environmentObjectVisibleInFrustum(inverted, rejectAll), true);
  assert.equal(environmentObjectVisibleInFrustum(malformed, rejectAll), true);
  assert.equal(environmentObjectVisibleInFrustum(missing, rejectAll), true);
  assert.equal(environmentObjectVisibleInFrustum(valid, [
    ...rejectAll,
    { normal: { x: Number.NaN, y: 0, z: 0 }, constant: 0 },
  ]), true, "a malformed later plane makes the complete classification fail open");

  // ADT/WVM world (x, y, z) is rendered as scene (x, z, -y), not scene (x, y, z).
  const mapped = placement("mapped", 10, 20, {
    z: 30,
    bounds: bounds(9, 19, 29, 11, 21, 31),
  });
  assert.equal(
    environmentObjectVisibleInFrustum(mapped, sceneBoxPlanes({ x: 10, y: 30, z: -20 }, 4)),
    true,
  );
  assert.equal(
    environmentObjectVisibleInFrustum(mapped, sceneBoxPlanes({ x: 10, y: 30, z: 20 }, 0.25)),
    false,
    "the negated world y axis is observable at the frustum boundary",
  );

  // No static bounds is a conservative case. A retained sphere can refine it, but only when the
  // caller supplies a valid static sphere; missing/malformed spheres remain fail-open.
  const retained = placement("retained-sphere", 0, 0);
  const sphereOutside = { x: 100, y: 0, z: 0, radius: 1 };
  const sphereInside = { x: 0, y: 0, z: 0, radius: 1 };
  // The accepted half-space is x <= 10, so the retained sphere at x=100 is wholly outside.
  const sphereReject = [plane([-1, 0, 0], 10)];
  assert.equal(environmentObjectVisibleInFrustum(retained, sphereReject, 1, sphereOutside), false);
  assert.equal(environmentObjectVisibleInFrustum(retained, sphereReject, 1, sphereInside), true);
  assert.equal(environmentObjectVisibleInFrustum(retained, sphereReject, 1, undefined), true);
  assert.equal(
    environmentObjectVisibleInFrustum(retained, sphereReject, 1, { x: Number.NaN, y: 0, z: 0, radius: 1 }),
    true,
  );

  // Model categories are deliberately absent from the wire object. The renderer decides whether
  // a retained model is static enough to supply a sphere; this pure predicate never performs that
  // resource inspection itself.
  assert.equal("animated" in retained, false);
  assert.equal("particleEmitters" in retained, false);
  assert.equal("composite" in retained, false);
});

test("large outdoor WMO shells hold a far leash on their own quota", () => {
  const player = { x: 0, y: 0 };
  // Wire box 90×90×30: diagonal ~131 yards, earning the far leash.
  const castle = placement("castle", 500, 0, {
    kind: "wmo",
    bounds: bounds(455, -45, 0, 545, 45, 30),
  });
  assert.equal(environmentBoundsDiagonal(castle.bounds), Math.hypot(90, 90, 30));
  assert.equal(environmentFarEligible(castle), true);
  assert.equal(ENVIRONMENT_FAR_RANGE, 750);

  // Same box on an M2, an interior, a small WMO and a malformed box: all stay near.
  const m2 = placement("m2-big-box", 500, 0, { bounds: bounds(460, -40, 0, 540, 40, 30) });
  const interior = placement("hall-inside", 500, 0, {
    kind: "wmo", interior: true, bounds: bounds(460, -40, 0, 540, 40, 30),
  });
  const hut = placement("hut", 500, 0, { kind: "wmo", bounds: bounds(495, -5, 0, 505, 5, 4) });
  const broken = placement("broken", 500, 0, {
    kind: "wmo", bounds: { minX: 10, minY: 0, minZ: 0, maxX: 0, maxY: 1, maxZ: 1 },
  });
  for (const object of [m2, interior, hut, broken]) {
    assert.equal(environmentFarEligible(object), false, `${object.id} stays on the near leash`);
  }
  assert.equal(environmentBoundsDiagonal(undefined), undefined);
  assert.equal(environmentBoundsDiagonal(broken.bounds), undefined);

  // The near budget is fully spent on clutter, yet the castle is still admitted — and the
  // far-range rock, which earns no leash, is not even a candidate.
  const clutter = Array.from({ length: 320 }, (_, index) => placement(`clutter-${index}`, 10, 0));
  const rock = placement("rock", 500, 0);
  const candidates = environmentCandidatesInRange([...clutter, castle, rock], player);
  assert.ok(candidates.some((entry) => entry.object.id === "castle"));
  assert.ok(!candidates.some((entry) => entry.object.id === "rock"));
  const admitted = entriesOf(selectEnvironmentAdmission(candidates, []));
  assert.equal(admitted.filter((entry) => objectOf(entry).id.startsWith("clutter-")).length, 320);
  assert.ok(ids(admitted).includes("castle"), "the far castle wins its own quota, not the near one");

  // A far castle beyond even the far leash stays out.
  const tooFar = placement("too-far", 800, 0, {
    kind: "wmo",
    bounds: bounds(760, -40, 0, 840, 40, 30),
  });
  assert.ok(!environmentCandidatesInRange([tooFar], player).length);
});

test("vegetation holds a longer leash and grows in instead of popping", () => {
  const player = { x: 0, y: 0 };
  assert.equal(ENVIRONMENT_VEGETATION_RANGE, 600);
  const pine = (id, x, extra = {}) => placement(id, x, 0, {
    name: "World\\Trees\\Pine01.m2", ...extra,
  });
  assert.equal(environmentVegetation(pine("a", 10)), true);
  assert.equal(environmentVegetation(placement("house", 10)), false);
  assert.equal(environmentVegetation(pine("b", 10, { interior: true })), false,
    "indoor vegetation is a room prop, not a tree on a hill");

  // Candidates: a pine at 500 yards is in, a rock at 500 is out, a pine at 650 is out.
  const candidates = environmentCandidatesInRange(
    [pine("pine-far", 500), placement("rock", 500, 0), pine("pine-too-far", 650)], player);
  assert.deepEqual(ids(candidates), ["pine-far"]);

  // The near budget is fully spent on clutter, yet the far pine is still admitted on the far
  // quota — the same quota the castles use, nearest-first among themselves.
  const clutter = Array.from({ length: 320 }, (_, index) => placement(`vclutter-${index}`, 10, 0));
  const admitted = entriesOf(selectEnvironmentAdmission(
    environmentCandidatesInRange([...clutter, pine("pine-far", 500)], player), []));
  assert.equal(admitted.filter((entry) => objectOf(entry).id.startsWith("vclutter-")).length, 320);
  assert.ok(ids(admitted).includes("pine-far"));

  // Grow-in math: from a quarter, ease-out cubic, settled and clamped.
  assert.equal(vegetationGrowthScale(100, 100), 0.25);
  assert.equal(vegetationGrowthScale(100, 130), 1);
  assert.equal(vegetationGrowthScale(100, 200), 1, "a hidden tree settles while dormant");
  assert.equal(vegetationGrowthScale(100, 115), 0.25 + 0.75 * (1 - 0.5 ** 3));
  // Explicit spans: far first sights grow slow and subtle, near ones only soften the edge.
  assert.equal(vegetationGrowthScale(0, 45, 45), 1);
  assert.ok(vegetationGrowthScale(0, 22, 45) < vegetationGrowthScale(0, 22, 12),
    "the far curve lags the near one mid-growth");
  assert.equal(vegetationGrowthScale(0, 12, 12), 1);
  assert.equal(vegetationGrowthScale(0, 5, 0), vegetationGrowthScale(0, 5),
    "a bogus span falls back to the default window");
  let previous = 0;
  for (let serial = 100; serial <= 130; serial++) {
    const scale = vegetationGrowthScale(100, serial);
    assert.ok(scale >= previous, "growth never shrinks");
    previous = scale;
  }
});

test("the renderer grows admitted vegetation and freezes it settled", async () => {
  // 13.09 (09.12): the start of a grow-in is pinned in `#updateEnvironment` by the terms of its condition and the
  // statements it writes; the growth pass itself runs from `#updateVegetationGrowth`'s own code below.
  const update = await rendererMember("#updateEnvironment");
  const growing = conditionTerms(assignedExpression(update, "const growing"));
  for (const term of ["environmentVegetation(object)", "rendered.skinned === undefined"]) {
    assert.ok(growing.includes(term), `only unrigged vegetation grows; sails keep their live matrices (${term})`);
  }
  for (const term of ["rendered.actual", "rendered.visual !== undefined", "!everVisible", "!suppressGrowth"]) {
    assert.ok(growing.includes(term), `loading cones appear as they always have; only real first sights ease in (${term})`);
  }
  assert.equal(assignedExpression(update, "rendered.growthStartedAt"), "this.#submissionSerial",
    "growth is clocked in submitted frames, so hitches do not fast-forward it");
  assert.deepEqual(callArguments(update, "node.scale.setScalar"), ["object.scale * VEGETATION_GROWTH_FROM"],
    "growth multiplies the placement scale rather than replacing it");
  assert.equal(assignedExpression(update, "node.matrixAutoUpdate"), "!growing",
    "a growing subtree stays live: freezing it would pin the first scale until the settle pop");
  assertGuard(update, "this.#assignEnvironmentInstance(", ["!growing"], "a mid-growth matrix never becomes instance state");
  assert.ok(update.includes("this.#updateVegetationGrowth(client)"), "the growth pass runs inside the environment update");
  assertOrder(update, ["const everVisible = rendered?.everVisible;", "this.#disposeEnvironment(rendered)"],
    "a seen placement is remembered across a rebuild so frustum re-entry reads whole at once");

  const Harness = await methodHarness(await rendererSource(), "WorldRenderer3D", ["#updateVegetationGrowth"], {
    VEGETATION_GROWTH_FRAMES: 30, vegetationGrowthScale,
  });
  const h = withInertFields(new Harness());
  const node = new THREE.Group();
  const leaf = new THREE.Mesh();
  node.add(leaf);
  const tree = { scale: 2, name: "World\\Trees\\Pine01.m2" };
  const rendered = { node, source: tree, admitted: true, growthStartedAt: 100, growthTotal: 30 };
  const spheres = new Map();
  let sphereTakenAt;
  Object.assign(h, {
    growingVegetation: 1, environment: new Map([[1, rendered]]), submissionSerial: 115, instancesDirty: false,
    environmentVisibilitySpheres: spheres,
    environmentVisibilitySphere(measured) {
      sphereTakenAt = measured.node.matrixWorld.elements[0];
      return { x: 0, y: 0, z: 0, radius: 9 };
    },
  });
  h.updateVegetationGrowth(undefined);
  assert.ok(Math.abs(node.matrix.elements[0] - 2 * vegetationGrowthScale(100, 115, 30)) < 1e-12,
    "same-frame readers see the stepped scale, not last render's");
  assert.equal(rendered.growthStartedAt, 100);
  assert.equal(h.instancesDirty, false);
  rendered.admitted = false;
  h.submissionSerial = 200;
  h.updateVegetationGrowth(undefined);
  assert.equal(rendered.growthStartedAt, 100, "a hidden tree does not settle while it is not admitted");
  rendered.admitted = true;
  h.updateVegetationGrowth(undefined);
  assert.equal(node.scale.x, 2, "a settled tree is restored to exactly its authored scale");
  assert.equal(leaf.matrixAutoUpdate, false, "settling re-freezes the subtree like any other placement");
  assert.equal(leaf.matrixWorldAutoUpdate, false);
  assert.equal(rendered.growthStartedAt, undefined, "a settled tree costs no per-frame work afterwards");
  assert.equal(h.growingVegetation, 0);
  assert.equal(h.instancesDirty, true, "and it joins the instances it waited out of");
  // 06.11 (7.58): the culling sphere was taken at a quarter size and kept; a grown tree's crown left it.
  assert.equal(sphereTakenAt, 2, "a settled tree's admission sphere is taken again after the full-size matrix is composed");
  assert.equal(rendered.visibilitySphere.radius, 9);
  assert.equal(spheres.get(tree), rendered.visibilitySphere, "and kept for warm re-entry");
  rendered.growthStartedAt = 300;
  h.updateVegetationGrowth(undefined);
  assert.equal(rendered.growthStartedAt, 300, "the growth scan is skipped until a grow-in starts");
});

test("frustum visibility is applied before independent quotas and all-visible ties match legacy selection", () => {
  const player = { x: 0, y: 0 };
  const hiddenNear = placement("hidden-near", 1, 0, {
    z: 1_000,
    bounds: bounds(0, -1, 999, 2, 1, 1_001),
  });
  const visibleFar = placement("visible-far", 200, 0, {
    bounds: bounds(199, -1, -1, 201, 1, 1),
  });
  // Keep the far horizontal object while rejecting the nearest object far above the camera.
  const visibilityPlanes = [plane([0, -1, 0], 50)];
  const admission = entriesOf(selectEnvironmentAdmission(
    environmentCandidatesInRange([hiddenNear, visibleFar], player),
    visibilityPlanes,
  ));
  assert.deepEqual(ids(admission), ["visible-far"], "a hidden nearest placement cannot spend a quota slot");

  // Equal-distance point placements force the selector to prove stable source-ordinal tie order,
  // independently for the exterior scenery and interior 360 quotas.
  const exterior = Array.from({ length: ENVIRONMENT_SCENERY_BUDGET + 5 }, (_, index) => placement(
    `exterior-${index}`,
    index % 2 === 0 ? 12 : -12,
    0,
  ));
  const interior = Array.from({ length: 365 }, (_, index) => placement(
    `interior-${index}`,
    index % 2 === 0 ? 12 : -12,
    0,
    { interior: true },
  ));
  const all = [...exterior, ...interior];
  const allVisible = sceneBoxPlanes({ x: 0, y: 0, z: 0 }, 1_000);
  const candidates = environmentCandidatesInRange(all, player);
  const actual = entriesOf(selectEnvironmentAdmission(candidates, allVisible));
  const expected = selectEnvironment(all, player);

  assert.equal(actual.length, expected.length);
  assert.deepEqual(ids(actual), expected.map(({ object }) => object.id));
  for (let index = 0; index < actual.length; index++) {
    assert.equal(objectOf(actual[index]), expected[index].object, `identity at stable ordinal ${index}`);
    assert.equal(distanceOf(actual[index], player), expected[index].distance, `distance at ${index}`);
  }
  assert.deepEqual(ids(actual.slice(0, ENVIRONMENT_SCENERY_BUDGET)),
    exterior.slice(0, ENVIRONMENT_SCENERY_BUDGET).map(({ id }) => id));
  assert.deepEqual(ids(actual.slice(ENVIRONMENT_SCENERY_BUDGET)), interior.slice(0, 360).map(({ id }) => id));
});

test("environment update admits candidates before resource lookup and keeps warm residents separate from disposal", async () => {
  // 13.09 (09.12): by member, order and argument position; the retained sphere and the admission state change run
  // from their own code. (The old slice ran from `#updateEnvironment` into the members that follow it, and its
  // `selectEnvironmentAdmission(` anchor was not in the pass at all, so three order checks compared against -1.)
  const update = await rendererMember("#updateEnvironment");
  // P2-04c: the update pass admits through the allocation-free single pass.
  const [candidateAt, , modelAt] = assertOrder(update, ["environmentRankInRange(", "admitEnvironmentInto(", "client?.model("],
    "cheap wire candidates first, then frustum/admission, and model lookup only after admission");
  const preResource = update.slice(candidateAt, modelAt);
  for (const forbidden of ["requestModel", "#collisionModel(", "#buildWmoLiquid", "#updateWmoGroups", "image("]) {
    assert.equal(preResource.includes(forbidden), false, `candidate pass must not call ${forbidden}`);
  }
  assert.equal(callArguments(update, "admitEnvironmentInto")[2], "this.#retainedEnvironmentSphere",
    "the retained-sphere lookup is the renderer's own field, not a closure per run");

  // The retained sphere, from the field's own code: borrowed only from the exact placement entry, else the measured
  // one kept for warm re-entry; it asks no resource client (none is given to it — an inert one would answer).
  const Retained = await methodHarness(await rendererSource(), "WorldRenderer3D", ["#retainedEnvironmentSphere"]);
  const retained = new Retained();
  const placed = placement("placed", 0, 0);
  const reloaded = placement("placed", 0, 0);
  const kept = { x: 1, y: 2, z: 3, radius: 4 };
  const live = { x: 5, y: 6, z: 7, radius: 8 };
  retained.environment = new Map([["placed", { source: placed, visibilitySphere: live }]]);
  retained.environmentVisibilitySpheres = new WeakMap([[reloaded, kept]]);
  assert.equal(retained.retainedEnvironmentSphere(placed), live, "the exact placement entry lends its sphere");
  assert.equal(retained.retainedEnvironmentSphere(reloaded), kept,
    "a reused id never lends another placement's sphere; a measured one survives warm-node eviction");
  assert.equal(retained.retainedEnvironmentSphere(placement("never", 0, 0)), undefined);

  assertOrder(update, ["if (visibilitySphere)", "this.#environmentVisibilitySpheres.set(object, visibilitySphere)",
    "else if (model)", "this.#environmentVisibilitySpheres.delete(object)"],
  "a safe static measurement is cached before its warm node can be evicted; a temporary model cache miss cannot erase it");
  const replacesWvm = conditionTerms(assignedExpression(update, "const replacesWvm"));
  for (const term of ["rendered.wvm !== undefined", "rendered.wvm !== model.wvm"]) {
    assert.ok(replacesWvm.includes(term), `a resolved WVM identity replacement invalidates the retained node (${term})`);
  }
  assert.ok(ifCondition(update, "!rendered ||").includes("replacesWvm"), "and the replacement rebuilds the node");

  // Disposal is keyed to leaving the spatial range, not to losing the frame quota; the reconcile is behaviour in
  // tests/environment-membership-cache (a stale resident removed, a warm one kept and hidden).
  assert.equal(ifCondition(update, "!inRange.has("), "!inRange.has(id)");
  assertOrder(update, ["if (!inRange.has(id))", "this.#removeEnvironment(id, rendered)", "this.#setEnvironmentAdmitted("],
    "in-range residents are reconciled against draw admission after out-of-range disposal");

  // A change of draw admission hides and shows; it never disposes, drops effects or deletes the resident.
  const Admitted = await methodHarness(await rendererSource(), "WorldRenderer3D", ["#setEnvironmentAdmitted"]);
  const admittedState = withInertFields(new Admitted());
  const forbidden = (what) => () => assert.fail(`changing draw admission must not ${what}`);
  Object.assign(admittedState, {
    submissionSerial: 40, instancesDirty: false, disposeEnvironment: forbidden("dispose"), dropEffects: forbidden("drop effects"),
    environment: { delete: forbidden("delete the resident") }, plainShown: new Set(),
  });
  const water = new THREE.Object3D();
  const resident = { node: new THREE.Group(), liquid: [water], admitted: true, lastAdmittedFrame: 0 };
  admittedState.setEnvironmentAdmitted(resident, false);
  assert.equal(resident.node.visible, false, "a non-admitted retained placement becomes warm-hidden");
  assert.equal(water.visible, false);
  assert.equal(resident.admitted, false);
  assert.equal(admittedState.instancesDirty, true);
  admittedState.setEnvironmentAdmitted(resident, true);
  assert.equal(resident.node.visible, true);
  assert.equal(resident.lastAdmittedFrame, 40, "an admitted frame is stamped for the warm LRU");
});

test("warm-cap enforcement is cadenced instead of scanning every frame", async () => {
  // 13.09 (09.12): the cadence by behaviour (EnvironmentCadence.ts, moved out of the renderer unchanged).
  assert.equal(WARM_PRUNE_INTERVAL_FRAMES, 30, "the enforcement cadence is a named constant");
  assert.equal(warmPruneDue(29, 0), false);
  assert.equal(warmPruneDue(30, 0), true, "enforcement runs at most every thirty submitted frames");
  assert.equal(warmPruneDue(59, 30), false);
  assert.equal(warmPruneDue(60, 30), true);
  const update = await rendererMember("#updateEnvironment");
  assert.equal(ifCondition(update, "warmPruneDue("), "warmPruneDue(this.#submissionSerial, this.#warmPruneAtSerial)");
  assertOrder(update, ["if (warmPruneDue(", "this.#warmPruneAtSerial = this.#submissionSerial;", "this.#pruneWarmEnvironment();"],
    "the last enforcement frame is tracked on the renderer");
  // The cap itself, from `#pruneWarmEnvironment`'s own code: hidden residents only, the least recently admitted first,
  // exterior and interior on their own budgets.
  const removed = [];
  const Prune = await methodHarness(await rendererSource(), "WorldRenderer3D", ["#pruneWarmEnvironment"], {
    ENVIRONMENT_WARM_EXTERIOR_BUDGET: 2, ENVIRONMENT_WARM_INTERIOR_BUDGET: 1,
  });
  const prune = withInertFields(new Prune());
  const resident = (admitted, interior, lastAdmittedFrame) => ({ admitted, interior, lastAdmittedFrame });
  prune.environment = new Map([
    [1, resident(false, false, 5)], [2, resident(false, false, 1)], [3, resident(true, false, 0)],
    [4, resident(false, false, 9)], [5, resident(false, true, 3)], [6, resident(false, true, 4)],
  ]);
  prune.removeEnvironment = (id) => removed.push(id);
  prune.pruneWarmEnvironment();
  assert.deepEqual(removed, [2, 5], "the oldest hidden exterior and interior go; the admitted one is never a candidate");
});

test("draw admission and prefetch are cadenced while growth skips without growers", async () => {
  // 13.09 (09.12): the half-rate admission is behaviour in tests/environment-membership-cache («fresh even-frame and
  // fast-camera admission…», run from `#updateEnvironment`'s own code); here the terms of its condition.
  const update = await rendererMember("#updateEnvironment");
  const due = alternativeTerms(ifCondition(update, "admitted === undefined"));
  for (const term of ["admitted === undefined", "this.#cameraTurnRate > CAMERA_FAST_TURN_RATE", "(this.#submissionSerial & 1) === 0"]) {
    assert.ok(due.includes(term), `a fast sweep keeps every-frame admission while calm frames reuse the set (${term})`);
  }
  assert.equal(assignedExpression(update, "let admitted"), "this.#lastAdmitted", "the admitted set is retained across skipped frames");
  // The prefetch scan's rate by behaviour (EnvironmentCadence.ts); the renewal still runs every frame, before it.
  assert.deepEqual([0, 1, 2, 3, 4, 7, 8].map(prefetchScanDue), [true, false, false, false, true, false, true],
    "scanning only every fourth frame");
  assertOrder(await rendererMember("#prefetchEnvironmentModels"), [
    "client.retainModelPrefetch(", "if (!prefetchScanDue(this.#submissionSerial)) return;", "selectPrefetchModels(",
  ], "renew pending work each frame while scanning only every fourth frame");
  // The growth scan's skip is behaviour in «the renderer grows admitted vegetation…» above.
});

test("hidden warm caps and admitted-only draw paths are explicit in the renderer", async () => {
  // 13.09 (09.12): the warm budgets' values are asserted on the exports in the first test of this block and their
  // use is behaviour in «warm-cap enforcement…» (`#pruneWarmEnvironment` from its own code); the draw paths by guard.
  assert.ok(alternativeTerms(ifCondition(await rendererMember("#updateInstances"), "!rendered.admitted")).includes("!rendered.admitted"),
    "instance submission must consume the admitted/drawn set rather than all warm residents");
  assert.ok(alternativeTerms(ifCondition(await rendererMember("#updateEffects"), "!rendered.admitted")).includes("!rendered.admitted"),
    "hidden warm environment residents must not submit emitters");
  assertOrder(await rendererMember("#poseDoodads"), ["if (!rendered.admitted", "posed.push"],
    "doodad posing must be restricted to admitted/drawn residents");

  // 22.10 (7.41): the loop takes the admitted list, then the shadow-only one (SceneryShadowAdmission.ts).
  const update = await rendererMember("#updateEnvironment");
  assertOrder(update, ["admitEnvironmentInto(", "for (let order = 0; order < passCount; order++)", "this.#updateWmoGroups("],
    "WMO portal groups remain refinement inside the admitted parent path");
  assertOrder(update, ["for (let order = 0; order < passCount; order++)", "this.#buildWmoLiquid("],
    "liquid construction stays inside the admitted parent path");

  // `#environmentVisibilitySphere` from its own code: only a static, emitter-free M2 lends a retained sphere.
  const Sphere = await methodHarness(await rendererSource(), "WorldRenderer3D", ["#environmentVisibilitySphere"], {
    VEGETATION_WIND_CULL_PADDING: 1,
  });
  const measure = withInertFields(new Sphere());
  measure.experimentalShaderProfile = { vegetationWind: false };
  const geometry = new THREE.BufferGeometry();
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(1, 0, 0), 2);
  const visual = new THREE.Object3D();
  visual.scale.setScalar(3);
  visual.updateMatrixWorld(true);
  const still = { wvm: { particleEmitters: [], ribbonEmitters: [] }, built: { geometry }, visual };
  assert.deepEqual(measure.environmentVisibilitySphere(still), { x: 3, y: 0, z: 0, radius: 6 });
  assert.equal(measure.environmentVisibilitySphere({ ...still, skinned: {} }), undefined,
    "animated placements cannot lend a static retained sphere");
  assert.equal(measure.environmentVisibilitySphere({ ...still, wmo: {} }), undefined, "nor composite WMO ones");
  assert.equal(measure.environmentVisibilitySphere({ ...still, wvm: { particleEmitters: [{}], ribbonEmitters: [] } }), undefined,
    "separately-rendered emitters keep their placement fail-open");
  measure.experimentalShaderProfile = { vegetationWind: true };
  assert.equal(measure.environmentVisibilitySphere(still).radius, 9, "wind sway widens the sphere by its padding");
});

test("camera snap detection wraps around PI and ignores non-finite input", () => {
  assert.equal(cameraAngleDelta(0, 0), 0);
  assert.equal(cameraAngleDelta(0, Math.PI), Math.PI);
  assert.ok(Math.abs(cameraAngleDelta(Math.PI - 0.1, -Math.PI + 0.1) - 0.2) < 1e-9,
    "crossing the branch cut measures the short way around");
  assert.ok(Math.abs(cameraAngleDelta(0, 3 * Math.PI) - Math.PI) < 1e-9,
    "a full turn and a half reads as half a turn");
  assert.equal(cameraAngleDelta(Number.NaN, 1), 0);
  assert.equal(cameraAngleDelta(1, Number.POSITIVE_INFINITY), 0);
});

test("a camera snap suppresses grow-ins while sustained sweeps keep them", async () => {
  // 13.09 (09.12): the thresholds' literal values are no longer pinned (a tuning, restated text); what uses them is
  // pinned by the terms of the condition in the frame body (22.10 ARC-2 S3a: `#drawFrame`).
  const draw = await rendererMember("#drawFrame");
  assert.ok(squeezed(draw).includes("cameraAngleDelta(this.#lastCameraYaw,cameraYaw)"),
    "snap detection compares against the previous drawn frame");
  const flick = alternativeTerms(ifCondition(draw, "snap > "));
  assert.ok(flick.includes("snap > CAMERA_FLICK_RADIANS"), "a single-frame snap masks an instant appearance");
  assert.ok(flick.includes("this.#cameraTurnRate > CAMERA_FAST_TURN_RATE"), "a sustained sweep keeps suppression alive without another snap");
  assert.equal(assignedExpression(draw, "this.#turnSuppressUntilSerial"), "this.#submissionSerial + CAMERA_FLICK_SUPPRESS_FRAMES",
    "suppression is clocked in submission serials, like the growth it gates");
  const update = await rendererMember("#updateEnvironment");
  // 22.10 (7.41): a shadow-only build is never seen, so it never grows in either.
  // 15.11 (fade9): and where the doodad fade brings it in (DoodadFade.ts).
  const suppress = alternativeTerms(assignedExpression(update, "const suppressGrowth"));
  for (const term of ["shadowOnly", "this.#submissionSerial < this.#turnSuppressUntilSerial", "this.#faithfulLevel"]) {
    assert.ok(suppress.includes(term), `first sights admitted mid-sweep read whole at once (${term})`);
  }
  assert.ok(suppress.some((term) => term.startsWith("doodadFirstSightFades(")), "and where the doodad fade brings it in");
  assertOrder(update, ["if (growing) {", "if (rendered.actual && rendered.visual !== undefined)", "rendered.everVisible = true;"],
    "a suppressed first sight is stamped seen so a later calm frame cannot shrink it");
});

test("turn-frame intake is capped for nodes and WMO rooms, shells first", async () => {
  // 13.09 (09.12): the caps run from the members' own code in tests/scenery-build-budget: «environment construction
  // observes elapsed time and resumes…» (a node budget per frame, a skipped admission built on a later frame), «a costly
  // WMO room stops construction across buildings until the next frame» (one room budget shared across buildings,
  // reset per submitted frame, the shell first, hiding immediate after the slice is spent) and «cheap WMO groups
  // retain the six-build ceiling». The budgets' literal values (16, 6) are tuning and no longer pinned. Here the node
  // budget's reset and its skip, by member.
  const update = await rendererMember("#updateEnvironment");
  assertOrder(update, ["let environmentBuilds = 0;", "for (let order = 0; order < passCount; order++)"], "the node budget resets every frame");
  // 05.10 suite-fix 2: 7.18 (05.10-A7b-9) counts the waiting stand-in inside the skip block.
  assert.ok(alternativeTerms(ifCondition(update, "environmentBuilds >= ")).includes("environmentBuilds >= ENVIRONMENT_BUILD_BUDGET"),
    "a skipped admission is retried while it is still admitted");
  assertOrder(update, ["if (environmentBuilds >= ", "continue;", "environmentBuilds++;"], "a skip builds nothing that frame");
});
}
