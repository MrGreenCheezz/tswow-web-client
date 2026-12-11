import assert from "node:assert/strict";
import test from "node:test";

// 11.12 (12.27): the bench's real city — what a server shows around a point (bench/real-city.mjs reads it from a world
// database dump) drawn in place of the grid crowd. The grid crowd stands within 27 yards of the player and has no game
// objects, so the bench could not see what a real Dalaran costs: the far floor casts (12.26) and the model caches a
// real city outgrows (12.28) were found on this scene.
const { insertTuples, readSpawns } = await import("../bench/real-city.mjs");
const { UPDATE_FIELDS } = await import("../dist/code/generated/updateFields.js");
const { BenchCrowd, addBenchSpawns, benchScenario } = await import("../dist/code/browser/bench/BenchScene.js");
const { WorldState } = await import("../dist/code/world/WorldState.js");

test("an INSERT's tuples: numbers, NULL, quoted text with an escaped quote, a doubled quote, commas and brackets", () => {
  const rows = [];
  const line = "INSERT INTO `t` VALUES (1,-2.5,NULL,'plain'),(2,0,'O\\'Neil, the (old)','it''s'),(3,1e3,'','back\\\\slash');";
  insertTuples(line, line.indexOf(" VALUES ") + 8, (values) => rows.push(values));
  assert.deepEqual(rows, [[1, -2.5, null, "plain"], [2, 0, "O'Neil, the (old)", "it's"], [3, 1000, "", "back\\slash"]]);
});

/** A dump of the tables the tool reads, with the columns it reads. */
function dump() {
  const table = (name, columns, rows) => [`CREATE TABLE \`${name}\` (`, ...columns.map((column) => `  \`${column}\` int DEFAULT NULL,`),
    `  PRIMARY KEY (\`${columns[0]}\`)`, ") ENGINE=InnoDB;", `INSERT INTO \`${name}\` VALUES ${rows.join(",")};`];
  return [
    "-- a comment",
    ...table("creature_template", ["entry", "modelid1", "modelid2", "modelid3", "modelid4", "name", "maxlevel", "faction", "npcflag", "scale", "unit_flags", "flags_extra"], [
      "(100,501,502,0,0,'Guard',75,1604,1,1,32768,0)",
      "(101,600,0,0,0,'Bunny',1,35,0,1,0,128)",
      "(102,0,0,0,0,'No look',1,35,0,1,0,0)",
    ]),
    ...table("creature_template_addon", ["entry", "mount", "StandState", "emote", "auras"], ["(100,2404,1,0,NULL)"]),
    ...table("creature_addon", ["guid", "mount", "StandState", "emote", "auras"], ["(12,0,0,333,'1234')"]),
    ...table("creature_equip_template", ["CreatureID", "ID", "ItemID1", "ItemID2", "ItemID3"], ["(100,1,2715,0,2552)"]),
    ...table("creature", ["guid", "id", "map", "spawnMask", "phaseMask", "modelid", "equipment_id", "position_x", "position_y", "position_z", "orientation", "npcflag", "unit_flags"], [
      "(10,100,571,1,1,0,1,5810,624,648,1.5,0,0)", // kept: 6 yards off, the template's look by its guid, armed
      "(11,100,571,1,1,777,0,5804,700,648,0,0,0)", // kept: 76 yards off, its own look
      "(12,100,571,1,1,0,0,5804,624,650,0,0,0)", // kept: at the point, its own addon row
      "(13,100,571,1,1,0,0,5804,725,648,0,0,0)", // 101 yards off
      "(14,100,0,1,1,0,0,5804,624,648,0,0,0)", // another map
      "(15,100,571,2,1,0,0,5804,624,648,0,0,0)", // heroic only
      "(16,100,571,1,2,0,0,5804,624,648,0,0,0)", // another phase
      "(17,101,571,1,1,0,0,5804,624,648,0,0,0)", // a trigger
      "(18,102,571,1,1,0,0,5804,624,648,0,0,0)", // nothing to draw
      "(19,100,571,1,1,0,0,5804,624,648,0,0,0)", // a holiday's
      "(20,100,571,1,1,0,0,5804,624,648,0,0,0)", // there while the holiday is off
      "(21,100,571,1,1,0,0,5804,624,720,0,0,0)", // 72 yards up
      "(22,999,571,1,1,0,0,5804,624,648,0,0,0)", // no template
    ]),
    ...table("game_event", ["eventEntry", "description"], ["(2,'Winter Veil')"]),
    ...table("game_event_creature", ["eventEntry", "guid"], ["(2,19)", "(-2,20)"]),
    ...table("gameobject_template", ["entry", "type", "displayId", "name", "size"], ["(500,5,8092,'Lamp',1.5)", "(501,10,7000,'Bench',1)"]),
    ...table("gameobject_addon", ["guid", "parent_rotation0", "parent_rotation1", "parent_rotation2", "parent_rotation3"], ["(31,0,0,0.6,0.8)"]),
    ...table("gameobject", ["guid", "id", "map", "spawnMask", "phaseMask", "position_x", "position_y", "position_z", "orientation", "rotation0", "rotation1", "rotation2", "rotation3", "animprogress", "state"], [
      "(30,500,571,1,1,5800,620,648,2,0,0,0.84,0.54,255,1)",
      "(31,501,571,1,1,5804,650,648,1,0,0,0,0,100,0)",
      "(32,500,571,1,1,5804,624,648,0,0,0,0,1,255,1)", // a holiday's
    ]),
    ...table("game_event_gameobject", ["eventEntry", "guid"], ["(2,32)"]),
    ...table("quest_template", ["ID"], ["(1)"]),
  ];
}
const POINT = { map: 571, x: 5804, y: 624, z: 648, radius: 100, height: 60 };

test("the spawns around a point: in the server's sphere, the normal world, no triggers, no holiday unless it is on", async () => {
  const spawns = await readSpawns(dump(), POINT);
  assert.deepEqual(spawns.creatures.map((spawn) => spawn.guid), [12, 20, 10, 11], "nearest first");
  assert.deepEqual(spawns.skipped, { phase: 1, spawnMask: 1, event: 2, noTemplate: 1, trigger: 1, noDisplay: 1 });
  assert.deepEqual(spawns.skippedEvents, [{ event: 2, count: 2, name: "Winter Veil" }]);
  const guard = spawns.creatures.find((spawn) => spawn.guid === 10);
  assert.equal(guard.display, 501, "the template's first or second look, by the spawn's number (10 % 2)");
  assert.deepEqual([guard.entry, guard.level, guard.faction, guard.npcFlags, guard.unitFlags, guard.scale], [100, 75, 1604, 1, 32768, 1]);
  assert.deepEqual([guard.mount, guard.standState, guard.emote], [2404, 1, 0], "the template's addon row");
  assert.deepEqual(guard.items, [2715, 0, 2552]);
  assert.equal(spawns.creatures.find((spawn) => spawn.guid === 11).display, 777, "the spawn's own look");
  const own = spawns.creatures.find((spawn) => spawn.guid === 12);
  assert.deepEqual([own.mount, own.emote], [undefined, 333], "the spawn's own addon row is read in place of the template's");

  assert.deepEqual(spawns.gameObjects.map((spawn) => spawn.guid), [30, 31]);
  const lamp = spawns.gameObjects[0];
  assert.deepEqual([lamp.entry, lamp.type, lamp.display, lamp.scale, lamp.state, lamp.animProgress], [500, 5, 8092, 1.5, 1, 255]);
  assert.deepEqual(lamp.rotation, [0, 0, 0.84, 0.54]);
  assert.deepEqual(spawns.gameObjects[1].parentRotation, [0, 0, 0.6, 0.8]);
});

test("a holiday taken as running: its spawns are there, and the ones that stand in for it are gone", async () => {
  const spawns = await readSpawns(dump(), { ...POINT, events: [2] });
  assert.deepEqual(spawns.creatures.map((spawn) => spawn.guid).sort(), [10, 11, 12, 19]);
  assert.deepEqual(spawns.gameObjects.map((spawn) => spawn.guid).sort(), [30, 31, 32]);
  assert.deepEqual(spawns.skippedEvents, [{ event: -2, count: 1, name: "Winter Veil" }]);
});

const F = UPDATE_FIELDS;
const float = (bits) => new Float32Array(new Uint32Array([bits]).buffer)[0];
const SPAWNS = {
  creatures: [
    { guid: 10, entry: 100, display: 501, x: 5810, y: 624, z: 648, o: 1.5, scale: 1.25, level: 75, faction: 1604, npcFlags: 1, unitFlags: 32768,
      mount: 2404, standState: 1, emote: 333, items: [2715, 0, 2552] },
    { guid: 11, entry: 100, display: 777, x: 5804, y: 700, z: 648, o: 0, scale: 0, level: 80, faction: 35, npcFlags: 0, unitFlags: 0 },
  ],
  gameObjects: [
    { guid: 30, entry: 500, type: 5, display: 8092, x: 5800, y: 620, z: 648, o: 2, rotation: [0, 0, 0.84, 0.54], scale: 1.5, state: 1, animProgress: 255 },
    { guid: 31, entry: 501, type: 10, display: 7000, x: 5804, y: 650, z: 648, o: 1, rotation: [0, 0, 0, 0], scale: 1, state: 0, animProgress: 100,
      parentRotation: [0, 0, 0.6, 0.8] },
  ],
};

test("the spawns become the objects a server's create blocks leave: a creature's look, a game object's state and turn", () => {
  const state = new WorldState();
  addBenchSpawns(state, SPAWNS);
  assert.equal(state.objects.size, 4);
  const guard = state.objects.get(0xF130000000000000n | (100n << 24n) | 10n);
  assert.equal(guard.typeId, 3);
  assert.deepEqual(guard.position, { x: 5810, y: 624, z: 648, orientation: 1.5 });
  assert.equal(guard.fields.get(F.OBJECT_FIELD_ENTRY.offset), 100);
  assert.equal(float(guard.fields.get(F.OBJECT_FIELD_SCALE_X.offset)), 1.25);
  assert.equal(guard.fields.get(F.UNIT_FIELD_DISPLAYID.offset), 501);
  assert.equal(guard.fields.get(F.UNIT_FIELD_NATIVEDISPLAYID.offset), 501);
  assert.equal(guard.fields.get(F.UNIT_FIELD_MOUNTDISPLAYID.offset), 2404);
  assert.equal(guard.fields.get(F.UNIT_FIELD_BYTES_1.offset) & 0xff, 1, "sitting");
  assert.equal(guard.fields.get(F.UNIT_NPC_EMOTESTATE.offset), 333);
  assert.equal(guard.fields.get(F.UNIT_VIRTUAL_ITEM_SLOT_ID.offset), 2715);
  assert.equal(guard.fields.has(F.UNIT_VIRTUAL_ITEM_SLOT_ID.offset + 1), false, "an empty hand is no field");
  assert.equal(guard.fields.get(F.UNIT_VIRTUAL_ITEM_SLOT_ID.offset + 2), 2552);
  assert.equal(guard.fields.get(F.UNIT_FIELD_FLAGS.offset), 32768);
  const plain = state.objects.get(0xF130000000000000n | (100n << 24n) | 11n);
  assert.equal(float(plain.fields.get(F.OBJECT_FIELD_SCALE_X.offset)), 1, "a template without a scale is life-size");
  assert.equal(plain.fields.has(F.UNIT_FIELD_MOUNTDISPLAYID.offset), false);

  const lamp = state.objects.get(0xF110000000000000n | (500n << 24n) | 30n);
  assert.equal(lamp.typeId, 5);
  assert.equal(lamp.fields.get(F.GAMEOBJECT_DISPLAYID.offset), 8092);
  assert.equal(lamp.fields.get(F.GAMEOBJECT_BYTES_1.offset), (1 | (5 << 8) | (255 << 24)) >>> 0, "state, type, animation progress");
  assert.equal(float(lamp.fields.get(F.OBJECT_FIELD_SCALE_X.offset)), 1.5);
  assert.deepEqual(lamp.rotation, { x: 0, y: 0, z: 0.84, w: 0.54 });
  assert.equal(float(lamp.fields.get(F.GAMEOBJECT_PARENTROTATION.offset + 3)), 1, "no parent: the identity");
  const bench = state.objects.get(0xF110000000000000n | (501n << 24n) | 31n);
  assert.ok(Math.abs(bench.rotation.z - Math.sin(0.5)) < 1e-12 && Math.abs(bench.rotation.w - Math.cos(0.5)) < 1e-12,
    "no rotation of its own: turned by its orientation (GameObject::Create)");
  assert.ok(Math.abs(float(bench.fields.get(F.GAMEOBJECT_PARENTROTATION.offset + 2)) - 0.6) < 1e-6);
});

test("a city file with spawns: the grid crowd is the player alone, the spawns stand in the world from the first frame", () => {
  const city = { map: 571, x: 5804, y: 624, z: 647.77, population: 1, spacing: 2.4, walkers: 0, orbit: 18, pitch: -0.35,
    displays: [501, 777], graphics: { lightingQuality: 2, grassRadius: 80, grassDense: true, grassDensity: 3, fullscreenGlow: true },
    spawns: SPAWNS, gameObjectDisplays: [{ id: 8092, model: "World\\Lamp.m2" }] };
  const config = { seed: 1, width: 1, height: 1, pixelRatio: 1, durationSeconds: 20, warmupSeconds: 5, timeoutSeconds: 1, halfMinute: 0,
    route: { map: 0, x: 0, y: 0, dx: 0, dy: 0 }, graphics: city.graphics, city };
  const crowd = new BenchCrowd(config, benchScenario(config, "city"), () => 49);
  assert.equal(crowd.objects.length, 1, "the placed crowd is the player");
  assert.equal(crowd.state.selfGuid, crowd.objects[0].guid);
  assert.equal(crowd.state.objects.size, 5);
  const kinds = [...crowd.state.objects.values()].map((object) => object.typeId).sort();
  assert.deepEqual(kinds, [3, 3, 4, 5, 5]);
  const plain = new BenchCrowd({ ...config, city: { ...city, spawns: undefined } }, benchScenario(config, "city"), () => 49);
  assert.equal(plain.state.objects.size, 1, "a city file without spawns is as it was");
});
