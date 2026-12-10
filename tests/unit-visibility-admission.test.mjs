import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import ts from "typescript";

import { selectUnitAdmission } from "../dist/code/browser/render/RenderAdmission.js";
import {
  compositeUnitVisibilityRadius,
  conservativeUnitVisibilityRadius,
  UNIT_GEAR_SILHOUETTE_ALLOWANCE,
  unitObjectScale,
  unitSphereVisibleInFrustum,
  unitWireHasCompositeSilhouette,
} from "../dist/code/browser/render/WorldRenderer3D.js";
import { hypot2 } from "../dist/code/browser/terrain/GroundCover.js";
import { fieldFloat } from "../dist/code/world/WorldState.js";
import { UPDATE_FIELDS } from "../dist/code/generated/updateFields.js";
import {
  assertOrder, assignedExpressions, methodHarness, rendererMember, rendererSource, topLevelDeclarations,
  withInertFields,
} from "./source-pins.mjs";

function cameraFrustum() {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  camera.position.set(0, 0, 0);
  camera.lookAt(0, 0, -1);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
}

test("nearer retained units behind the camera cannot starve visible unit admission", () => {
  const planes = cameraFrustum().planes;
  const behind = Array.from({ length: 80 }, (_, index) => ({
    value: `behind-${index}`,
    distance: index + 1,
    pinned: false,
    visible: unitSphereVisibleInFrustum(0, 0, 10, 1, planes, 1),
  }));
  const visible = Array.from({ length: 80 }, (_, index) => ({
    value: `visible-${index}`,
    distance: 100 + index,
    pinned: false,
    visible: unitSphereVisibleInFrustum(0, 0, -10, 1, planes, 1),
  }));
  const pinned = { value: "pinned-behind-and-outside", distance: Number.MAX_VALUE, pinned: true, visible: false };
  const resident = [...behind, ...visible, pinned];
  const admission = selectUnitAdmission(resident, 64);

  assert.equal(resident.length, 161, "frustum-culled candidates remain in the resident input set");
  assert.equal(admission.admitted.length, 64);
  assert.equal(admission.admitted[0].value, pinned.value, "pinned candidates stay first and bypass visibility");
  assert.equal(admission.admitted.some(({ value }) => value.startsWith("behind-")), false);
  assert.deepEqual(
    admission.admitted.slice(1).map(({ value }) => value),
    visible.slice(0, 63).map(({ value }) => value),
    "visible units retain stable nearest order after the pinned entry",
  );
  assert.equal(admission.dropped, 17,
    "only visible/pinned budget rejects count as dropped; 80 culled candidates do not");
});

test("unit admission preserves original ordinal across exact distance ties", () => {
  const tied = Array.from({ length: 70 }, (_, index) => ({
    value: index, distance: 12, pinned: false, visible: true,
  }));
  assert.deepEqual(
    selectUnitAdmission(tied, 64).admitted.map(({ value }) => value),
    Array.from({ length: 64 }, (_, index) => index),
  );
});

test("conservative unit radius encloses authored corners, shifted rest sphere, and current height", () => {
  const bounds = { min: [-1, -2, 0], max: [3, 4, 5], radius: 1 };
  const rest = { center: { x: 2, y: 0, z: 0 }, radius: 2 };
  assert.ok(Math.abs(conservativeUnitVisibilityRadius(bounds, rest, 2, 13) - Math.sqrt(50) * 2) < 1e-12,
    "the furthest scaled header AABB corner encloses the ordinary silhouette");
  assert.equal(conservativeUnitVisibilityRadius(bounds, rest, 2, 20), 20,
    "a current tall silhouette expands the origin-centred sphere");
  assert.equal(conservativeUnitVisibilityRadius(
    { min: [-1, -1, -1], max: [1, 1, 1], radius: 1 },
    { center: { x: 3, y: 0, z: 0 }, radius: 2 },
    2,
    1,
  ), 10, "a shifted built rest sphere is enclosed from the unit origin");
});

test("invalid unit bounds and camera data fail open, while the frustum margin protects its boundary", () => {
  const validRest = { center: { x: 0, y: 0, z: 0 }, radius: 1 };
  assert.equal(conservativeUnitVisibilityRadius(
    { min: [2, -1, -1], max: [1, 1, 1], radius: 1 }, validRest, 1, 2,
  ), undefined, "inverted bounds are unknown rather than cullable");
  assert.equal(conservativeUnitVisibilityRadius(
    { min: [-1, -1, -1], max: [1, 1, Number.NaN], radius: 1 }, validRest, 1, 2,
  ), undefined);
  assert.equal(unitSphereVisibleInFrustum(0, 0, 0, Number.NaN, [], 1), true);
  assert.equal(unitSphereVisibleInFrustum(0, 0, 0, 1, [
    { normal: { x: Number.NaN, y: 0, z: 0 }, constant: 0 },
  ], 1), true);
  assert.equal(unitSphereVisibleInFrustum(10, 0, 0, 1, [
    { normal: { x: -1, y: 0, z: 0 }, constant: 0 },
    { normal: { x: Number.NaN, y: 0, z: 0 }, constant: 0 },
  ], 0), true, "an invalid later plane fail-opens before an earlier rejecting plane can cull");

  const rightPlane = [{ normal: { x: -1, y: 0, z: 0 }, constant: 10 }];
  assert.equal(unitSphereVisibleInFrustum(11.3, 0, 0, 0.4, rightPlane, 1), true,
    "the near-frustum margin retains a sphere just beyond the nominal plane");
  assert.equal(unitSphereVisibleInFrustum(11.6, 0, 0, 0.4, rightPlane, 1), false);
});

test("wire mount and attachment-capable player item slots fail open without metadata lookups", () => {
  const object = { typeId: 4, fields: new Map() };
  assert.equal(unitWireHasCompositeSilhouette(object), false);
  object.fields.set(UPDATE_FIELDS.UNIT_FIELD_MOUNTDISPLAYID.offset, 2404);
  assert.equal(unitWireHasCompositeSilhouette(object), true, "a pending mount model is already composite on the wire");
  object.fields.set(UPDATE_FIELDS.UNIT_FIELD_MOUNTDISPLAYID.offset, -2404);
  assert.equal(unitWireHasCompositeSilhouette(object), true, "a malformed negative mount display id must fail open");
  object.fields.set(UPDATE_FIELDS.UNIT_FIELD_MOUNTDISPLAYID.offset, 0);

  const first = UPDATE_FIELDS.PLAYER_VISIBLE_ITEM_1_ENTRYID.offset;
  const stride = UPDATE_FIELDS.PLAYER_VISIBLE_ITEM_2_ENTRYID.offset - first;
  for (const slot of [0, 2, 15, 16, 17]) {
    object.fields.clear();
    assert.equal(unitWireHasCompositeSilhouette(object), false);
    object.fields.set(first + slot * stride, 1000 + slot);
    assert.equal(unitWireHasCompositeSilhouette(object), true, `equipment slot ${slot} must fail open while pending/changed`);
  }
  object.fields.clear();
  object.fields.set(first + 4 * stride, 1004);
  assert.equal(unitWireHasCompositeSilhouette(object), false,
    "body-painted slots alone do not claim an out-of-body attachment silhouette");
});

// 05.10 review A7a-B 6.02: a creature's held weapons come from UNIT_VIRTUAL_ITEM_SLOT_ID, not from
// the appearance `admissionHasAuthoredAttachments` reads, so the wire words must widen its sphere the
// way a player's visible-item words do — before the blade is hung, not after.
test("05.10 review: a creature's virtual item words fail open like a player's weapon slots", () => {
  const first = UPDATE_FIELDS.UNIT_VIRTUAL_ITEM_SLOT_ID.offset;
  for (const word of [0, 1, 2]) {
    const object = { typeId: 3, fields: new Map() };
    assert.equal(unitWireHasCompositeSilhouette(object), false, "an unarmed creature");
    object.fields.set(first + word, 1899);
    assert.equal(unitWireHasCompositeSilhouette(object), true, `virtual item word ${word}`);
  }
});

/**
 * 13.09 (09.12): `#updateUnits` run as it is over a small world, its collaborators inert except the ones admission
 * reads. The camera sits at the origin looking down scene −z, i.e. along world +y.
 */
async function unitPass(source, { isolation = false } = {}) {
  const Pass = await methodHarness(source ?? await rendererSource(), "WorldRenderer3D", ["#updateUnits"], {
    hypot2, selectUnitAdmission, unitSphereVisibleInFrustum, UNIT_DRAW_DISTANCE: 220, UNIT_BUDGET: 64, UNIT_FRUSTUM_MARGIN: 1,
  });
  const pass = withInertFields(new Pass());
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  camera.lookAt(0, 0, -1);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  const node = () => ({ visible: true });
  const retained = (guid) => ({ guid, node: node(), material: { dispose() {} } });
  const units = new Map([[1n, retained(1n)], [2n, { ...retained(2n), node: { visible: false } }], [3n, retained(3n)]]);
  const drawn = [];
  const measured = [];
  Object.assign(pass, {
    camera, frustum: new THREE.Frustum(), frustumMatrix: new THREE.Matrix4(),
    selection: { target: undefined, focus: undefined },
    formalBenchmarkIsolation: isolation,
    portraits: { targetGuids: () => [4n] },
    units,
    actions: new Map([[3n, "swing"]]),
    unitVisibilityRadius: (object, unit) => { measured.push([object.guid, unit]); return 1; },
    unitShadowSeen: () => false,
    drawUnit: (object) => {
      drawn.push(object.guid);
      const drawnUnit = units.get(object.guid);
      if (drawnUnit) drawnUnit.node.visible = true; // what the real draw does to a retained node
    },
  });
  const unit = (guid, x, y) => [guid, { guid, typeId: 3, position: { x, y, z: 0 }, fields: new Map() }];
  const state = { selfGuid: undefined, objects: new Map([
    unit(1n, 0, -10), // behind the camera, in range
    unit(2n, 0, 10), // in front, retained but hidden last frame
    unit(3n, 500, 0), // out of range
    unit(4n, 0, -300), // a portrait's unit: behind and out of range
  ]) };
  // Admission must not reach for a model: the client is only for the units it draws.
  const client = new Proxy({}, { get(_target, key) { throw new Error(`admission read client.${String(key)}`); } });
  pass.updateUnits(state, { x: 0, y: 0, z: 0 }, 0, 0, client);
  return { pass, units, drawn, measured };
}

test("renderer admission is lookup-free, current-only, and keeps culled residents dormant", async () => {
  // The frustum is composed before admission (the harness's frustum is fresh, so the order is pinned here).
  assertOrder(await rendererMember("#updateUnits"), ["this.#frustum.setFromProjectionMatrix(", "selectUnitAdmission("],
    "the camera frustum is composed before unit budget admission");
  const { pass, units, drawn, measured } = await unitPass();
  assert.deepEqual(drawn, [4n, 2n], "the pinned portrait unit first, then the visible one; the culled one is not drawn");
  assert.deepEqual(measured.map(([guid]) => guid), [1n, 2n], "only unpinned in-range candidates are measured");
  assert.equal(measured[0][1], units.get(1n), "admission reads only retained renderer measurements after wire fields");
  assert.equal(units.has(1n), true, "every distance-resident candidate remains resident even when visibility rejects it");
  assert.equal(units.get(1n).node.visible, false, "culled and budget-dormant retained nodes are hidden every frame");
  assert.equal(units.get(2n).node.visible, true, "camera re-entry draws an admitted retained unit in the same frame, and it stays shown");
  assert.equal(units.has(3n), false, "out of range: taken apart");
  assert.equal(pass.actions.has(3n), false, "with its queued actions");
  const isolated = await unitPass(undefined, { isolation: true });
  assert.deepEqual(isolated.drawn, [2n], "portrait protection remains outside formal benchmark isolation");

  // The settled appearance stamps authored attachments before later admission frames.
  assert.ok(assignedExpressions(await rendererMember("#drawUnit"), "unit.admissionHasAuthoredAttachments")
    .includes("(metadata?.appearance?.attached.length ?? 0) > 0"));
});

/** `#unitVisibilityRadius` with the renderer's own measuring functions. */
async function visibilityRadius(source) {
  const Radius = await methodHarness(source ?? await rendererSource(), "WorldRenderer3D", ["#unitVisibilityRadius"], {
    UPDATE_FIELDS, fieldFloat, unitObjectScale, conservativeUnitVisibilityRadius, compositeUnitVisibilityRadius, unitWireHasCompositeSilhouette,
  });
  const radius = withInertFields(new Radius());
  const object = () => ({ typeId: 3, fields: new Map([[UPDATE_FIELDS.UNIT_FIELD_DISPLAYID.offset, 100]]) });
  const sphere = (r) => ({ geometry: { boundingSphere: { center: { x: 0, y: 0, z: 0 }, radius: r } } });
  const wvm = () => ({ bounds: { min: [-1, -1, -1], max: [1, 1, 1], radius: 1 }, particleEmitters: [], ribbonEmitters: [] });
  const unit = (extra = {}) => ({
    wvm: wvm(), built: sphere(1), scale: 1, height: 1, attached: new Map(),
    admissionHasAuthoredAttachments: false, admissionDisplayId: 100, admissionObjectScale: 1, ...extra,
  });
  return { measure: (o, u) => radius.unitVisibilityRadius(o, u), object, unit, sphere, wvm };
}

test("a retained unit's sphere: measured when settled, unknown (fail open) otherwise", async () => {
  const { measure, object, unit, sphere, wvm } = await visibilityRadius();
  const bare = measure(object(), unit());
  assert.ok(Number.isFinite(bare) && bare > 0, "a settled bare body is measured");
  assert.equal(measure(object(), undefined), undefined, "no retained unit");
  assert.equal(measure(object(), unit({ body: {} })), undefined, "a composite body");
  assert.equal(measure(object(), unit({ wvm: undefined })), undefined);
  assert.equal(measure(object(), unit({ built: undefined })), undefined);
  assert.equal(measure(object(), unit({ decodedModel: {} })), undefined, "stand-ins and legacy bodies fail open");
  assert.equal(measure(object(), unit({ legacyGeometry: {} })), undefined);
  assert.equal(measure(object(), unit({ admissionHasAuthoredAttachments: undefined })), undefined, "an unsettled appearance fails open");
  assert.equal(measure(object(), unit({ wvm: { ...wvm(), particleEmitters: [{}] } })), undefined,
    "separately rendered WVM emitters cannot be enclosed by the body bounds");
  assert.equal(measure(object(), unit({ wvm: { ...wvm(), ribbonEmitters: [{}] } })), undefined);
  assert.equal(measure(object(), unit({ admissionDisplayId: 101 })), undefined, "a changed display cannot use stale retained bounds");
  assert.equal(measure(object(), unit({ admissionObjectScale: 2 })), undefined, "nor a changed live object scale");

  // Wire gear, attached models and authored attachments widen the sphere by the gear allowance.
  const gear = bare + UNIT_GEAR_SILHOUETTE_ALLOWANCE;
  assert.equal(measure(object(), unit({ attached: new Map([[1, {}]]) })), gear);
  assert.equal(measure(object(), unit({ admissionHasAuthoredAttachments: true })), gear);
  const armed = object();
  armed.fields.set(UPDATE_FIELDS.UNIT_VIRTUAL_ITEM_SLOT_ID.offset, 1899);
  assert.equal(measure(armed, unit()), gear, "live wire gear");

  // A mount on the wire fails open only until its model is built; a built one is measured, not a reason to fail open.
  const mounted = object();
  mounted.fields.set(UPDATE_FIELDS.UNIT_FIELD_MOUNTDISPLAYID.offset, 2404);
  assert.equal(measure(mounted, unit()), undefined, "on the wire, not standing under the rider yet");
  const mount = { built: sphere(4), wvm: { bounds: { min: [-4, -4, -4], max: [4, 4, 4], radius: 4 } }, scale: 1, seat: 2 };
  const ridden = measure(object(), unit({ mount }));
  const mountRadius = conservativeUnitVisibilityRadius(mount.wvm.bounds, mount.built.geometry.boundingSphere, 1, 2);
  assert.equal(ridden, compositeUnitVisibilityRadius(bare, 1, false, { radius: mountRadius, seat: 2 }),
    "the built mount's own sphere and saddle height widen the rider's sphere");
  assert.ok(ridden > bare);
});

test("unit visibility hot helpers contain no transient array or callback iteration", async () => {
  // 13.09 (09.12): the helpers' own text, wherever in the renderer family they are declared (was a slice between two markers).
  const helpers = topLevelDeclarations(ts, await rendererSource(),
    ["conservativeUnitVisibilityRadius", "compositeUnitVisibilityRadius", "unitSphereVisibleInFrustum"]);
  const radius = `${helpers.conservativeUnitVisibilityRadius}\n${helpers.compositeUnitVisibilityRadius}`;
  const sphere = helpers.unitSphereVisibleInFrustum.toString();
  for (const [name, body] of [["radius", radius], ["sphere", sphere]]) {
    assert.doesNotMatch(body, /\bnew\s+/u, `${name} helper must not allocate objects`);
    assert.doesNotMatch(body, /\bconst\s+\w+\s*=\s*\[/u, `${name} helper must not allocate arrays`);
    assert.doesNotMatch(body, /\.\.\./u, `${name} helper must not spread iterables`);
    assert.doesNotMatch(body, /\.(?:some|every|map|filter|forEach|reduce)\(/u,
      `${name} helper must not allocate or dispatch callback iteration`);
  }
  assert.doesNotMatch(sphere, /\bfor\s*\([^)]*\bof\b/u,
    "sphere helper must use indexed plane passes without invoking an iterator");
});

test("gear and a built mount widen the body's sphere instead of failing open", () => {
  assert.equal(compositeUnitVisibilityRadius(3, 1, false, undefined), 3, "a bare body keeps its own sphere");
  assert.equal(compositeUnitVisibilityRadius(3, 1, true, undefined), 3 + UNIT_GEAR_SILHOUETTE_ALLOWANCE,
    "held gear reaches a fixed distance past the body");
  assert.equal(compositeUnitVisibilityRadius(3, 1.5, true, undefined), 3 + UNIT_GEAR_SILHOUETTE_ALLOWANCE * 1.5,
    "a bigger unit holds bigger gear");
  assert.equal(compositeUnitVisibilityRadius(3, 0.5, true, undefined), 3 + UNIT_GEAR_SILHOUETTE_ALLOWANCE,
    "a smaller unit's gear is not assumed smaller");
  assert.equal(compositeUnitVisibilityRadius(3, 1, false, { radius: 2, seat: 1.5 }), 4.5,
    "a rider on a small mount is enclosed from the mount's feet, lifted by the saddle");
  assert.equal(compositeUnitVisibilityRadius(3, 1, false, { radius: 9, seat: 1.5 }), 9,
    "a big mount encloses its rider");
  assert.equal(compositeUnitVisibilityRadius(3, 1, true, { radius: 9, seat: 1.5 }), 9 + UNIT_GEAR_SILHOUETTE_ALLOWANCE);
  for (const bad of [
    [Number.NaN, 1, false, undefined], [3, 0, false, undefined], [3, 1, false, { radius: Number.NaN, seat: 1 }],
    [3, 1, false, { radius: 2, seat: -1 }], [-1, 1, false, undefined],
  ]) assert.equal(compositeUnitVisibilityRadius(...bad), undefined, `fails open for ${JSON.stringify(bad)}`);
});
