import assert from "node:assert/strict";
import test from "node:test";

// Merged 2026-10-20 from 2 files; each block below is one former file,
// kept in its own scope so its helpers and module loads stay as they were.

// ── framexml-live-targetframe.test.mjs
{
const { EventBus } = await import("../dist/code/world/EventBus.js");
const { UPDATE_FIELDS } = await import("../dist/code/generated/updateFields.js");
const { WorldState } = await import("../dist/code/world/WorldState.js");
const { WorldStore } = await import("../dist/code/world/WorldStore.js");
const { LiveWorldSeam } = await import("../dist/code/browser/framexml/runtime/LiveWorldSeam.js");
const {
  FRAMEXML_SEAM_BINDINGS,
  FRAMEXML_SEAM_EVENTS,
} = await import("../dist/code/browser/framexml/runtime/FrameXmlWorldSeam.js");

function object(guid, typeId) {
  return {
    guid,
    typeId,
    position: undefined,
    movementFlags: 0,
    updateFlags: 0,
    targetGuid: undefined,
    runSpeed: undefined,
    turnRate: undefined,
    motion: undefined,
    glide: undefined,
    transport: undefined,
    speeds: undefined,
    transportTime: undefined,
    fields: new Map(),
  };
}

function set(objectState, name, value) {
  objectState.fields.set(UPDATE_FIELDS[name].offset, value);
}

test("live target follows world selection and target fields without aliasing player", () => {
  const state = new WorldState();
  const store = new WorldStore(state);
  const player = object(1n, 4);
  const target = object(2n, 3);
  set(player, "UNIT_FIELD_LEVEL", 60);
  set(player, "UNIT_FIELD_HEALTH", 4000);
  set(player, "UNIT_FIELD_MAXHEALTH", 5000);
  set(player, "UNIT_FIELD_BYTES_0", 1 | (8 << 8) | (0 << 16) | (1 << 24));
  set(target, "OBJECT_FIELD_ENTRY", 9001);
  set(target, "UNIT_FIELD_LEVEL", 58);
  set(target, "UNIT_FIELD_HEALTH", 1200);
  set(target, "UNIT_FIELD_MAXHEALTH", 2000);
  set(target, "UNIT_FIELD_BYTES_0", 2 | (0 << 8) | (1 << 16));
  set(target, "UNIT_DYNAMIC_FLAGS", 0x0c); // tapped and tapped by this player
  set(target, "UNIT_FIELD_BYTES_2", 1 << 8); // a non-zero PvP byte
  state.objects.set(player.guid, player);
  state.objects.set(target.guid, target);
  state.selfGuid = player.guid;
  store.flush();

  const world = {
    state,
    targetGuid: undefined,
    selfName: "Герой",
    names: { get: () => undefined },
    creatureTemplates: new Map(),
    actionButtons: [],
    casts: new Map(),
    events: new EventBus(),
    cooldownState: () => undefined,
    cooldownRemaining: () => 0,
    isActiveMountSpell: () => false,
  };
  const seam = new LiveWorldSeam({
    world: () => world,
    store: () => store,
    spell: () => undefined,
    monotonic: () => 0,
    globalCooldownUntil: () => 0,
    castSpell: () => {},
  });
  let now = 100;
  const events = [];
  seam.attach({
    now: () => now,
    fire: (event, ...args) => {
      events.push([event, ...args]);
      return 1;
    },
  });
  events.length = 0;
  const call = (name, ...args) => FRAMEXML_SEAM_BINDINGS[name](seam, args);

  assert.deepEqual(call("UnitExists", "target"), [false]);
  assert.deepEqual(call("UnitName", "target"), []);
  assert.deepEqual(call("UnitHealth", "target"), [0]);
  assert.deepEqual(call("UnitIsUnit", "target", "player"), [false]);

  world.targetGuid = target.guid;
  seam.tick(now);
  assert.deepEqual(events.filter(([event]) => event === FRAMEXML_SEAM_EVENTS.targetChanged), [
    [FRAMEXML_SEAM_EVENTS.targetChanged],
  ]);
  assert.deepEqual(call("UnitExists", "target"), [true]);
  assert.deepEqual(call("UnitName", "target"), [], "unknown target names stay nil, not a GUID fallback");
  assert.deepEqual(call("UnitLevel", "target"), [58]);
  assert.deepEqual(call("UnitHealth", "target"), [1200]);
  assert.deepEqual(call("UnitHealthMax", "target"), [2000]);
  assert.deepEqual(call("UnitPowerType", "target"), [0, "MANA"]);
  assert.deepEqual(call("UnitIsPlayer", "target"), [false]);
  assert.deepEqual(call("UnitIsConnected", "target"), [true]);
  assert.deepEqual(call("UnitIsTapped", "target"), [true]);
  assert.deepEqual(call("UnitIsTappedByPlayer", "target"), [true]);
  assert.deepEqual(call("UnitIsTappedByAllThreatList", "target"), [false]);
  assert.deepEqual(call("UnitIsPVP", "target"), [true]);
  assert.deepEqual(call("UnitFactionGroup", "target"), [], "FactionTemplate.dbc is outside this seam context");
  assert.deepEqual(call("UnitIsEnemy", "player", "target"), [false]);
  assert.deepEqual(call("UnitIsFriend", "player", "target"), [false]);
  assert.deepEqual(call("UnitCanAttack", "player", "target"), [false]);
  assert.deepEqual(call("UnitSelectionColor", "target"), [1, 1, 0]);

  // A creature query fills the same world cache used by the rest of the client and publishes one
  // name edge. The next poll sees the already-published value and stays quiet.
  world.creatureTemplates.set(9001, {
    entry: 9001, found: true, name: "Элитный зверь", subName: "", cursorName: "", flags: 0,
    creatureType: 1, creatureFamily: 0, classification: 1, proxyCreatureIds: [], displayIds: [],
    healthModifier: 1, powerModifier: 1, leader: false, questItems: [], movementId: 0,
  });
  world.events.emit("QUERY_CACHE_CHANGED", { kind: "creature", id: 9001 });
  assert.deepEqual(events.filter(([event]) => event === FRAMEXML_SEAM_EVENTS.unitName), [
    [FRAMEXML_SEAM_EVENTS.unitName, "target"],
  ]);
  assert.deepEqual(call("UnitName", "target"), ["Элитный зверь"]);
  assert.deepEqual(call("UnitClassification", "target"), ["elite"]);
  now += 0.01;
  seam.tick(now);
  assert.equal(events.filter(([event]) => event === FRAMEXML_SEAM_EVENTS.unitName).length, 1);

  // Store field events are forwarded with the exact target unit argument.
  events.length = 0;
  state.setField(target.guid, UPDATE_FIELDS.UNIT_FIELD_HEALTH.offset, 800);
  store.flush();
  assert.deepEqual(events.filter(([event]) => event === FRAMEXML_SEAM_EVENTS.health), [
    [FRAMEXML_SEAM_EVENTS.health, "target"],
  ]);
  assert.deepEqual(call("UnitHealth", "target"), [800]);
  events.length = 0;
  state.setField(target.guid, UPDATE_FIELDS.UNIT_FIELD_MAXHEALTH.offset, 2400);
  store.flush();
  assert.deepEqual(events, [[FRAMEXML_SEAM_EVENTS.maxHealth, "target"]]);
  events.length = 0;
  state.setField(target.guid, UPDATE_FIELDS.UNIT_FIELD_POWER1.offset, 350);
  store.flush();
  assert.deepEqual(events, [["UNIT_MANA", "target"]]);
  events.length = 0;
  state.setField(target.guid, UPDATE_FIELDS.UNIT_FIELD_MAXPOWER1.offset, 700);
  store.flush();
  assert.deepEqual(events, [["UNIT_MAXMANA", "target"]]);
  events.length = 0;
  state.setField(target.guid, UPDATE_FIELDS.UNIT_FIELD_FACTIONTEMPLATE.offset, 12);
  store.flush();
  assert.deepEqual(events, [[FRAMEXML_SEAM_EVENTS.faction, "target"]]);
  events.length = 0;
  state.setField(target.guid, UPDATE_FIELDS.UNIT_DYNAMIC_FLAGS.offset, 0x04);
  store.flush();
  assert.deepEqual(events, [[FRAMEXML_SEAM_EVENTS.aura, "target"]]);

  // Selection is a property on WorldClient, so a poll supplies its missing edge. Repeating it is
  // idempotent, and losing the object through the store supplies the same edge once.
  events.length = 0;
  world.targetGuid = undefined;
  seam.tick(now + 0.01);
  seam.tick(now + 0.02);
  assert.deepEqual(events.filter(([event]) => event === FRAMEXML_SEAM_EVENTS.targetChanged), [
    [FRAMEXML_SEAM_EVENTS.targetChanged],
  ]);
  world.targetGuid = target.guid;
  seam.tick(now + 0.03);
  events.length = 0;
  state.destroy(target.guid);
  store.flush();
  assert.deepEqual(events.filter(([event]) => event === FRAMEXML_SEAM_EVENTS.targetChanged), [
    [FRAMEXML_SEAM_EVENTS.targetChanged],
  ]);
  seam.tick(now + 0.04);
  assert.equal(events.filter(([event]) => event === FRAMEXML_SEAM_EVENTS.targetChanged).length, 1);

  seam.detach();
  seam.detach();
  world.targetGuid = player.guid;
  seam.tick(now + 1);
  assert.deepEqual(events.filter(([event]) => event === FRAMEXML_SEAM_EVENTS.targetChanged), [
    [FRAMEXML_SEAM_EVENTS.targetChanged],
  ], "detached seam does not publish a new target edge");
  store.detach();
});

test("live relation resolver supplies hostile and friendly colors when the host has faction data", () => {
  const state = new WorldState();
  const store = new WorldStore(state);
  const player = object(11n, 4);
  const target = object(12n, 3);
  state.objects.set(player.guid, player);
  state.objects.set(target.guid, target);
  state.selfGuid = player.guid;
  store.flush();
  const world = {
    state,
    targetGuid: target.guid,
    selfName: "Герой",
    names: { get: () => undefined },
    creatureTemplates: new Map(),
    actionButtons: [], casts: new Map(), events: new EventBus(),
    cooldownState: () => undefined, cooldownRemaining: () => 0,
    isActiveMountSpell: () => false,
  };
  // 5.05 (12.10): the two directions answer apart — the player's view of the target (`relation`) and the
  // target's view of the player (`back`). UnitIsEnemy/UnitIsFriend/UnitCanAttack("player", "target") read the
  // first (0x0060d330, 0x0060d3d0 → 0x00514050); UnitSelectionColor the second (0x0060da00 → 0x00521bf0 indexes
  // its table by 0x007251c0(unit, player)).
  let relation = -1;
  let back = -1;
  const seam = new LiveWorldSeam({
    world: () => world,
    store: () => store,
    spell: () => undefined,
    reaction: (left, right) => left.guid === player.guid && right.guid === target.guid ? relation
      : left.guid === target.guid && right.guid === player.guid ? back : 0,
    monotonic: () => 0,
    globalCooldownUntil: () => 0,
    castSpell: () => {},
  });
  seam.attach({ now: () => 1, fire: () => 1 });
  const call = (name, ...args) => FRAMEXML_SEAM_BINDINGS[name](seam, args);
  assert.deepEqual(call("UnitIsEnemy", "player", "target"), [true]);
  assert.deepEqual(call("UnitCanAttack", "player", "target"), [true]);
  assert.deepEqual(call("UnitSelectionColor", "target"), [1, 0, 0]);
  relation = 1;
  back = 1;
  assert.deepEqual(call("UnitIsFriend", "player", "target"), [true]);
  assert.deepEqual(call("UnitIsEnemy", "player", "target"), [false]);
  assert.deepEqual(call("UnitSelectionColor", "target"), [0, 1, 0]);
  relation = 0;
  back = 0;
  assert.deepEqual(call("UnitIsEnemy", "player", "target"), [false]);
  assert.deepEqual(call("UnitIsFriend", "player", "target"), [false]);
  assert.deepEqual(call("UnitCanAttack", "player", "target"), [true]);
  assert.deepEqual(call("UnitSelectionColor", "target"), [1, 1, 0]);
  // The directions apart: the player neutral to it, it hostile to the player — red; and the other way round.
  back = -1;
  assert.deepEqual(call("UnitIsEnemy", "player", "target"), [false], "the player's view is unchanged");
  assert.deepEqual(call("UnitSelectionColor", "target"), [1, 0, 0], "the unit's view paints");
  relation = -1;
  back = 1;
  assert.deepEqual(call("UnitIsEnemy", "player", "target"), [true]);
  assert.deepEqual(call("UnitSelectionColor", "target"), [0, 1, 0]);
  // A host that hands the full rule (Targeting.unitReactionToPlayer: the reputation ranks on top) is asked instead.
  const asked = [];
  const ranked = new LiveWorldSeam({
    world: () => world, store: () => store, spell: () => undefined,
    reaction: () => 0,
    unitReactionToPlayer: (unit) => { asked.push(unit.guid); return -1; },
    monotonic: () => 0, globalCooldownUntil: () => 0, castSpell: () => {},
  });
  assert.deepEqual(FRAMEXML_SEAM_BINDINGS.UnitSelectionColor(ranked, ["target"]), [1, 0, 0]);
  assert.deepEqual(asked, [target.guid]);
  assert.deepEqual(FRAMEXML_SEAM_BINDINGS.UnitSelectionColor(ranked, ["player"]), [0, 1, 0], "the player's own: friendly");
  assert.deepEqual(asked, [target.guid], "not asked for the player itself");
  seam.detach();
  store.detach();
});
}

// ── framexml-targetframe-seam.test.mjs
{
const {
  CANNED_TARGET,
  CannedWorldSeam,
} = await import("../dist/code/browser/framexml/runtime/CannedWorldSeam.js");
const {
  FRAMEXML_SEAM_BINDINGS,
  FRAMEXML_SEAM_EVENTS,
} = await import("../dist/code/browser/framexml/runtime/FrameXmlWorldSeam.js");

test("canned target is absent, then acquired, updated and lost once", () => {
  const seam = new CannedWorldSeam();
  let now = 100;
  const events = [];
  seam.attach({
    now: () => now,
    fire: (event, ...args) => {
      events.push([event, ...args]);
      return 1;
    },
  });
  events.length = 0;
  const call = (name, ...args) => FRAMEXML_SEAM_BINDINGS[name](seam, args);

  assert.deepEqual(call("UnitExists", "target"), [false]);
  assert.deepEqual(call("UnitName", "target"), []);
  assert.deepEqual(call("UnitIsConnected", "target"), [false]);

  seam.tick(now);
  assert.deepEqual(call("UnitExists", "target"), [false], "first tick anchors the target timeline");
  seam.tick(now);
  assert.deepEqual(events.filter(([event]) => event === FRAMEXML_SEAM_EVENTS.targetChanged), [
    [FRAMEXML_SEAM_EVENTS.targetChanged],
  ]);
  assert.deepEqual(call("UnitName", "target"), [CANNED_TARGET.name]);
  assert.deepEqual(call("UnitLevel", "target"), [CANNED_TARGET.level]);
  assert.deepEqual(call("UnitHealth", "target"), [CANNED_TARGET.health]);
  assert.deepEqual(call("UnitHealthMax", "target"), [CANNED_TARGET.healthMax]);
  assert.deepEqual(call("UnitPower", "target"), [CANNED_TARGET.power]);
  assert.deepEqual(call("UnitPowerMax", "target"), [CANNED_TARGET.powerMax]);
  assert.deepEqual(call("UnitPowerType", "target"), [0, "MANA"]);
  assert.deepEqual(call("UnitClass", "target"), [CANNED_TARGET.className, CANNED_TARGET.classToken]);
  assert.deepEqual(call("UnitRace", "target"), [CANNED_TARGET.raceName, CANNED_TARGET.raceToken]);
  assert.deepEqual(call("UnitFactionGroup", "target"), [CANNED_TARGET.factionGroup]);
  assert.deepEqual(call("UnitClassification", "target"), [CANNED_TARGET.classification]);
  assert.deepEqual(call("UnitIsPlayer", "target"), [true]);
  assert.deepEqual(call("UnitIsConnected", "target"), [true]);
  assert.deepEqual(call("UnitIsEnemy", "player", "target"), [true]);
  assert.deepEqual(call("UnitIsFriend", "player", "target"), [false]);
  assert.deepEqual(call("UnitCanAttack", "player", "target"), [true]);
  assert.deepEqual(call("UnitSelectionColor", "target"), [1, 0, 0]);

  // A repeated rendered frame is quiet: the target edge is not a polling heartbeat.
  seam.tick(now);
  assert.equal(events.filter(([event]) => event === FRAMEXML_SEAM_EVENTS.targetChanged).length, 1);

  now += 0.5;
  seam.tick(now);
  assert.deepEqual(events.filter(([event, ...args]) =>
    event === FRAMEXML_SEAM_EVENTS.health && args[0] === "target"), [
    [FRAMEXML_SEAM_EVENTS.health, "target"],
  ]);
  assert.equal(call("UnitHealth", "target")[0], Math.round(CANNED_TARGET.healthMax * 0.65));

  now += 0.5;
  seam.tick(now);
  assert.deepEqual(events.filter(([event]) => event === FRAMEXML_SEAM_EVENTS.targetChanged), [
    [FRAMEXML_SEAM_EVENTS.targetChanged],
    [FRAMEXML_SEAM_EVENTS.targetChanged],
  ]);
  assert.deepEqual(call("UnitExists", "target"), [false]);
  assert.deepEqual(call("UnitName", "target"), []);
  assert.deepEqual(call("UnitHealth", "target"), [0]);
  assert.deepEqual(call("UnitSelectionColor", "target"), []);
  seam.tick(now);
  assert.equal(events.filter(([event]) => event === FRAMEXML_SEAM_EVENTS.targetChanged).length, 2);
  seam.detach();
  seam.detach();
});

test("canned target override preserves identity and exact selection edges", () => {
  const seam = new CannedWorldSeam();
  const events = [];
  seam.attach({
    now: () => 100,
    fire: (event, ...args) => {
      events.push([event, ...args]);
      return 1;
    },
  });
  events.length = 0;
  const call = (name, ...args) => FRAMEXML_SEAM_BINDINGS[name](seam, args);
  assert.equal(seam.setTarget(undefined), 0);
  assert.equal(seam.setTarget(CANNED_TARGET), 1);
  assert.deepEqual(events, [[FRAMEXML_SEAM_EVENTS.targetChanged]]);
  events.length = 0;
  assert.equal(seam.setTarget(CANNED_TARGET), 0);
  assert.deepEqual(events, []);
  assert.equal(seam.setTargetHealth(0), 1);
  assert.deepEqual(events, [[FRAMEXML_SEAM_EVENTS.health, "target"]]);
  events.length = 0;
  const neutral = Object.freeze({ ...CANNED_TARGET, reaction: 0 });
  assert.equal(seam.setTarget(neutral), 1);
  assert.deepEqual(events, [[FRAMEXML_SEAM_EVENTS.targetChanged]]);
  assert.deepEqual(call("UnitIsEnemy", "player", "target"), [false]);
  assert.deepEqual(call("UnitIsFriend", "player", "target"), [false]);
  assert.deepEqual(call("UnitCanAttack", "player", "target"), [true]);
  assert.deepEqual(call("UnitSelectionColor", "target"), [1, 1, 0]);
  seam.detach();
});
}
