import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { admissionQuota } from "../dist/code/browser/lighting/AdmissionQuotas.js";
import { AdmissionFrustum } from "../dist/code/browser/render/AdmissionFrustum.js";
import { stableBoundedTopK } from "../dist/code/browser/render/RenderAdmission.js";
import {
  ENVIRONMENT_BUDGET, ENVIRONMENT_FAR_BUDGET, ENVIRONMENT_FRUSTUM_MARGIN, ENVIRONMENT_SCENERY_BUDGET, INTERIOR_BUDGET,
  admitEnvironmentInto, environmentAdmissionTier, environmentDrawRange, environmentObjectVisibleInFrustum, environmentRankInRange,
  environmentSceneryScore, environmentSourceVisibilitySphere, selectEnvironmentAdmission,
} from "../dist/code/browser/render/WorldRenderer3D.js";
import { doodadViewDistance, doodadViewMeasured } from "../dist/code/browser/wmo/DoodadFade.js";
import { wmoPlacementOwns } from "../dist/code/browser/wmo/WmoCameraWalk.js";

// 13.12 (12.11, ENV-3): an admission pass reads the frustum's planes once and asks for a candidate's sphere once.
// Its answers are `environmentObjectVisibleInFrustum`'s, which stays the reference.

function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function cameraPlanes(next) {
  const camera = new THREE.PerspectiveCamera(40 + next() * 60, 1 + next(), 0.5, 200 + next() * 1200);
  camera.position.set((next() - 0.5) * 400, next() * 80, (next() - 0.5) * 400);
  camera.lookAt((next() - 0.5) * 900, next() * 40, (next() - 0.5) * 900);
  camera.updateMatrixWorld();
  const matrix = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return new THREE.Frustum().setFromProjectionMatrix(matrix).planes.map(({ normal, constant }) => ({ normal: { x: normal.x, y: normal.y, z: normal.z }, constant }));
}

/** Sound planes, and each way a plane can be no plane at all. */
function planesFor(seed, next) {
  const planes = cameraPlanes(next);
  const at = Math.floor(next() * planes.length);
  switch (seed % 12) {
    case 0: return [];
    case 1: planes[at] = { normal: { x: Number.NaN, y: 0, z: 1 }, constant: 0 }; break;
    case 2: planes[at] = { normal: { x: 0, y: 0, z: 0 }, constant: 3 }; break;
    case 3: planes[at] = { normal: planes[at].normal, constant: Number.POSITIVE_INFINITY }; break;
    case 4: planes[at] = undefined; break;
    case 5: planes[at] = { normal: { x: 1e200, y: 1e200, z: 0 }, constant: 0 }; break; // the squares overflow
    case 6: planes.length = 2; break;
    case 7: planes.push(...cameraPlanes(next)); break; // more planes than a frustum has
    case 8: for (const plane of planes) { plane.normal.x *= 37; plane.normal.y *= 37; plane.normal.z *= 37; plane.constant *= 37; } break; // normals not of length one
    default: break;
  }
  return planes;
}

const number = (next) => {
  const roll = next();
  if (roll < 0.03) return Number.NaN;
  if (roll < 0.05) return Number.POSITIVE_INFINITY;
  if (roll < 0.07) return 1e300;
  return (next() - 0.5) * 1200;
};

function placement(next, id) {
  const x = number(next), y = number(next);
  const object = { id, kind: next() < 0.5 ? "m2" : "wmo", name: "World\\Props\\Thing.m2", x, y, z: number(next) / 20, rotationX: 0, rotationY: 0, rotationZ: 0, scale: 1 };
  if (next() < 0.5) {
    const half = next() * 120;
    object.bounds = { minX: x - half, maxX: x + half, minY: y - half, maxY: y + half * next(), minZ: -5, maxZ: 5 + next() * 80 };
    if (next() < 0.05) object.bounds.maxZ = object.bounds.minZ - 1;
    if (next() < 0.05) object.bounds.minY = Number.NaN;
  }
  return object;
}

function sphereFor(next, object) {
  const roll = next();
  if (roll < 0.15) return undefined;
  return { x: object.x, y: object.z, z: -object.y, radius: roll < 0.2 ? -1 : roll < 0.25 ? Number.NaN : next() * 40 };
}

test("the pass's frustum answers as environmentObjectVisibleInFrustum does, on sound and malformed planes alike", () => {
  const frustum = new AdmissionFrustum();
  let seen = 0, hidden = 0;
  for (let seed = 1; seed <= 600; seed++) {
    const next = random(seed * 7919);
    const planes = planesFor(seed, next);
    const margin = [8, 8, 8, 0, 1.5, Number.NaN, -1, Number.POSITIVE_INFINITY][seed % 8];
    frustum.set(planes, margin);
    for (let index = 0; index < 120; index++) {
      const object = placement(next, index);
      const sphere = sphereFor(next, object);
      const expected = environmentObjectVisibleInFrustum(object, planes, margin, sphere);
      assert.equal(frustum.sees(object, sphere), expected, `seed ${seed}, placement ${index}`);
      if (expected) seen++; else hidden++;
    }
    frustum.clear();
  }
  assert.ok(seen > 20_000 && hidden > 8_000, `both answers were given (${seen} seen, ${hidden} hidden)`);
});

test("a frustum set again forgets the planes before: a pass after a malformed one is not left open", () => {
  const next = random(11);
  const frustum = new AdmissionFrustum();
  const sound = cameraPlanes(next);
  const far = { id: 1, kind: "wmo", name: "a", x: 0, y: 0, z: 0, rotationX: 0, rotationY: 0, rotationZ: 0, scale: 1,
    bounds: { minX: 1e6, maxX: 1e6 + 1, minY: 1e6, maxY: 1e6 + 1, minZ: 0, maxZ: 1 } };
  assert.equal(environmentObjectVisibleInFrustum(far, sound, 8), false);
  frustum.set([], 8);
  assert.equal(frustum.sees(far, undefined), true, "no planes: everything is seen");
  frustum.set(sound, 8);
  assert.equal(frustum.sees(far, undefined), false);
  frustum.set(sound.map((plane, at) => at === 3 ? { normal: { x: 0, y: 0, z: 0 }, constant: 0 } : plane), 8);
  assert.equal(frustum.sees(far, undefined), true, "a plane with no normal: everything is seen");
  frustum.set(sound, 8);
  assert.equal(frustum.sees(far, undefined), false);
  frustum.clear();
  assert.equal(frustum.sees(far, undefined), true, "cleared: no planes");
});

test("an admission pass asks for a candidate's sphere once, and for a placement with a box never", () => {
  const next = random(5);
  const objects = [];
  for (let id = 1; id <= 1500; id++) {
    const x = (next() - 0.5) * 900, y = (next() - 0.5) * 900;
    const object = { id, kind: "m2", name: "World\\Props\\Rock.m2", x, y, z: 10, rotationX: 0, rotationY: 0, rotationZ: 0, scale: 1, admissionRadius: 2 + next() * 6 };
    if (id % 9 === 0) {
      object.kind = "wmo";
      object.bounds = { minX: x - 20, maxX: x + 20, minY: y - 20, maxY: y + 20, minZ: 0, maxZ: 30 };
      delete object.admissionRadius;
    }
    objects.push(object);
  }
  const player = { x: 0, y: 0 };
  const planes = cameraPlanes(random(77));
  for (const [faithful, camera3d] of [[false, false], [true, true], [false, undefined]]) {
    const { candidates } = environmentRankInRange(objects, player, 1.5, faithful ? 1277 : 1100, faithful, true);
    assert.ok(candidates.length > 300);
    const asked = new Map();
    const retained = (object) => {
      asked.set(object, (asked.get(object) ?? 0) + 1);
      return object.id % 2 ? { x: object.x, y: object.z, z: -object.y, radius: 5 } : undefined;
    };
    const view = camera3d === undefined ? undefined : { eye: { x: 0, y: 30, z: 0 }, player, camera3d };
    const out = admitEnvironmentInto(candidates, planes, retained, 0, [], [], undefined, faithful, view);
    assert.ok(out.length > 20, "some were admitted");
    assert.ok(asked.size > 200, "spheres were asked for");
    for (const [object, count] of asked) {
      assert.equal(count, 1, `placement ${object.id} was asked for ${count} times`);
      assert.equal(object.bounds, undefined, "a placement with a box has no sphere to ask for");
    }
  }
});

test("the tile's own sphere written into a given object is the sphere a new object would hold", () => {
  const next = random(3);
  const into = { x: 0, y: 0, z: 0, radius: 0 };
  let written = 0;
  for (let index = 0; index < 4000; index++) {
    const object = {
      id: index, kind: next() < 0.9 ? "m2" : "wmo", name: "a", x: number(next), y: number(next), z: number(next), rotationX: 0, rotationY: 0, rotationZ: 0,
      scale: next() < 0.05 ? 0 : next() * 3,
    };
    if (next() < 0.85) object.admissionRadius = next() < 0.05 ? -1 : number(next) / 100;
    if (next() < 0.1) object.interior = true;
    const padding = [0, 1.5, Number.NaN, -1][index % 4];
    const fresh = environmentSourceVisibilitySphere(object, padding);
    const reused = environmentSourceVisibilitySphere(object, padding, into);
    if (fresh === undefined) assert.equal(reused, undefined, `placement ${index}`);
    else {
      written++;
      assert.strictEqual(reused, into);
      assert.deepEqual({ ...reused }, fresh, `placement ${index}`);
    }
  }
  assert.ok(written > 500, `spheres were written (${written})`);
});

/**
 * The pass's rule written plainly, as it stood before 13.12: every question asked of every candidate (the sphere
 * looked up for the view and again for the frustum, the planes checked for each), then the four quotas by a stable sort.
 */
function plainPass(candidates, planes, retainedSphereOf, vertexPadding, { rejected, onlyBuilding, faithful = false, view } = {}) {
  const sphereOf = (object) => object.bounds === undefined
    ? retainedSphereOf?.(object) ?? environmentSourceVisibilitySphere(object, vertexPadding)
    : undefined;
  const kept = { near: [], scenery: [], far: [], interior: [] };
  for (const candidate of candidates) {
    const tier = environmentAdmissionTier(candidate);
    if (tier === undefined) continue;
    const { object } = candidate;
    if (tier === "scenery" && (view !== undefined && doodadViewMeasured(object)
      ? doodadViewDistance(object, sphereOf(object), view)
      : candidate.distance) >= (candidate.range ?? environmentDrawRange(object))) continue;
    if ((onlyBuilding !== undefined && !wmoPlacementOwns(onlyBuilding, object))
      || !environmentObjectVisibleInFrustum(object, planes, ENVIRONMENT_FRUSTUM_MARGIN, sphereOf(object))) {
      if (rejected && tier !== "interior") rejected.push(candidate);
      continue;
    }
    kept[tier].push(candidate);
  }
  const nearest = ({ distance }) => distance;
  return [
    ...stableBoundedTopK(kept.near, admissionQuota(ENVIRONMENT_BUDGET, faithful), nearest),
    ...stableBoundedTopK(kept.scenery, admissionQuota(ENVIRONMENT_SCENERY_BUDGET, faithful), environmentSceneryScore),
    ...stableBoundedTopK(kept.far, admissionQuota(ENVIRONMENT_FAR_BUDGET, faithful), nearest),
    ...stableBoundedTopK(kept.interior, admissionQuota(INTERIOR_BUDGET, faithful), nearest),
  ];
}

const SCENE_NAMES = ["World\\Props\\Rock.m2", "World\\Trees\\Pine.m2", "World\\Azeroth\\Elwynn\\PassiveDoodads\\Trees\\ElwynnTreeCanopy01.m2", "World\\Generic\\Human\\Passive Doodads\\Barrel\\Barrel01.m2"];

function scene(next) {
  const objects = [];
  for (let index = 0, count = 200 + Math.floor(next() * 1400); index < count; index++) {
    const kind = next() < 0.12 ? "wmo" : "m2";
    // Ties on purpose: positions on a coarse lattice.
    const x = Math.round((next() - 0.5) * 300) * 5, y = Math.round((next() - 0.5) * 300) * 5;
    const building = 1 + Math.floor(next() * 4);
    const object = {
      // Some are a building or its doodads (WmoCameraWalk.ts wmoPlacementOwns), for the "only this building" option.
      id: next() < 0.1 ? building : next() < 0.3 ? -(building * 1_000_000 + index + 1) : index + 10, kind,
      name: kind === "wmo" ? `World\\wmo\\Building${index % 7}.wmo` : SCENE_NAMES[index % SCENE_NAMES.length],
      x, y, z: Math.round(next() * 40), rotationX: 0, rotationY: next() * 360, rotationZ: 0, scale: next() < 0.02 ? 0 : 0.4 + next() * 2,
    };
    if (kind === "wmo" && next() < 0.85) {
      const half = next() < 0.2 ? 80 + next() * 300 : 5 + next() * 50;
      object.bounds = { minX: x - half, minY: y - half, minZ: -5, maxX: x + half, maxY: y + half, maxZ: 60 };
      if (next() < 0.03) object.bounds.minZ = Number.NaN;
      if (next() < 0.03) object.bounds.maxX = object.bounds.minX - 1;
    }
    if (next() < 0.25) object.interior = next() < 0.9;
    if (kind === "m2" && next() < 0.6) object.admissionRadius = next() < 0.04 ? Number.NaN : next() * 12;
    if (kind === "m2" && next() < 0.03) object.biodome = true;
    if (next() < 0.01) object.z = Number.NaN;
    objects.push(object);
  }
  return objects;
}

test("the pass picks what the plain rule picks, in its order, under every option on 300 random scenes", () => {
  let admitted = 0, turnedAway = 0, byView = 0;
  // Both lists are the caller's and are written over: what a pass before left in them must not show.
  const buffers = [[], []];
  const rejected = [];
  for (let seed = 1; seed <= 300; seed++) {
    const next = random(seed * 104_729);
    const objects = scene(next);
    const player = { x: (next() - 0.5) * 400, y: (next() - 0.5) * 400 };
    const faithful = seed % 4 === 0;
    const { candidates } = environmentRankInRange(objects, player, [0.5, 1, 1.5, 2][seed % 4], faithful ? 1277 : 1100, faithful, true);
    const planes = planesFor(seed + 9, next); // sound for nine seeds in twelve
    // A sphere for some placements, off the placement's own point so the view's distance tells them apart.
    const spheres = new Map();
    for (const object of objects) {
      const roll = next();
      if (roll < 0.45) spheres.set(object, { x: object.x + next() * 6, y: object.z, z: -object.y - next() * 6, radius: roll < 0.02 ? Number.NaN : roll < 0.04 ? -1 : next() * 15 });
    }
    const retained = seed % 5 === 0 ? undefined : (object) => spheres.get(object);
    const padding = seed % 4 === 1 ? 1.5 : seed % 29 === 0 ? Number.NaN : 0;

    // With no option the plain rule is the project's own reference: the quotas and tiers above are its.
    const bare = plainPass(candidates, planes, retained, padding);
    assert.deepEqual(bare.map(({ object }) => object.id), selectEnvironmentAdmission(candidates, planes, retained, padding).map(({ object }) => object.id), `seed ${seed}: the plain rule`);

    const eye = { x: player.x + (next() - 0.5) * 30, y: 20 + next() * 40, z: -player.y + (next() - 0.5) * 30 };
    const view = seed % 3 === 0 ? undefined : { eye, player: { x: player.x + next() * 3, y: player.y - next() * 3 }, camera3d: seed % 3 === 1 ? faithful || seed % 2 === 0 : false };
    const onlyBuilding = seed % 7 === 0 ? 1 + (seed % 4) : undefined;
    const expectedRejected = [];
    const expected = plainPass(candidates, planes, retained, padding, { rejected: expectedRejected, onlyBuilding, faithful, view });
    const out = buffers[seed & 1];
    const actual = admitEnvironmentInto(candidates, planes, retained, padding, out, seed % 2 ? rejected : undefined, onlyBuilding, faithful, view);
    assert.strictEqual(actual, out);
    assert.equal(actual.length, expected.length, `seed ${seed}: admitted`);
    for (let index = 0; index < expected.length; index++) assert.strictEqual(actual[index], expected[index], `seed ${seed}: admitted[${index}]`);
    if (seed % 2) {
      assert.equal(rejected.length, expectedRejected.length, `seed ${seed}: turned away`);
      for (let index = 0; index < expectedRejected.length; index++) assert.strictEqual(rejected[index], expectedRejected[index], `seed ${seed}: turned away[${index}]`);
      turnedAway += rejected.length;
    }
    admitted += actual.length;
    if (view) byView += Math.abs(expected.length - plainPass(candidates, planes, retained, padding, { onlyBuilding, faithful }).length);
  }
  assert.ok(admitted > 30_000, `the scenes admit (${admitted})`);
  assert.ok(turnedAway > 10_000, `and turn away (${turnedAway})`);
  assert.ok(byView > 40, `and the view changes the answer (${byView})`);
});
