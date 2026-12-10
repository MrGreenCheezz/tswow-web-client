import assert from "node:assert/strict";
import test from "node:test";

import * as THREE from "three";

import { SHADOW_CASTER_PRUNE_FRAMES, ShadowCasterList } from "../dist/code/browser/lighting/ShadowCasterList.js";
import {
  SCENERY_FAR_SHADOW_MIN_RADIUS, SCENERY_SHADOW_CAST, SCENERY_SHADOW_FAR, SCENERY_SHADOW_MIN_RADIUS,
  SCENERY_SHADOW_RECEIVE, sceneryShadowFlags, sceneryShadowsWanted,
} from "../dist/code/browser/lighting/SceneryShadowFlags.js";
import { anyPosedFar } from "../dist/code/browser/environment/SceneryFarPosed.js";
import { LIGHTING_QUALITY_COMPARISON } from "../dist/code/browser/lighting/LightingQuality.js";
import {
  assertEverySiteHooked, assertGuard, assertOrder, assignedExpression, callArguments, methodHarness, rendererMember,
  rendererSource, withInertFields,
} from "./source-pins.mjs";

const CAST = SCENERY_SHADOW_CAST;
const RECEIVE = SCENERY_SHADOW_RECEIVE;
const FAR = SCENERY_SHADOW_FAR;

// The closure `#syncSceneryShadows` ran over every mesh before P2-02a, written out by hand.
function before(eligibleMaterials, radius, wanted, include, cascades) {
  const eligible = wanted && include && eligibleMaterials;
  const casts = eligible && radius >= 1.5;
  const far = casts && cascades && radius >= 3;
  return (casts ? CAST : 0) | (eligible ? RECEIVE : 0) | (far ? FAR : 0);
}

test("the thresholds are the renderer's", () => {
  assert.equal(SCENERY_SHADOW_MIN_RADIUS, 1.5);
  assert.equal(SCENERY_FAR_SHADOW_MIN_RADIUS, 3);
});

test("P2-02b: an instanceable copy reaches the cached cascade by its unscaled radius", () => {
  // Geometry radius 4 at scale 0.6: casts (2.4), and is far like its bucket (4), not by its own 2.4.
  assert.equal(sceneryShadowFlags({ eligible: true, radius: 2.4, farRadius: 4 }, true, true, true), RECEIVE | CAST | FAR);
  // Geometry radius 2.5 at scale 1.5: its bucket is not far, so neither is the copy.
  assert.equal(sceneryShadowFlags({ eligible: true, radius: 3.75, farRadius: 2.5 }, true, true, true), RECEIVE | CAST);
  assert.equal(sceneryShadowFlags({ eligible: true, radius: 1, farRadius: 4 }, true, true, true), RECEIVE, "a copy too small to cast is not far either");
  assert.equal(sceneryShadowFlags({ eligible: true, radius: 2, farRadius: undefined }, true, true, true), RECEIVE | CAST);
});

test("radius thresholds: casting from 1.5 yards, the cached cascade from 3 with cascades on", () => {
  const at = (radius, cascades = true) => sceneryShadowFlags({ eligible: true, radius }, true, true, cascades);
  assert.equal(at(1.49), RECEIVE, "a crate receives but does not cast");
  assert.equal(at(SCENERY_SHADOW_MIN_RADIUS), RECEIVE | CAST, "the threshold itself casts");
  assert.equal(at(2.99), RECEIVE | CAST);
  assert.equal(at(SCENERY_FAR_SHADOW_MIN_RADIUS), RECEIVE | CAST | FAR, "the far threshold itself is far");
  assert.equal(at(40, false), RECEIVE | CAST, "no cascades, no cached cascade");
  assert.equal(at(Number.NaN), RECEIVE, "an unknown radius never casts");
});

test("off, excluded or ineligible meshes carry no flag at all", () => {
  for (const radius of [0, 2, 10]) {
    assert.equal(sceneryShadowFlags({ eligible: true, radius }, false, true, true), 0, "leaf off clears all three");
    assert.equal(sceneryShadowFlags({ eligible: true, radius }, true, false, true), 0, "a WMO placement casts through stand-ins only");
    assert.equal(sceneryShadowFlags({ eligible: false, radius }, true, true, true), 0, "translucent or unlit");
  }
});

test("the same answer as the pre-P2-02a closure on every input", () => {
  let checked = 0;
  for (const eligible of [false, true]) {
    for (const wanted of [false, true]) {
      for (const include of [false, true]) {
        for (const cascades of [false, true]) {
          for (const radius of [0, 0.5, 1.4999, 1.5, 1.5001, 2.9999, 3, 3.0001, 12, Number.NaN, Infinity]) {
            assert.equal(sceneryShadowFlags({ eligible, radius }, wanted, include, cascades),
              before(eligible, radius, wanted, include, cascades),
              JSON.stringify({ eligible, radius, wanted, include, cascades }));
            checked++;
          }
        }
      }
    }
  }
  assert.equal(checked, 176);
});

// 13.09 (09.12): the renderer's members below run as they are (`methodHarness`), with the collaborators the rule
// reads set by hand and every other field inert.
async function harness(names, dependencies = {}, source) {
  const Harness = await methodHarness(source ?? await rendererSource(), "WorldRenderer3D", names, dependencies);
  return withInertFields(new Harness());
}

test("11.10: the comparison level keeps the account's world-shadow leaf; the other levels take the profile's copy", async () => {
  // The live recording of 11.10 (lighting quality 3, leaf on): the cached cascade rendered 333 times
  // with no draw, because the classic look cleared the profile's copy of the leaf.
  assert.equal(sceneryShadowsWanted(true, true, false, 512, false), true, "comparison level, leaf on");
  assert.equal(sceneryShadowsWanted(true, false, false, 512, false), false, "comparison level, leaf off");
  assert.equal(sceneryShadowsWanted(true, false, true, 512, false), false, "the cleared copy is not read there");
  assert.equal(sceneryShadowsWanted(false, true, false, 512, false), false, "quality 0 to 2 read the profile's copy");
  assert.equal(sceneryShadowsWanted(false, false, true, 1024, false), true);
  assert.equal(sceneryShadowsWanted(true, true, true, 0, false), false, "no map, no casters");
  assert.equal(sceneryShadowsWanted(false, true, true, 1024, true), false, "an interior-only room suppresses the sun");
  assert.equal(sceneryShadowsWanted(true, true, true, 512, true), false);

  // The renderer's own question hands its state to the rule in the rule's order (was a whole-statement regex).
  const asked = await harness(["#sceneryShadowsWanted"], { sceneryShadowsWanted, LIGHTING_QUALITY_COMPARISON });
  const state = (quality, requested, profile, mapSize = 512, interior = undefined) => Object.assign(asked, {
    lightingProfile: { quality, shadowMapSize: mapSize },
    cinematicRequested: requested === undefined ? undefined : { sceneryShadows: requested },
    cinematic: { profile: { sceneryShadows: profile } },
    interiorLight: interior,
  });
  state(LIGHTING_QUALITY_COMPARISON, true, false);
  assert.equal(asked.sceneryShadowsWanted(), true, "the comparison level reads the account's leaf");
  state(LIGHTING_QUALITY_COMPARISON, false, true);
  assert.equal(asked.sceneryShadowsWanted(), false, "and not the profile's copy");
  state(LIGHTING_QUALITY_COMPARISON, undefined, true);
  assert.equal(asked.sceneryShadowsWanted(), false, "no request is no leaf");
  state(1, false, true);
  assert.equal(asked.sceneryShadowsWanted(), true, "other levels read the profile's copy");
  state(1, false, true, 0);
  assert.equal(asked.sceneryShadowsWanted(), false, "the map size is passed");
  state(1, false, true, 512, {});
  assert.equal(asked.sceneryShadowsWanted(), false, "a room light is passed");
});

test("11.10: a profile or quality change that flips the answer re-walks the world at once", async () => {
  const applied = await harness(["#applyCinematicProfile"], { cinematicProfileFor: (_quality, requested) => requested });
  const forced = [];
  const run = ({ before, next, wanted, applied: was }) => {
    forced.length = 0;
    Object.assign(applied, {
      lightingProfile: { quality: 1 },
      cinematicRequested: next,
      cinematic: { profile: before, setProfile(profile) { this.profile = profile; return false; }, settle() {} },
      liquidMaterials: new Map(),
      sceneryShadowsWanted: () => wanted,
      sceneryShadowsApplied: was,
      syncSceneryShadows: (force) => forced.push(force),
    });
    applied.applyCinematicProfile();
    return [...forced];
  };
  assert.deepEqual(run({ before: { sceneryShadows: false }, next: { sceneryShadows: true }, wanted: false, applied: false }), [true],
    "the leaf flipped");
  assert.deepEqual(run({ before: { sceneryShadows: true }, next: { sceneryShadows: true }, wanted: true, applied: false }), [true],
    "the answer flipped (the comparison level reads the account's leaf)");
  assert.deepEqual(run({ before: { sceneryShadows: true }, next: { sceneryShadows: true }, wanted: true, applied: true }), [],
    "nothing changed, nothing walked");
});

/** `#syncSceneryShadows` over one placement, one instance bucket and one terrain tile. */
async function syncScenery(source) {
  const sync = await harness(["#syncSceneryShadows", "#noteFarRendered"], { SHADOW_FAR_LAYER: 3 }, source);
  const walks = { placements: [], instances: [], invalidated: 0, terrainSets: 0 };
  const terrainMesh = { id: 7, castShadow: false, layers: new THREE.Layers() };
  Object.assign(sync, {
    wanted: false,
    sceneryShadowsWanted: () => sync.wanted,
    sceneryShadowsApplied: false,
    sceneryShadowFrame: 0,
    sunCascades: { active: true, invalidateFar: () => walks.invalidated++ },
    environment: new Map([[1, { placement: 1 }]]),
    instances: new Map([[1, { mesh: { bucket: 1 } }]]),
    sceneryShadowsForPlacement: (rendered, wanted, cascades) => walks.placements.push([wanted, cascades]),
    sceneryShadowsForInstance: (mesh, wanted, cascades) => walks.instances.push([wanted, cascades]),
    groundCoverMeshes: new Map(),
    terrains: new Map([[1, { mesh: terrainMesh }]]),
    horizon: undefined,
    shadowCasters: { set: (mesh) => { if (mesh === terrainMesh) walks.terrainSets++; } },
    sceneryFarDirty: false,
    sceneryFarFold: 0, sceneryFarCount: 0, sceneryTerrainFold: 0,
    sceneryFarDrawnFold: 0, sceneryFarDrawnCount: 0, sceneryTerrainDrawnFold: 0,
  });
  const step = (state, force = false) => {
    Object.assign(sync, state);
    walks.placements.length = 0;
    walks.instances.length = 0;
    walks.invalidated = 0;
    walks.terrainSets = 0;
    sync.syncSceneryShadows(force);
    return { placements: walks.placements.length, instances: walks.instances.length,
      invalidated: walks.invalidated, terrainSets: walks.terrainSets, applied: sync.sceneryShadowsApplied };
  };
  return { sync, walks, terrainMesh, step };
}

test("the environment is walked only on a transition, not on the thirtieth light push", async () => {
  const { sync, walks, terrainMesh, step } = await syncScenery();
  // Never applied and not wanted: nothing at all, not even the cadence counter.
  assert.deepEqual(step({ wanted: false, sceneryShadowsApplied: false, sceneryShadowFrame: 0 }),
    { placements: 0, instances: 0, invalidated: 0, terrainSets: 0, applied: false });
  assert.equal(sync.sceneryShadowFrame, 0);
  // Switching on waits for the cadence as before (a flickering room light costs one walk per thirty pushes).
  assert.deepEqual(step({ wanted: true, sceneryShadowFrame: 0 }), { placements: 0, instances: 0, invalidated: 0, terrainSets: 0, applied: false });
  const on = step({ wanted: true, sceneryShadowFrame: 29 });
  assert.equal(on.placements, 1, "the thirtieth push walks every placement once");
  assert.equal(on.instances, 1, "and every instance bucket once");
  assert.equal(on.applied, true);
  assert.deepEqual(walks.placements, [[true, true]], "with the new answer and the cascades' state");
  // Applied and still wanted: the terrain stays on the cadence, the environment is not walked again.
  const steady = step({ sceneryShadowFrame: 59 });
  assert.equal(steady.placements + steady.instances, 0, "no second, unguarded environment walk");
  assert.equal(steady.terrainSets, 1, "the terrain stays on the cadence");
  assert.equal(terrainMesh.castShadow, true);
  // Switching off and forced syncs are immediate.
  assert.equal(step({ sceneryShadowFrame: 0 }, true).placements, 1, "a forced sync walks");
  const off = step({ wanted: false, sceneryShadowFrame: 0 });
  assert.equal(off.placements, 1, "switching off does not wait for the cadence");
  assert.equal(off.applied, false);
  assert.equal(terrainMesh.castShadow, false);
});

test("P2-02b: a change of the scenery in the cached cascade since its last render re-renders it on the cadence", async () => {
  const { sync, step } = await syncScenery();
  assert.equal(step({ wanted: true, sceneryShadowsApplied: true, sceneryShadowFrame: 29 }).invalidated, 1,
    "the terrain fold differs from what the cascade drew");
  sync.noteFarRendered();
  assert.equal(sync.sceneryTerrainDrawnFold, sync.sceneryTerrainFold, "a render notes what it drew");
  assert.equal(step({ sceneryShadowFrame: 59 }).invalidated, 0, "nothing changed since the render");
  assert.equal(step({ sceneryShadowFrame: 59, sceneryFarFold: 5 }).invalidated, 1, "a fold changed");
  sync.noteFarRendered();
  assert.equal(sync.sceneryFarDrawnFold, 5);
  assert.equal(step({ sceneryShadowFrame: 59, sceneryFarCount: 2 }).invalidated, 1, "the count changed");
  sync.noteFarRendered();
  assert.equal(sync.sceneryFarDrawnCount, 2);
  assert.equal(step({ sceneryShadowFrame: 59, sceneryFarDirty: true }).invalidated, 1, "a mark no fold sees");
  assert.equal(sync.sceneryFarDirty, false, "the mark is spent");
  assert.equal(step({ sceneryShadowFrame: 59 }).invalidated, 0);
  // An owner that came and went between two renders leaves the cascade as it was.
  sync.sceneryFarFold = 9;
  step({ sceneryShadowFrame: 59 });
  assert.equal(step({ sceneryShadowFrame: 59, sceneryFarFold: 5 }).invalidated, 0, "against the last render, not the last reconcile");
  assert.deepEqual(callArguments(await rendererSource(), "this.#sunCascades.setFarRenderListener"), ["this.#noteFarRendered"],
    "the cascade reports its renders to the renderer");
});

test("P2-02a: the far set folds an owner once and forgets it exactly", async () => {
  const far = await harness(["#noteSceneryFar", "#forgetSceneryFar"]);
  Object.assign(far, { sceneryFarOwners: new WeakMap(), sceneryFarAnimated: new WeakSet(), sceneryFarFold: 0, sceneryFarCount: 0 });
  const owner = {};
  far.noteSceneryFar(owner, 12, true, true);
  far.noteSceneryFar(owner, 12, true, true);
  assert.equal(far.sceneryFarCount, 1, "an owner is noted once");
  assert.notEqual(far.sceneryFarFold, 0);
  assert.equal(far.sceneryFarAnimated.has(owner), true, "a rigged owner is marked animated");
  far.noteSceneryFar(owner, 12, false);
  assert.equal(far.sceneryFarCount, 0, "not far any more: forgotten");
  assert.equal(far.sceneryFarFold, 0, "the fold returns to what it was");
  assert.equal(far.sceneryFarAnimated.has(owner), false, "and the animated mark goes with it");
});

test("every place scenery joins the scene flags it, and every place it leaves reports the cached cascade", async () => {
  assertOrder(await rendererMember("#updateEnvironment"),
    ["this.#assignEnvironmentInstance(rendered, object, visual, model)", "this.#sceneryShadowsForPlacement(rendered)"],
    "a built placement, after its matrices");
  const growth = await rendererMember("#updateVegetationGrowth");
  assertOrder(growth, ["this.#growingVegetation--", "this.#assignEnvironmentInstance(", "this.#sceneryFarDirty = true",
    "this.#sceneryShadowsForPlacement(rendered)"], "a settled tree, after its instance key");
  assertGuard(growth, "this.#sceneryFarDirty = true", ["this.#sceneryFarOwners.has(rendered)"], "one already far re-renders the cached map");
  assertOrder(growth, ["node.updateMatrixWorld(true)", "this.#sceneryShadowsForPlacement("], "after its full-size world matrix");
  assertOrder(await rendererMember("#updateInstances"), [".add(mesh)", "this.#sceneryShadowsForInstance(mesh)"], "a fresh instance bucket");
  const rooms = await rendererMember("#updateWmoGroups");
  assertOrder(rooms, ["node.add(rendered.mesh)", "this.#syncWmoRoomShadow(placed, index, rendered, true, this.#sunCascades.active)"],
    "a room hung on a placed building");
  assertGuard(rooms, "this.#syncWmoRoomShadow(", ["staticEnvironment", "this.#sceneryShadowsApplied"], "placed buildings only, once applied");
  assertEverySiteHooked(rooms, "node.remove(built.mesh)", "this.#releaseWmoRoomShadow(built.mesh)", "every room detach");
  assertEverySiteHooked(await rendererMember("#clearWmoGroups"), "node.remove(mesh)", "this.#releaseWmoRoomShadow(mesh)", "a cleared building");
  assert.deepEqual(callArguments(await rendererMember("#disposeEnvironment"), "this.#forgetSceneryFar"), ["rendered"]);

  // A detached room's stand-in leaves the caster list at once, and the far set with it.
  const release = await harness(["#releaseWmoRoomShadow"]);
  const mesh = {};
  const proxy = {};
  const calls = [];
  Object.assign(release, {
    forgetSceneryFar: (owner) => calls.push(["forget", owner]),
    wmoHeldFar: new Map([[mesh, 3]]),
    wmoShadowProxies: new Map([[mesh, proxy]]),
    shadowCasters: { set: (object, casts) => calls.push(["set", object, casts]) },
  });
  release.releaseWmoRoomShadow(mesh);
  assert.deepEqual(calls, [["forget", mesh], ["set", proxy, false]]);
  assert.equal(release.wmoHeldFar.has(mesh), false);

  // P2-02b: instance buckets are not far owners (their placements are), so a rebuild is no change.
  const noted = [];
  const flags = await harness(["#sceneryShadowsForPlacement", "#sceneryShadowsForInstance"]);
  Object.assign(flags, {
    sceneryShadowsApplied: true,
    sunCascades: { active: true },
    applySceneryShadowFlags: () => true,
    noteSceneryFar: (...args) => noted.push(args),
    syncWmoShadows: () => {},
  });
  flags.sceneryShadowsForInstance({});
  assert.deepEqual(noted, [], "an instance bucket is no far owner");

  // A room folds under its building and group, not its fresh mesh.
  const room = await harness(["#syncWmoRoomShadow"], { THREE });
  const fold = [];
  const roomMesh = { material: new THREE.MeshBasicMaterial(), parent: { id: 5 }, castShadow: false, receiveShadow: false };
  Object.assign(room, {
    wmoShadowProxies: new Map([[roomMesh, { castShadow: false, visible: false }]]),
    environment: new Map(),
    shadowCasters: { set() {} },
    noteSceneryFar: (...args) => fold.push(args),
  });
  room.syncWmoRoomShadow({ visualId: 1, model: { groups: [undefined, undefined, { indoor: false }] } }, 2, { mesh: roomMesh }, true, true);
  assert.deepEqual(fold, [[roomMesh, 5 * 4096 + 2, true]]);

  // A tree hidden mid-growth is flagged at the size it stopped at.
  const admitted = await harness(["#setEnvironmentAdmitted"]);
  const placed = [];
  const growing = { admitted: true, growthStartedAt: 4, node: { visible: true } };
  const interior = { admitted: true, interior: true, node: { visible: true } };
  Object.assign(admitted, {
    sceneryFarOwners: new WeakMap([[growing, 1], [interior, 2]]),
    sceneryFarDirty: false,
    plainShown: new Set(),
    sceneryShadowsForPlacement: (rendered) => placed.push(rendered),
  });
  admitted.setEnvironmentAdmitted(growing, false);
  assert.equal(admitted.sceneryFarDirty, true, "one already far re-renders the cached map");
  assert.deepEqual(placed, [growing]);
  admitted.sceneryFarDirty = false;
  admitted.setEnvironmentAdmitted(interior, false);
  admitted.setEnvironmentAdmitted(interior, true);
  assert.equal(admitted.sceneryFarDirty, false, "interior admission is left to the interval: the city orbit flips it on every reconcile");
});

test("scenery joins the scene at exactly the three hooked sites", async () => {
  // A new site adding placements, instance buckets or rooms needs its flagging helper: the caster
  // list drops an entry detached for SHADOW_CASTER_PRUNE_FRAMES and no cadence re-sets scenery now.
  // 13.09 (09.12): every such site, wherever it is, must be hooked (was a count of sites).
  const source = await rendererSource();
  assertEverySiteHooked(source, /(?:#environmentGroup|#animatedEnvironmentGroup)\)?\.add\(/, "this.#sceneryShadowsForPlacement(", "a placement attach site");
  assertEverySiteHooked(source, /(?:#instanceGroup|#localLightInstanceGroup)\)?\.add\(/, "this.#sceneryShadowsForInstance(", "an instance bucket attach site");
  assertEverySiteHooked(source, /node\.add\(rendered\.mesh\);/, "this.#syncWmoRoomShadow(", "a room attach site");
});

test("the caster list forgets an entry detached for the prune interval until it is set again", () => {
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  scene.add(mesh);
  const list = new ShadowCasterList();
  list.set(mesh, true);
  list.beginFrame(scene);
  assert.equal(list.stats.emitted, 1);
  scene.remove(mesh);
  for (let frame = 0; frame < SHADOW_CASTER_PRUNE_FRAMES; frame++) list.beginFrame(scene);
  assert.equal(list.has(mesh), false, "pruned after the interval");
  scene.add(mesh);
  list.beginFrame(scene);
  assert.equal(list.stats.emitted, 0, "hung back without `set`, it casts nothing: the hooks above are what re-set scenery");
  list.set(mesh, true);
  list.beginFrame(scene);
  assert.equal(list.stats.emitted, 1);
});

test("a posed rigged far placement keeps the cached cascade on its frame interval", async () => {
  const placement = await harness(["#sceneryShadowsForPlacement"]);
  const noted = [];
  Object.assign(placement, {
    sceneryShadowsApplied: true,
    sunCascades: { active: true },
    applySceneryShadowFlags: () => true,
    noteSceneryFar: (...args) => noted.push(args),
  });
  const rigged = { node: { id: 21 }, skinned: {} };
  placement.sceneryShadowsForPlacement(rigged);
  placement.sceneryShadowsForPlacement({ node: { id: 22 } });
  assert.deepEqual(noted, [[rigged, 21, true, true], [noted[1][0], 22, true, false]], "a rigged placement is noted animated, by its node's id");

  assertOrder(await rendererMember("#syncSun"), ["this.#sunCascades.setFarAnimated(this.#sceneryFarPosed)", "this.#sunCascades.update("],
    "the cascades hear of a moving far caster before they place themselves");
  // Only rigs actually posed this frame, not every retained one.
  const a = { rendered: {} };
  const b = { rendered: {} };
  const animated = new WeakSet([b.rendered]);
  assert.equal(anyPosedFar([a, b], 2, animated), true);
  assert.equal(anyPosedFar([a, b], 1, animated), false, "a retained rig past the posing budget does not count");
  assert.equal(anyPosedFar([], 0, animated), false);
  assert.deepEqual(callArguments(await rendererMember("#poseDoodads"), "anyPosedFar"),
    ["posed", "this.#doodadsPosed", "this.#sceneryFarAnimated"]);
  assertOrder(await rendererMember("#poseDoodads"), ["this.#doodadsPosed = ", "anyPosedFar("], "after the budget is set");
});

test("the cached map's other blind spots are marked", async () => {
  const repair = await rendererMember("#commitTerrainRepair");
  assertGuard(repair, "this.#sunCascades.invalidateFar()", ["rendered.mesh.castShadow", "rendered.mesh.layers.isEnabled(SHADOW_FAR_LAYER)"],
    "a repaired tile keeps its mesh");
  assertOrder(repair, ["rendered.mesh.geometry = geometry", "this.#sunCascades.invalidateFar()"], "after its new ground");

  const rooms = await rendererMember("#updateWmoGroups");
  assert.equal(assignedExpression(rooms, "const heldFar"), "rendered.mesh.visible ? undefined : this.#sceneryFarOwners.get(rendered.mesh)",
    "a room held until warm (hidden) is out of the far set");
  assertGuard(rooms, "this.#forgetSceneryFar(rendered.mesh)", ["heldFar !== undefined"], "a held room");
  assertOrder(rooms, ["this.#holdWmoGroupUntilWarm(rendered.mesh)", "const heldFar", "this.#forgetSceneryFar(rendered.mesh)",
    "this.#wmoHeldFar.set(rendered.mesh, heldFar)"], "held, then out of the far set");

  // And joins it when shown.
  const warm = await harness(["#releaseWarmWmoGroups"], { WMO_WARM_HOLD_FRAMES: 30 });
  const shown = { parent: {}, visible: false };
  const shownNoProxy = { parent: {}, visible: false };
  const waiting = { parent: {}, visible: false };
  const joined = [];
  Object.assign(warm, {
    wmoWarmHolds: new Map([[shown, 30], [shownNoProxy, 30], [waiting, 1]]),
    wmoHeldFar: new Map([[shown, 11], [shownNoProxy, 12], [waiting, 13]]),
    wmoShadowProxies: new Map([[shown, { castShadow: true }], [shownNoProxy, { castShadow: false }]]),
    wmoGroupProgramsReady: () => false,
    noteSceneryFar: (...args) => joined.push(args),
    wmoGroupsPending: 0,
  });
  warm.releaseWarmWmoGroups();
  assert.deepEqual(joined, [[shown, 11, true]], "a shown room whose stand-in casts rejoins the far set under its held id");
  assert.equal(warm.wmoHeldFar.has(shown) || warm.wmoHeldFar.has(shownNoProxy), false);
  assert.equal(warm.wmoHeldFar.get(waiting), 13, "a room still held keeps its id");

  // A copy the instance pass may draw takes its bucket's far answer.
  const seen = [];
  const apply = await harness(["#applySceneryShadowFlags"], {
    THREE, WMO_SHADOW_PROXY: "wowShadowProxy", SHADOW_FAR_LAYER: 3,
    SCENERY_SHADOW_CAST, SCENERY_SHADOW_RECEIVE, SCENERY_SHADOW_FAR,
    sceneryShadowFlags: (traits, ...rest) => { seen.push({ ...traits }); return sceneryShadowFlags(traits, ...rest); },
  });
  Object.assign(apply, { sceneryShadowTraits: {}, sceneryMaterialEligible: () => true, shadowCasters: { set() {} }, environmentShadowGate: () => 1 });
  const geometry = new THREE.SphereGeometry(4);
  const copy = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial());
  copy.scale.setScalar(0.6);
  copy.updateMatrixWorld(true);
  assert.equal(apply.applySceneryShadowFlags(copy, true, { instanceKey: "k", node: copy }, true, true), true, "far like its bucket");
  assert.equal(apply.applySceneryShadowFlags(copy, true, { node: copy }, true, true), false, "alone, by its own scaled radius");
  assert.ok(Math.abs(seen[0].radius - 2.4) < 1e-6 && Math.abs(seen[0].farRadius - 4) < 1e-6, JSON.stringify(seen[0]));
  assert.equal(seen[1].farRadius, undefined);
});

test("the event helpers do nothing while the leaf was never applied", async () => {
  const flags = await harness(["#sceneryShadowsForPlacement", "#sceneryShadowsForInstance"]);
  let applied = 0;
  Object.assign(flags, {
    sceneryShadowsApplied: false,
    sunCascades: { active: true },
    applySceneryShadowFlags: () => { applied++; return false; },
    noteSceneryFar: () => {},
    syncWmoShadows: () => {},
  });
  flags.sceneryShadowsForPlacement({ node: { id: 1 } });
  flags.sceneryShadowsForInstance({});
  assert.equal(applied, 0, "never applied: no flag is touched");
  flags.sceneryShadowsForPlacement({ node: { id: 1 } }, true, true);
  flags.sceneryShadowsForInstance({}, true, true);
  assert.equal(applied, 2, "the full walk switching on passes `wanted` and is answered");
  flags.sceneryShadowsApplied = true;
  flags.sceneryShadowsForPlacement({ node: { id: 1 } });
  assert.equal(applied, 3, "applied: the event helpers take the applied answer");
});
