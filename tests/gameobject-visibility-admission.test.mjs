import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import ts from "typescript";

import { selectGameObjectAdmission } from "../dist/code/browser/render/RenderAdmission.js";
import {
  conservativeGameObjectVisibilityRadius,
  conservativeGameObjectVisibilityRadiusValues,
  gameObjectWireIsMovingTransport,
  unitSphereVisibleInFrustum,
} from "../dist/code/browser/render/WorldRenderer3D.js";
import * as transportAdmission from "../dist/code/browser/gameobjects/GameObjectTransportAdmission.js";
import { hypot2 } from "../dist/code/browser/terrain/GroundCover.js";
import { UPDATE_FIELDS } from "../dist/code/generated/updateFields.js";
import { gameObjectNodeYaw } from "../dist/code/world/GameObjectModelFrame.js";
import { fieldFloat } from "../dist/code/world/WorldState.js";
import {
  alternativeTerms, callArguments, ifCondition, methodHarness, readSource, rendererMember, rendererSource, squeezed,
  topLevelDeclarations, withInertFields,
} from "./source-pins.mjs";

// 13.09 (09.12, lane admission): the renderer's game-object pass runs from its own members' code below
// (`methodHarness` + `withInertFields`, the file's own `gameObjectEntry` / `gameObjectScale` / `clampSize`), so its
// rules are shown by what it admits, hides, disposes and in which order it calls its collaborators.
const source = await rendererSource();
const own = topLevelDeclarations(ts, source, ["gameObjectEntry", "gameObjectScale", "clampSize"], { UPDATE_FIELDS, fieldFloat });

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

test("nearer retained game objects behind the camera cannot starve visible admission", () => {
  const planes = cameraFrustum().planes;
  const behind = Array.from({ length: 120 }, (_, index) => ({
    value: `behind-${index}`,
    distance: index + 1,
    pinned: false,
    visible: planes.every((plane) => plane.distanceToPoint(new THREE.Vector3(0, 0, 10)) >= -1),
  }));
  const visible = Array.from({ length: 120 }, (_, index) => ({
    value: `visible-${index}`,
    distance: 200 + index,
    pinned: false,
    visible: planes.every((plane) => plane.distanceToPoint(new THREE.Vector3(0, 0, -10)) >= -1),
  }));
  const pinned = { value: "pinned-behind", distance: 80, pinned: true, visible: false };
  const resident = [...behind, ...visible, pinned];
  const admission = selectGameObjectAdmission(resident, 96);

  assert.equal(admission.admitted.length, 96);
  assert.equal(admission.admitted[0].value, pinned.value, "the pinned in-range object bypasses visibility");
  assert.equal(admission.admitted.some(({ value }) => value.startsWith("behind-")), false);
  assert.deepEqual(
    admission.admitted.slice(1).map(({ value }) => value),
    visible.slice(0, 95).map(({ value }) => value),
    "visible objects retain stable nearest order after the pinned entry",
  );
  assert.equal(admission.dropped, 25,
    "only visible/pinned budget rejects count as dropped; frustum-culled residents do not");
});

test("game-object admission preserves input order across exact distance ties", () => {
  const tied = Array.from({ length: 110 }, (_, index) => ({
    value: index, distance: 12, pinned: false, visible: true,
  }));
  assert.deepEqual(
    selectGameObjectAdmission(tied, 96).admitted.map(({ value }) => value),
    Array.from({ length: 96 }, (_, index) => index),
  );
});

test("game-object admission keeps a visible top-K and reports only eligible budget rejects", () => {
  const candidates = [
    { value: "visible-far", distance: 30, pinned: false, visible: true },
    { value: "culled-near", distance: 1, pinned: false, visible: false },
    { value: "visible-near", distance: 2, pinned: false, visible: true },
    { value: "pinned", distance: 90, pinned: true, visible: false },
    { value: "visible-mid", distance: 20, pinned: false, visible: true },
  ];
  const before = structuredClone(candidates);
  const admission = selectGameObjectAdmission(candidates, 3);

  assert.deepEqual(
    admission.admitted.map(({ value }) => value),
    ["pinned", "visible-near", "visible-mid"],
    "pinned objects win the shared budget, then visible objects use nearest stable order",
  );
  assert.equal(admission.dropped, 1,
    "only visible/pinned candidates rejected by the budget count as dropped");
  assert.deepEqual(candidates, before, "admission does not mutate the resident candidate list");
});

test("static game-object bounds enclose a shifted rest sphere and fail open on invalid data", () => {
  assert.equal(conservativeGameObjectVisibilityRadius(
    { center: { x: 3, y: 4, z: 0 }, radius: 2 },
    2,
  ), 14, "rotation about the placement origin cannot escape the origin-centred sphere");
  assert.equal(conservativeGameObjectVisibilityRadius(
    { center: { x: Number.NaN, y: 0, z: 0 }, radius: 2 },
    1,
  ), undefined);
  assert.equal(conservativeGameObjectVisibilityRadius(
    { center: { x: 0, y: 0, z: 0 }, radius: -1 },
    1,
  ), undefined);
  assert.equal(conservativeGameObjectVisibilityRadius(
    { center: { x: 0, y: 0, z: 0 }, radius: 1 },
    Number.POSITIVE_INFINITY,
  ), undefined);
  assert.equal(conservativeGameObjectVisibilityRadius(
    { center: { x: 0, y: 0, z: 0 }, radius: Number.NaN },
    1,
  ), undefined);
  assert.equal(conservativeGameObjectVisibilityRadius(
    { center: { x: 0, y: Number.POSITIVE_INFINITY, z: 0 }, radius: 1 },
    1,
  ), undefined);
  assert.equal(conservativeGameObjectVisibilityRadius(
    { center: { x: 0, y: 0, z: 0 }, radius: 1 },
    0,
  ), undefined);
});

test("transport wire types are classified without path or metadata lookups", () => {
  const object = { fields: new Map() };
  assert.equal(gameObjectWireIsMovingTransport(object), false);
  object.fields.set(UPDATE_FIELDS.GAMEOBJECT_BYTES_1.offset, 11 << 8);
  assert.equal(gameObjectWireIsMovingTransport(object), true, "GAMEOBJECT_TYPE_TRANSPORT moves on a client path");
  object.fields.set(UPDATE_FIELDS.GAMEOBJECT_BYTES_1.offset, 15 << 8);
  assert.equal(gameObjectWireIsMovingTransport(object), true, "GAMEOBJECT_TYPE_MO_TRANSPORT is server-moved");
  for (const type of [0, 3, 10, 19, 32]) {
    object.fields.set(UPDATE_FIELDS.GAMEOBJECT_BYTES_1.offset, type << 8);
    assert.equal(gameObjectWireIsMovingTransport(object), false, `ordinary type ${type} is not a moving transport`);
  }
});

// ── 13.09 (09.12): the pass itself, from its own code ─────────────────────────────────────────────────────────────

const ADMISSION_MEMBERS = [
  "#updateGameObjects", "#refreshGameObjectAdmissionTrust", "#clearGameObjectAdmissionTrust",
  "#stampGameObjectAdmission", "#gameObjectVisibilityRadius", "#gameObjectFadeMeshes",
];

function harnessDependencies(budget) {
  return {
    ...transportAdmission, THREE, hypot2, UPDATE_FIELDS, GAMEOBJECT_RANGE: 100, GAMEOBJECT_BUDGET: budget,
    GAMEOBJECT_FRUSTUM_MARGIN: 1, gameObjectWireIsMovingTransport, unitSphereVisibleInFrustum,
    conservativeGameObjectVisibilityRadiusValues, legacyDecodedModelReplaced: () => false, fieldFloat, gameObjectNodeYaw,
    ...own,
  };
}

const geometry = new THREE.BoxGeometry(2, 2, 2);
geometry.computeBoundingSphere();
const MODEL = { wvm: { particleEmitters: [], ribbonEmitters: [], bounds: { min: [-1, -1, -1], max: [1, 1, 1], radius: 1.8 } } };

/**
 * The game-object pass on a camera at the origin looking down world +y (scene -z). Objects are named by display id;
 * every display resolves to its own model name and the one model above, so a built object is a trusted static WVM.
 */
async function gameObjectPass(budget, memberSource = source) {
  const log = [];
  // The candidate pass ends where the admission is selected: the log shows what ran before it.
  const select = (candidates, quota) => {
    log.push("classified");
    return transportAdmission.selectGameObjectAdmissionWithTransports(candidates, quota);
  };
  const Harness = await methodHarness(memberSource, "WorldRenderer3D", ADMISSION_MEMBERS,
    { ...harnessDependencies(budget), selectGameObjectAdmissionWithTransports: select });
  const h = withInertFields(new Harness());
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1_000);
  camera.lookAt(0, 0, -1);
  camera.updateMatrixWorld(true);
  const frustum = new THREE.Frustum();
  const intersects = frustum.intersectsObject.bind(frustum);
  frustum.intersectsObject = (mesh) => {
    log.push("frustum");
    return intersects(mesh);
  };
  const stamp = h.stampGameObjectAdmission;
  Object.assign(h, {
    gameObjectBuildBudget: { begin() {}, take: () => true, done() {} },
    selection: {}, camera, frustum, frustumMatrix: new THREE.Matrix4(), inputs: { hiddenGameObjects: new Set() },
    gameObjects: new Map(), gameObjectGroup: new THREE.Group(), gameObjectAnimations: new Map(),
    lingeringGameObjects: new Map(), gameObjectMetadataRevision: undefined, lingerUntil: () => undefined,
    buildGameObject(_placement, object, model, modelName) {
      log.push(`build ${object.guid}`);
      const node = new THREE.Group();
      const visual = new THREE.Mesh(geometry);
      node.add(visual);
      return { actual: model !== undefined, node, visual, model: modelName, wvm: model?.wvm, built: model ? { geometry } : undefined };
    },
    disposeGameObject(rendered) { log.push(`dispose ${rendered.model}`); },
    dropEffects(key) { log.push(`drop ${key}`); },
    placeGameObject(rendered, object) { log.push(`place ${object.guid}`); },
    stampGameObjectAdmission(...args) {
      log.push(`stamp ${args[1].guid} ${args[2]}`);
      return stamp.apply(this, args);
    },
    poseGameObject(_rendered, object) { log.push(`pose ${object.guid}`); },
    applyGameObjectOpacity(_rendered, _now, object) { log.push(`opacity ${object.guid}`); },
    clearWmoGroups(wmo) { log.push(`rooms off ${wmo.name}`); },
    updateWmoGroups() { log.push("rooms on"); },
    requestGameObjectPoses() { log.push("poses"); },
  });
  const objects = new Map();
  const put = (guid, x, y) => {
    const object = objects.get(guid) ?? {
      guid, typeId: 5, fields: new Map([[UPDATE_FIELDS.GAMEOBJECT_DISPLAYID.offset, Number(guid)]]),
      position: { x: 0, y: 0, z: 0, orientation: Number.NaN },
    };
    object.position.x = x;
    object.position.y = y;
    objects.set(guid, object);
    return object;
  };
  const metadata = new Map();
  const asked = [];
  const metadataSpy = { get(id) { asked.push(`metadata ${id}`); log.push(`metadata ${id}`); return metadata.get(id); } };
  const client = { model(name) { asked.push(`model ${name}`); log.push(`model ${name}`); return MODEL; } };
  const frame = (now = 1_000, paths = undefined) => {
    log.length = 0;
    asked.length = 0;
    h.updateGameObjects({ objects }, { x: 0, y: 0, z: 0 }, client, metadataSpy, 1, paths, now, 0.016);
  };
  return { h, log, asked, put, metadata, frame };
}

test("renderer gates game-object requests on visibility admission and keeps rejected residents warm", async () => {
  const pass = await gameObjectPass(2);
  const { h, log, asked, put, metadata, frame } = pass;
  for (const id of [1, 2, 3]) metadata.set(id, { model: `object${id}.m2` });
  put(1n, 0, 10); // ahead
  put(2n, 0, -5); // behind, the nearest
  put(3n, 0, 20); // ahead, the farthest
  frame();
  // Nothing is trusted yet: unknown silhouettes fail open, so the two nearest are admitted and built.
  assert.deepEqual([...h.gameObjects.keys()].sort(), [1n, 2n]);
  assert.equal(h.gameObjects.get(1n).admissionMetadataRevision, 1, "an admitted object records its admission identity");
  // Second frame: object 2 is trusted static bounds behind the camera and no longer takes a slot.
  h.gameObjectAnimations.set(2n, ["queued"]);
  frame();
  assert.equal(h.gameObjectsDrawn, 2, "draw telemetry equals the number of admitted objects");
  assert.equal(h.gameObjectsDropped, 0, "frustum-culled residents must not be reported as budget drops");
  assert.ok(h.gameObjects.has(3n), "the visible farther object takes the culled one's slot");
  const behind = h.gameObjects.get(2n);
  assert.equal(behind.node.visible, false, "frustum-culled and over-budget residents are hidden every frame");
  assert.equal(log.some((line) => line.startsWith("dispose") || line.startsWith("drop")), false,
    "warm residents preserve rig, effects and queued animation state");
  assert.deepEqual(h.gameObjectAnimations.get(2n), ["queued"]);
  assert.equal(asked.some((line) => line.endsWith(" 2") || line.endsWith("object2.m2")), false,
    "candidate classification resolves no metadata or model for a resident it does not admit");
  // Pins bypass visibility, never the resident range. (Object 3 is a building now: its unknown silhouette fails open.)
  h.gameObjects.get(3n).wmo = { name: "rooms of 3" };
  h.selection.target = { guid: 2n };
  frame();
  assert.equal(h.gameObjects.get(2n).node.visible, true, "the selected target receives game-object priority");
  assert.equal(h.gameObjectsDropped, 1, "a pinned target spends the budget; the visible farthest is the budget's reject");
  assert.equal(h.gameObjects.get(3n).node.visible, false, "an over-budget resident is hidden");
  assert.ok(log.includes("rooms off rooms of 3"), "hidden WMO residents release live room geometry without dropping their outer state");
  h.selection = { focus: { guid: 2n } };
  frame();
  assert.equal(h.gameObjects.get(2n).node.visible, true, "the selected focus receives game-object priority");
  put(2n, 0, -500);
  frame();
  assert.equal(h.gameObjects.has(2n), false, "target/focus priority does not extend game-object residency range");
  assert.ok(log.includes("dispose object2.m2") && log.includes("drop obj:2"), "only objects outside the distance-resident set are disposed");
  assert.equal(h.gameObjectAnimations.has(2n), false, "out-of-range disposal may drop the animation queue with the resident");
  // The spawn fade: stamped on first drawable content, reconciled on every admitted frame.
  assert.equal(h.gameObjects.get(1n).admittedAt, 1_000, "the spawn stamp is set on first drawable content");
  assert.ok(log.includes("opacity 1"), "every admitted frame reconciles the spawn fade");
});

test("candidate classification resolves no visual resource, path or resident before admission", async () => {
  // 13.09 (09.12): was a text pin that the candidate loop names no `metadata`, `client`, `paths`, `image(`, and calls
  // no build/place/pose/dispose/room member. Now: transport paths throw on any touch, and nothing but the admission
  // selection may happen before it.
  const { h, log, put, metadata, frame } = await gameObjectPass(1);
  for (const id of [1, 2, 3]) metadata.set(id, { model: `object${id}.m2` });
  put(1n, 0, 10);
  put(2n, 0, -5);
  put(3n, 0, 500); // outside the resident range
  const paths = new Proxy({}, { get(_target, key) { throw new Error(`paths.${String(key)} read`); },
    has() { throw new Error("paths probed"); } });
  for (let round = 0; round < 3; round += 1) {
    frame(1_000 + round, paths);
    assert.equal(log[0], "classified", `nothing resolves or mutates before admission (round ${round}: ${log.join(", ")})`);
  }
  assert.ok(h.gameObjects.size > 0, "the pass ran through admission to the admitted loop");
});

test("an admitted game object is placed, stamped, culled on a fresh matrix and posed, in that order", async () => {
  const { h, log, put, metadata, frame } = await gameObjectPass(4);
  metadata.set(1, { model: "door.m2" });
  put(1n, 0, 10);
  frame();
  // A rig: its mesh's world matrix is composed after the placement and before the frustum test.
  const rendered = h.gameObjects.get(1n);
  const mesh = new THREE.Mesh(geometry);
  rendered.node.add(mesh);
  const compose = mesh.updateWorldMatrix.bind(mesh);
  mesh.updateWorldMatrix = (parents, children) => {
    log.push(`matrix ${parents} ${children}`);
    compose(parents, children);
  };
  rendered.skinned = { mesh };
  frame();
  const order = log.filter((line) => /^(place|stamp|matrix|frustum|pose)/.test(line));
  assert.deepEqual(order, ["place 1", "stamp 1 door.m2", "matrix true false", "frustum", "pose 1"],
    "the live scale is applied before admission is stamped; placement, fresh-matrix frustum admission and pose follow");
});

test("game-object admission stamps only the current model identity and resets transport phase on entry changes", async () => {
  const Harness = await methodHarness(source, "WorldRenderer3D", ADMISSION_MEMBERS.slice(1), harnessDependencies(96));
  const h = withInertFields(new Harness());
  h.gameObjects = new Map();
  const object = { guid: 1n, fields: new Map([[UPDATE_FIELDS.GAMEOBJECT_DISPLAYID.offset, 7]]) };
  const trusted = () => ({ actual: true, model: "door.m2", wvm: MODEL.wvm, built: { geometry } });
  // The stamp: only a resolved model of the current display is proof.
  h.gameObjectMetadataRevision = 3;
  const stale = { ...trusted(), admissionDisplayId: 6, admissionScale: 1, admissionEntry: 0, admissionMetadataRevision: 2 };
  h.stampGameObjectAdmission(stale, object, undefined, undefined);
  for (const field of ["admissionDisplayId", "admissionScale", "admissionEntry", "admissionMetadataRevision"]) {
    assert.equal(stale[field], undefined, `an unresolved model identity clears its whole stale proof (${field})`);
  }
  const older = trusted();
  h.stampGameObjectAdmission(older, object, "door-new.m2", MODEL);
  assert.equal(older.admissionDisplayId, undefined, "admission rejects a retained model from an older display revision");
  const current = trusted();
  h.stampGameObjectAdmission(current, object, "door.m2", MODEL);
  assert.deepEqual([current.admissionDisplayId, current.admissionScale, current.admissionEntry, current.admissionMetadataRevision],
    [7, 1, 0, 3], "admission stamps carry the current display, scale, entry and metadata revision");
  // The radius reads only that proof: anything that differs from it fails open.
  assert.ok(h.gameObjectVisibilityRadius(object, current) > 0, "a current stamp makes static culling available");
  h.gameObjectMetadataRevision = 4;
  assert.equal(h.gameObjectVisibilityRadius(object, current), undefined,
    "candidate culling requires a stamp from the current metadata revision");
  h.gameObjectMetadataRevision = 3;
  object.fields.set(UPDATE_FIELDS.GAMEOBJECT_DISPLAYID.offset, 8);
  assert.equal(h.gameObjectVisibilityRadius(object, current), undefined, "a display change cannot reuse stale retained bounds");
  object.fields.set(UPDATE_FIELDS.GAMEOBJECT_DISPLAYID.offset, 7);
  object.fields.set(UPDATE_FIELDS.OBJECT_FIELD_ENTRY.offset, 9);
  assert.equal(h.gameObjectVisibilityRadius(object, current), undefined, "nor a transport entry change");
  object.fields.delete(UPDATE_FIELDS.OBJECT_FIELD_ENTRY.offset);
  for (const [why, changed] of [
    ["absent residents fail open", undefined],
    ["loading/empty residents fail open", { ...current, actual: false }],
    ["composite WMO silhouettes fail open", { ...current, wmo: {} }],
    ["legacy silhouettes fail open", { ...current, legacyGeometry: {} }],
    ["rigged animation cannot use static rest bounds", { ...current, skinned: {} }],
    ["separately rendered emitters cannot be enclosed by mesh geometry",
      { ...current, wvm: { ...MODEL.wvm, particleEmitters: [{}] } }],
    ["malformed bounds fail open instead of culling", { ...current, wvm: { ...MODEL.wvm, bounds: { min: [0, 0, Number.NaN], max: [1, 1, 1], radius: 1 } } }],
  ]) assert.equal(h.gameObjectVisibilityRadius(object, changed), undefined, why);
  const moving = { ...object, fields: new Map([...object.fields, [UPDATE_FIELDS.GAMEOBJECT_BYTES_1.offset, 11 << 8]]) };
  assert.equal(h.gameObjectVisibilityRadius(moving, current), undefined, "moving transports fail open from current wire data");
  // Allocation in the candidate hot path, by text (a behaviour test cannot see an allocation).
  const radius = squeezed(await rendererMember("#gameObjectVisibilityRadius"));
  assert.equal(radius.includes("constcenter={"), false,
    "trusted static admission must not allocate a temporary center for every resident every frame");
  assert.equal(radius.includes("conservativeGameObjectVisibilityRadius({"), false,
    "trusted static admission must not allocate temporary sphere wrappers in the candidate hot path");

  // A display id remapped by a metadata revision clears its stale proof; the same model keeps it, now current.
  const remapped = { ...trusted(), admissionDisplayId: 7, admissionMetadataRevision: 3 };
  const kept = { ...trusted(), admissionDisplayId: 8, admissionMetadataRevision: 3 };
  h.gameObjects = new Map([[1n, remapped], [2n, kept]]);
  h.refreshGameObjectAdmissionTrust(new Map([[7, { model: "other.m2" }], [8, { model: "door.m2" }]]), 5);
  assert.equal(remapped.admissionDisplayId, undefined, "an unresolved or remapped display clears its stale bounds");
  assert.equal(kept.admissionMetadataRevision, 5, "a changed cache revision revalidates each stamped display mapping");
  h.refreshGameObjectAdmissionTrust(undefined, undefined);
  assert.equal(kept.admissionDisplayId, undefined, "no revision, no trust");
  // ...and the revision is refreshed before the candidate pass classifies anything.
  const update = await rendererMember("#updateGameObjects");
  assert.ok(update.indexOf("this.#refreshGameObjectAdmissionTrust(") < update.indexOf("for (const object of state.objects.values())"),
    "metadata revision changes refresh retained trust before visibility classification");

  // 22.10 ARC-2 S2b: both paths push the client to one lookups builder, which reads the rows and the revision.
  assert.ok(squeezed(await readSource("browser/game/RenderLookupsBuilder.ts")).includes("gameObjectDisplayRevision=sources.gameObjectMetadata?.revision"),
    "the pushed lookups carry the metadata revision beside the rows");
  assert.ok(squeezed(await readSource("browser/game/Loop.ts")).includes("gameObjectMetadata:game.gameObjectMetadata"),
    "the live draw path supplies the metadata revision");
  assert.ok(squeezed(await readSource("browser/bench/LiveFormalRenderBenchmarkHost.ts")).includes("gameObjectMetadata:resources.gameObjectMetadata"),
    "the formal replay draw path supplies the same metadata revision contract");

  // OBJECT_FIELD_ENTRY keys transport paths: a changed entry restarts the phase and is installed before the path
  // lookup (`#placeGameObject` from its own code).
  const Place = await methodHarness(source, "WorldRenderer3D", ["#placeGameObject"], { ...own, UPDATE_FIELDS });
  const place = withInertFields(new Place());
  const pathsAsked = [];
  const rendered = { node: new THREE.Group(), entry: 4, phaseAt: 10, phaseMs: 20 };
  const onPath = { fields: new Map([[UPDATE_FIELDS.OBJECT_FIELD_ENTRY.offset, 9]]) };
  place.placeGameObject(rendered, onPath, { x: 1, y: 2, z: 3, orientation: Number.NaN },
    { path(entry) { pathsAsked.push(entry); return undefined; } }, 0);
  assert.equal(rendered.entry, 9, "the current transport entry is installed");
  assert.equal(rendered.phaseAt, undefined, "entry changes restart transport phase acquisition");
  assert.equal(rendered.phaseMs, undefined, "entry changes discard the old transport phase");
  assert.deepEqual(pathsAsked, [9], "before path lookup");
  assert.deepEqual(rendered.node.position.toArray(), [1, 3, -2]);
});

test("game-object effects skip warm-hidden residents before emitter admission", async () => {
  // The pass is a `forEach` callback, so its guard leaves with `return;`: the hidden node is one of its terms, and the
  // guard comes before the entry is built and pushed.
  const effects = await rendererMember("#updateEffects");
  const objects = effects.slice(effects.indexOf("this.#gameObjects.forEach((rendered, guid) =>"));
  assert.ok(objects.length < effects.length, "effects has a distinct game-object pass");
  const guard = alternativeTerms(ifCondition(objects, "!rendered.node.visible"));
  assert.equal(guard[0], "!rendered.node.visible", "warm-hidden residents are rejected first");
  assert.ok(guard.some((term) => term.includes("rendered.wvm.particleEmitters")), "the guard covers emitter-bearing game objects");
  assert.ok(objects.indexOf("if (!rendered.node.visible") < objects.indexOf("const distance"),
    "warm-hidden residents are rejected before emitter, distance, or wanted-list work");
});

test("admitted game objects ease in over the spawn window instead of popping", async () => {
  // The stamp on first drawable content and the per-frame reconcile are behaviour in «renderer gates game-object
  // requests…» above. 15.11 (6.11, fade9): the byte walk of Wow.exe (GameObjectSpawnFade.ts).
  assert.ok(squeezed(await rendererMember("#applyGameObjectOpacity")).includes("gameObjectSpawnAlpha(rendered.admittedAt,now,"),
    "the fade is the original's byte walk to the object's alpha");
  const Fade = await methodHarness(source, "WorldRenderer3D", ["#gameObjectFadeMeshes"], { THREE });
  const fade = new Fade();
  const mesh = new THREE.Mesh(geometry);
  assert.deepEqual(fade.gameObjectFadeMeshes({ wmo: {}, visual: mesh }), [],
    "WMO game objects skip the fade rather than cloning dozens of room materials");
  assert.deepEqual(fade.gameObjectFadeMeshes({ skinned: { mesh } }), [mesh], "only the rigged or single static mesh fades");
  assert.deepEqual(fade.gameObjectFadeMeshes({ visual: mesh }), [mesh]);
  assert.deepEqual(fade.gameObjectFadeMeshes({ visual: new THREE.Group() }), []);
  assert.deepEqual(callArguments(await rendererMember("#disposeGameObject"), "returnBorrowedMaterials"), ["rendered.opacityBorrows"],
    "disposal hands shared material arrays back before the node goes away");
});
