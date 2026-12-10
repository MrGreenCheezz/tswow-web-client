// 11.02 (04.11): the aim arc a steered siege engine shows (Wow.exe 0x006fda20, read from the disassembly): when it is up, how
// long it lingers, which spell it shows, and how the ribbon is laid out.
import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import {
  ARC_ALWAYS, ARC_MOUSE, ARC_PITCH, ARC_SPELL, ARC_TURN, VehicleArcOpacity, barSlotSpell, impactModelScale, vehicleArcCause, vehicleArcPoints,
  vehicleArcSpell, vehicleImpactModels,
} from "../dist/code/browser/game/VehicleAimArc.js";
import { VehicleAimArcMesh, arcRibbonRow, arcScroll } from "../dist/code/browser/units/VehicleAimArcMesh.js";

// 15.11 (vehicle8): MsslTrgtImpactModel[0..1] (0x006fe9b0 loads a named slot of a row with an arc flag 0xf800000; 0x006fda20
// scales each to MsslTrgtImpactRadius[i] over its bounding radius). Rows of the dataset's Vehicle.dbc: 24 (Flags 0x41081e77,
// Vehicle_Target_01/02, radii 7 and 0), 68 (0x40840273, slot 1 only, radii 0.5 and 0.5), 204 (0x83e77, no arc flag).
test("15.11: the volume marks a vehicle row names, and their scale", () => {
  const row = (flags, models, radii) => ({ flags, msslTrgtImpactModel: models, msslTrgtImpactRadius: radii });
  assert.deepEqual(vehicleImpactModels(row(0x41081e77, ["Interface\\Vehicles\\Vehicle_Target_01.mdx", "Interface\\Vehicles\\Vehicle_Target_02.mdx"], [7, 0])), [
    { path: "Interface\\Vehicles\\Vehicle_Target_01.m2", radius: 7 },
    { path: "Interface\\Vehicles\\Vehicle_Target_02.m2", radius: 0 },
  ]);
  assert.deepEqual(vehicleImpactModels(row(0x40840273, ["", "Interface\\Vehicles\\Vehicle_Target_02.mdx"], [0.5, 0.5])),
    [{ path: "Interface\\Vehicles\\Vehicle_Target_02.m2", radius: 0.5 }], "an empty slot loads nothing");
  assert.deepEqual(vehicleImpactModels(row(0x83e77, ["Interface\\Vehicles\\Vehicle_Target_01.mdx", ""], [7, 0])), [],
    "no arc flag: 0x006fe9b0 loads nothing");
  assert.equal(impactModelScale(7, 2), 3.5);
  assert.equal(impactModelScale(7, 0), 7, "a model with no bounding radius: the radius itself");
});

const TURN = 1, PITCH = 2, MOUSE = 3;

test("what puts the arc up, by the vehicle's flags and the seat's", () => {
  assert.deepEqual(vehicleArcCause(ARC_ALWAYS, 0, false, false), { shown: true, cause: 0 });
  assert.deepEqual(vehicleArcCause(ARC_TURN, 0x100, false, false), { shown: true, cause: TURN });
  assert.equal(vehicleArcCause(ARC_TURN, 0x100 | 0x1, false, false).shown, false, "a usable seat does not count for the turn");
  assert.equal(vehicleArcCause(ARC_TURN, 0, false, false).shown, false);
  assert.deepEqual(vehicleArcCause(ARC_PITCH, 0x800, false, false), { shown: true, cause: PITCH }, "a seat with control: always");
  assert.deepEqual(vehicleArcCause(ARC_PITCH, 0, true, false), { shown: true, cause: PITCH }, "otherwise while the pitch moves");
  assert.equal(vehicleArcCause(ARC_PITCH, 0, false, false).shown, false);
  assert.deepEqual(vehicleArcCause(ARC_MOUSE, 0x200_0000, false, false), { shown: true, cause: MOUSE });
  assert.deepEqual(vehicleArcCause(ARC_SPELL, 0, false, true), { shown: true, cause: 0 });
  assert.equal(vehicleArcCause(ARC_SPELL, 0, false, false).shown, false);
  assert.equal(vehicleArcCause(0, 0xffff, true, true).shown, false, "no flag on the row: never");
});

test("a lingering arc holds, then fades over half its time, at most a second", () => {
  const opacity = new VehicleArcOpacity();
  const three = () => 3;
  assert.equal(opacity.step(1000, true, PITCH, three), 1);
  assert.equal(opacity.step(1100, false, 0, three), 1, "the 3 s begin when its cause goes");
  assert.equal(opacity.step(3000, false, 0, three), 1, "held for 3 less the fade");
  assert.ok(Math.abs(opacity.step(3600, false, 0, three) - 0.5) < 1e-9, "half way down the second's fade");
  assert.equal(opacity.step(4200, false, 0, three), 0);
  assert.equal(opacity.step(4300, false, 0, three), 0, "and stays gone");
  const short = new VehicleArcOpacity();
  short.step(0, true, TURN, () => 1);
  short.step(10, false, 0, () => 1);
  assert.equal(short.step(500, false, 0, () => 1), 1, "1 s: half of it held");
  assert.ok(Math.abs(short.step(760, false, 0, () => 1) - 0.5) < 1e-9, "and half of it fading");
  const always = new VehicleArcOpacity();
  always.step(0, true, 0, three);
  assert.equal(always.step(10, false, 0, three), 0, "nothing to linger on: gone at once");
});

test("the spell: the one in hand, the last shown, then the bar's first with a missile", () => {
  const missile = (id) => (id === 10 || id === 20 || id === 30 ? {} : undefined);
  const bar = [{ packed: (7 << 24) | 30 }, { packed: (1 << 24) | 99 }, { packed: (8 << 24) | 30 }];
  assert.equal(barSlotSpell((1 << 24) | 5), 5);
  assert.equal(barSlotSpell((0x11 << 24) | 5), 5);
  assert.equal(barSlotSpell((7 << 24) | 5), undefined, "a command");
  assert.equal(barSlotSpell((0x12 << 24) | 5), undefined);
  assert.deepEqual(vehicleArcSpell(10, 20, 30, bar, missile), { spellId: 10, armed: true }, "the cast first");
  assert.deepEqual(vehicleArcSpell(undefined, 20, 30, bar, missile), { spellId: 20, armed: true }, "the armed one");
  assert.deepEqual(vehicleArcSpell(5, undefined, 20, bar, missile), { spellId: 20, armed: false }, "a cast with no missile does not count");
  assert.deepEqual(vehicleArcSpell(undefined, undefined, undefined, bar, missile), { spellId: 30, armed: false }, "past a command and a spell with no missile");
  assert.equal(vehicleArcSpell(undefined, undefined, undefined, [], missile), undefined);
});

const MISSILE = { flags: 0, defaultPitchMin: 0.5, defaultPitchMax: 0.5, defaultSpeedMin: 10, defaultSpeedMax: 10, randomizeFacingMin: 0, randomizeFacingMax: 0, randomizePitchMin: 0, randomizePitchMax: 0, randomizeSpeedMin: 0, randomizeSpeedMax: 0, gravity: 10, maxDuration: 3, collisionRadius: 0 };
const ROW = { id: 1, flags: 0, pitchMin: 0.5, pitchMax: 0.5 };

test("the points run from the fire point to where the world stops the flight", () => {
  const fire = { x: 1, y: 2, z: 3 };
  const open = vehicleArcPoints(MISSILE, ROW, 0.5, 0.5, 0, fire, () => undefined);
  assert.deepEqual([...open.slice(0, 3)], [1, 2, 3]);
  assert.equal(open.length % 3, 0);
  assert.equal(open.length / 3, 1 + 30, "3 s at 0.1 s a step, and the fire point");
  const stopped = vehicleArcPoints(MISSILE, ROW, 0.5, 0.5, 0, fire, (from) => (from.x > 3 ? 0.5 : undefined));
  assert.ok(stopped.length < open.length);
  const lastX = stopped[stopped.length - 3];
  assert.ok(lastX > stopped[stopped.length - 6] && lastX < open[open.length - 3]);
});

const shape = (over = {}) => ({
  points: Float32Array.from([0, 0, 0, 5, 0, 1, 10, 0, 0]), facing: 0, opacity: 1, width: 2, endOpacity: 0.5, arcSpeed: 3, arcRepeat: 0.25,
  arcTexture: "a.blp", impactTexture: "b.blp", impactRadius: 4, ...over,
});

test("a row: across the facing, alpha falling to the end's, the first pair clear, U stepping by the repeat", () => {
  const first = arcRibbonRow(shape(), 0, 3, 0.75);
  assert.equal(first.alpha, 0);
  assert.equal(first.u, 0.75);
  assert.ok(Math.abs(first.sideX) < 1e-12);
  assert.equal(first.sideY, 1, "half the width to the left of north-facing east");
  const middle = arcRibbonRow(shape(), 1, 3, 0.75);
  assert.ok(Math.abs(middle.alpha - 0.75) < 1e-9);
  assert.equal(middle.u, 1);
  const last = arcRibbonRow(shape({ opacity: 0.5 }), 2, 3, 0);
  assert.ok(Math.abs(last.alpha - 0.25) < 1e-9, "the strength times the end's opacity");
  const north = arcRibbonRow(shape({ facing: Math.PI / 2 }), 1, 3, 0);
  assert.ok(Math.abs(north.sideX + 1) < 1e-9);
});

test("the scroll runs down from 1 and wraps", () => {
  assert.equal(arcScroll(0, 3), 1);
  assert.ok(Math.abs(arcScroll(0.1, 3) - 0.7) < 1e-9);
  assert.ok(Math.abs(arcScroll(0.4, 3) - 0.8) < 1e-9);
});

test("the mesh: in scene coordinates, on the ground, hidden when told", () => {
  const scene = new THREE.Scene();
  const loaded = [];
  const mesh = new VehicleAimArcMesh(scene, (path) => {
    loaded.push(path);
    return new THREE.Texture();
  });
  const group = scene.children[0];
  assert.equal(group.visible, false);
  mesh.update(shape(), 1000, () => 7);
  mesh.update(shape(), 1100, () => 7);
  assert.equal(group.visible, true);
  assert.deepEqual(loaded, ["a.blp", "b.blp"], "each texture once");
  const [ribbon, mark] = group.children;
  const at = ribbon.geometry.getAttribute("position");
  assert.deepEqual([at.getX(2), at.getY(2), at.getZ(2)], [5, 1, -1], "x, z up, −y");
  assert.equal(ribbon.geometry.drawRange.count, 12, "two quads for three points");
  assert.equal(ribbon.material.map.wrapS, THREE.RepeatWrapping);
  const ground = mark.geometry.getAttribute("position");
  assert.deepEqual([ground.getX(0), ground.getY(0), ground.getZ(0)], [6, 7, 4], "the impact's square on the ground");
  mesh.update(shape({ arcTexture: "", impactRadius: 0 }), 1200, undefined);
  assert.equal(ribbon.visible, false, "no arc texture on the row");
  assert.equal(mark.visible, false);
  mesh.hide();
  assert.equal(group.visible, false);
  mesh.dispose();
  assert.equal(scene.children.length, 0);
});

test("the muzzle: $AIM first, then the cast events; one request a model, an answer kept", async () => {
  const { ModelShotEvents, muzzleEvent } = await import("../dist/code/browser/units/VehicleMuzzle.js");
  const event = (id) => ({ id, bone: 1, x: 0, y: 0, z: 0 });
  assert.equal(muzzleEvent([event("$CST"), event("$AIM")]).id, "$AIM");
  assert.equal(muzzleEvent([event("$CST"), event("$CSR"), event("$CSL")]).id, "$CSL");
  assert.equal(muzzleEvent([event("$CST"), event("$CSR")]).id, "$CSR");
  assert.equal(muzzleEvent([event("$CST")]).id, "$CST");
  assert.equal(muzzleEvent([]), undefined);
  const asked = [];
  const events = new ModelShotEvents("http://gateway", async (url) => {
    asked.push(url);
    return url.includes("Gone") ? new Response("", { status: 404 }) : new Response(JSON.stringify({ events: [event("$AIM")] }));
  });
  assert.equal(events.of("Creature\\Cat\\Cat.mdx"), undefined, "on its way");
  assert.equal(events.of("Creature\\Cat\\Cat.mdx"), undefined, "still");
  assert.deepEqual(events.of("Creature\\Gone.m2"), undefined);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(asked.length, 2);
  assert.match(asked[0], /\/visual\/model-events\?v=2&path=Creature%5CCat%5CCat\.m2$/, "the .m2 of an .mdx (events8: v=2)");
  assert.equal(events.of("Creature\\Cat\\Cat.mdx").length, 1);
  assert.deepEqual(events.of("Creature\\Gone.m2"), [], "an older gateway: no events");
});

test("the generator reads the shot events out of the M2's header", async () => {
  const { shotEventsOf } = await import("../tools/generate-model-events.mjs");
  const bytes = new Uint8Array(0x200);
  const view = new DataView(bytes.buffer);
  view.setUint32(0x100, 2, true);
  view.setUint32(0x104, 0x120, true);
  const put = (at, id, bone, x) => {
    for (let index = 0; index < 4; index++) bytes[at + index] = id.charCodeAt(index);
    view.setUint32(at + 8, bone, true);
    view.setFloat32(at + 12, x, true);
  };
  put(0x120, "$AIM", 7, 1.5);
  put(0x120 + 36, "FSND", 3, 9);
  assert.deepEqual(shotEventsOf(bytes), [{ id: "$AIM", bone: 7, x: 1.5, y: 0, z: 0 }]);
  view.setUint32(0x100, 1000, true);
  assert.deepEqual(shotEventsOf(bytes), [], "a count past the file");
});
