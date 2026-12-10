import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { UPDATE_FIELDS } from "../dist/code/generated/updateFields.js";
import { OPCODES } from "../dist/code/generated/opcodes.js";
import { PacketWriter } from "../dist/code/protocol/PacketWriter.js";
import * as goProtocol from "../dist/code/world/GameObjectProtocol.js";
import { NPC_FLAGS_INTERACTION_MASK, NPC_FLAGS_VENDOR_MASK } from "../dist/code/world/NpcProtocol.js";
import { gameObjectAction } from "../dist/code/browser/game/Interaction.js";
import { clickableGameObject } from "../dist/code/browser/gameobjects/GameObjectClickable.js";
import { gameObjectMayHighlight } from "../dist/code/world/GameObjectHighlight.js";
import { settle, travelClient } from "./fixtures/world-packets.mjs";
import {
  allCallArguments, assertGuard, assertOrder, blockAfter, callArguments, conditionTerms, familyFunction, familyMember,
  familySource, guardOf, guardedBlock, ifCondition, ifConditions, initializerOf, alternativeTerms,
} from "./source-pins.mjs";

// 13.09 (09.12, second wave, lane input): the pins on the controls, the world client, the interaction rules, the
// scene and the entry go through the shared helpers or are behaviour now. `read` stays for the pins on the old HTML
// interface (ui/Npc.ts, ui/Windows.ts, ui/Frames.ts, ui/Petition.ts), left as they were: plan item 4.17 removes them.
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

/** `world/WorldClient.ts`, by its name in SOURCE_FAMILIES. */
const WORLD_CLIENT = "worldClient";
/** `browser/ui/SimpleScene.ts`, the canvas overlay's scene. */
const SIMPLE_SCENE = ["browser/ui/SimpleScene.ts"];

/** The block a world-packet handler runs for `opcode` (`if (packet.opcode === OPCODES.X) { … }`). */
async function opcodeBlock(opcode) {
  return blockAfter(await familySource(WORLD_CLIENT), `if (packet.opcode === OPCODES.${opcode})`);
}

/** The listener `enterWorld` subscribes to the world event `name` through its session helper. */
async function worldEventListener(name) {
  const enter = await familyFunction("enterWorld", "enterWorld");
  const found = allCallArguments(enter, "onWorldEvent").filter((args) => args[0] === `"${name}"`);
  assert.equal(found.length, 1, `enterWorld subscribes ${name} once`);
  return found[0][1];
}

/* --- A logged-in world client over a fake connection, with NPCs and a game object put in its state -------------- */

const SELF = 0x10n;
const NPC_A = 0xf130000001000001n;
const NPC_B = 0xf130000001000002n;
const GO = 0xf110000002000003n;
const GO_ENTRY = 1617;

async function worldWithNpcs() {
  const { client, connection } = await travelClient([], SELF);
  for (const guid of [NPC_A, NPC_B]) client.state.objects.set(guid, { guid, typeId: 3, fields: new Map() });
  client.state.objects.set(GO, goObject(GO));
  return { world: client, connection };
}

function goObject(guid, type = goProtocol.GO_TYPE_DOOR) {
  return {
    guid, typeId: 5,
    fields: new Map([
      [UPDATE_FIELDS.OBJECT_FIELD_ENTRY.offset, GO_ENTRY],
      [UPDATE_FIELDS.GAMEOBJECT_BYTES_1.offset, (type << 8) >>> 0],
    ]),
  };
}

const guidPacket = (guid) => new PacketWriter().u64(guid).toUint8Array();

/** `SMSG_GOSSIP_MESSAGE`: guid, menu, text, the options (id, icon, coded, money, text, box text), no quests. */
function gossipPacket(guid, optionIds = []) {
  const writer = new PacketWriter().u64(guid).u32(1).u32(77).u32(optionIds.length);
  for (const id of optionIds) writer.u32(id).u8(0).u8(0).u32(0).cString("Почта").cString("");
  return writer.u32(0).toUint8Array();
}

/** `SMSG_GAMEOBJECT_QUERY_RESPONSE` for one entry: type, display, four names, icon, caption, one more, 24 data, size, 6 quest items. */
function gameObjectQueryResponse(entry, type, name) {
  const writer = new PacketWriter().u32(entry).u32(type).u32(1).cString(name).cString("").cString("").cString("")
    .cString("").cString("").cString("");
  for (let index = 0; index < 24; index++) writer.u32(0);
  writer.f32(1);
  for (let index = 0; index < 6; index++) writer.u32(0);
  return writer.toUint8Array();
}

const u64At = (payload) => new DataView(payload.buffer, payload.byteOffset, payload.byteLength).getBigUint64(0, true);

test("right-click interacts with a game object without putting it in the unit target", async () => {
  const npc = await read("src/browser/ui/Npc.ts");
  assert.match(npc, /export function interactWithGuid\(guid:\s*bigint\)/,
    "the picked object must be interactable without first becoming world.targetGuid");

  const click = await familyFunction("controls", "worldClick");
  assert.deepEqual(guardOf(click, "interactWithGuid(guid)"), ["right"],
    "right-click must pass the picked game-object guid directly to interaction");
  assert.deepEqual(callArguments(click, "interactWithGuid"), ["guid"]);
  assertGuard(click, "world.selectTarget(guid)", ["object?.typeId !== 5"],
    "only unit-like picks may be installed as CMSG_SET_SELECTION targets");

  // WorldClient enforces it for every caller: a game object never becomes the unit target.
  const { world, connection } = await worldWithNpcs();
  try {
    world.selectTarget(GO);
    assert.equal(world.targetGuid, undefined,
      "WorldClient must enforce that a game object can never leak into unit selection through another caller");
    assert.equal(connection.sentOf(OPCODES.CMSG_SET_SELECTION).length, 0, "and nothing goes on the wire");
    world.selectTarget(NPC_A);
    assert.equal(world.targetGuid, NPC_A, "a unit is selected as before");
    assert.equal(connection.sentOf(OPCODES.CMSG_SET_SELECTION).length, 1);
  } finally { world.close(); }
});

/** A game object of `type` within reach of the player at the origin, with its template cached. */
function interactionCase(type, { far = false } = {}) {
  const object = { ...goObject(9n, type), position: { x: 0, y: 0, z: 0 } };
  object.fields.set(UPDATE_FIELDS.GAMEOBJECT_FLAGS.offset, 0);
  const template = { entry: GO_ENTRY, type, displayId: 1, name: "Объект", iconName: "", castBarCaption: "", data: [], size: 1 };
  const world = {
    knownSpells: [],
    gameObjectTemplates: new Map([[GO_ENTRY, template]]),
    gameObjectTemplate: (entry) => (entry === GO_ENTRY ? template : undefined),
  };
  return gameObjectAction(world, object, far ? { x: 500, y: 0, z: 0 } : { x: 1, y: 0, z: 0 });
}

test("mailboxes use the mail protocol while meeting stones keep the ordinary GO-use path", async () => {
  const npc = await read("src/browser/ui/Npc.ts");
  assert.deepEqual(interactionCase(goProtocol.GO_TYPE_MAILBOX), { kind: "mail" },
    "mailbox cannot go through CMSG_GAMEOBJ_USE, which the server deliberately ignores for this type");
  assert.match(npc, /action\.kind\s*===\s*["']mail["'][\s\S]{0,100}?openMailbox\(guid\)/);
  assert.equal(goProtocol.usableByHand(goProtocol.GO_TYPE_MEETINGSTONE), true,
    "meeting stones remain an explicit GameObject::Use type, not a blanket all-GO fallback");
  assert.equal(goProtocol.usableByHand(goProtocol.GO_TYPE_MAILBOX), false);
  assert.deepEqual(interactionCase(goProtocol.GO_TYPE_MEETINGSTONE), { kind: "use" });
});

test("guild-bank game objects use their dedicated activation opcode", async () => {
  const npc = await read("src/browser/ui/Npc.ts");
  assert.equal(goProtocol.GO_TYPE_GUILD_BANK, 34);
  assert.equal(goProtocol.interactiveGameObjectType(goProtocol.GO_TYPE_GUILD_BANK), true,
    "a guild-bank chest must participate in picking and hover admission");
  assert.deepEqual(interactionCase(goProtocol.GO_TYPE_GUILD_BANK), { kind: "guild-bank" },
    "CMSG_GAMEOBJ_USE is not the activation protocol for a guild-bank chest");
  assert.match(npc, /action\.kind\s*===\s*["']guild-bank["'][\s\S]{0,120}?openGuildBank\(guid\)/);
});

test("right-click dispatches neutral service NPCs from server NPC flags", async () => {
  const npc = await read("src/browser/ui/Npc.ts");

  assert.match(npc, /npcFlags\s*&\s*NPC_FLAGS_VENDOR_MASK[^\n]*openVendor\(guid\)/,
    "a vendor-only neutral creature must open its inventory even when it has no gossip bit");
  assert.match(npc, /NPC_FLAG_TRAINER[\s\S]{0,900}?openTrainer\(guid\)/,
    "trainer flags must have a direct server-authoritative route");
  assert.match(npc, /NPC_FLAG_BANKER[\s\S]{0,900}?openBank\(guid\)/,
    "bankers must not depend on a separately authored gossip menu");
  assert.match(npc, /NPC_FLAG_MAILBOX[\s\S]{0,900}?openMailbox\(guid\)/,
    "mailbox creatures without gossip must use the mail protocol directly");
  assert.doesNotMatch(npc, /reactionTo\(|REACTION_(?:HOSTILE|NEUTRAL|FRIENDLY)/,
    "neutral faction reaction is not permission to suppress an NPC service");
});

test("a service-only stable master uses the existing visible stable interface", async () => {
  const [npc, windows] = await Promise.all([
    read("src/browser/ui/Npc.ts"),
    read("src/browser/ui/Windows.ts"),
  ]);

  assert.match(npc, /NPC_FLAG_STABLEMASTER[\s\S]{0,1200}?requestStable\(guid\)/,
    "a stable master without GOSSIP still needs to open the stable roster");
  assert.match(npc, /NPC_FLAG_PETITIONER[\s\S]{0,1200}?requestPetitionVendor\(guid\)/,
    "a petitioner without GOSSIP asks for its offer list like every other service NPC");
  const petition = await read("src/browser/ui/Petition.ts");
  assert.match(petition, /buyPetition\(vendorGuid, name, offer\.index\)/,
    "the petition route is not silent: the vendor offers render with a buy button each");
  assert.doesNotMatch(npc, /NPC_FLAG_GUILD_BANKER[\s\S]{0,1200}?openGuildBank\(guid\)/,
    "this core accepts CMSG_GUILD_BANKER_ACTIVATE only for GO type 34, never a creature guid");
  assert.match(windows, /export function showCharacterWindow\(tab:\s*CharacterTab\)/,
    "a server response needs an idempotent open operation, not a toggle that may close the pane");
  const stable = await worldEventListener("STABLE_CHANGED");
  // 3.49: and visible over a published stock CharacterFrame, whose hide rule took the whole window.
  assertOrder(stable, ["showCharacterWindow(\"collections\")", "keepCharacterWindowOverStock()"],
    "the stable response must make the pet collection visible, and the stable's fallback marks the window it opens");
  const attribute = windows.match(/CHARACTER_WINDOW_OVER_STOCK = "([^"]+)"/)?.[1];
  assert.equal(attribute, "data-over-stock");
  assert.ok((await familySource("worldMount")).includes(`#character-window:not([${attribute}])`),
    "the stock CharacterFrame's hide rule skips the window the stable's fallback marked");
  assert.match(windows, /if \(window\.hidden\) window\.removeAttribute\(CHARACTER_WINDOW_OVER_STOCK\)/,
    "and closing the window drops it");
});

test("flight, battlemaster and tabard service responses open visible native controls", async () => {
  const npc = await read("src/browser/ui/Npc.ts");

  assert.match(npc, /reachableTaxiRoutes\(catalog,\s*menu\.currentNode,\s*menu\.knownNodes\)[\s\S]{0,1500}?takeTaxi\(menu\.guid,\s*route\.nodes\)/,
    "a taxi response needs visible named controls that submit the complete authored route");
  assert.ok((await worldEventListener("TAXI_MENU")).includes("showTaxiMenu()"),
    "the native HUD must consume the taxi response instead of only retaining it in WorldClient");
  assert.ok((await worldEventListener("TAXI_CHANGED")).includes("showTaxiMenu()"),
    "the flight window must stay until the server accepts or refuses the selected route");

  // Discovering a node retries the omitted taxi map exactly once.
  const { world, connection } = await worldWithNpcs();
  try {
    world.requestTaxiMenu(NPC_A);
    const asked = () => connection.sentOf(OPCODES.CMSG_TAXIQUERYAVAILABLENODES).length;
    assert.equal(asked(), 1);
    connection.push(OPCODES.SMSG_NEW_TAXI_PATH);
    await settle();
    assert.equal(asked(), 2, "discovering a node must retry the omitted taxi map");
    connection.push(OPCODES.SMSG_NEW_TAXI_PATH);
    await settle();
    assert.equal(asked(), 2, "exactly once");
    assert.equal(u64At(connection.sentOf(OPCODES.CMSG_TAXIQUERYAVAILABLENODES)[1].payload), NPC_A);
  } finally { world.close(); }

  // 3.24: stock BattlefieldFrame answers the list once the battlemaster owner is published; the
  // native queue control stays as the fallback for every other case (no FrameXML, owner not up).
  assert.match(npc, /function drawBattlegroundList\([\s\S]{0,2800}?if \(frameXmlBattlemasterPublished\(\)\) \{[^}]{0,200}?return;\s*\}[\s\S]{0,1200}?world\.joinBattleground\(/,
    "a battlemaster response needs a native queue control whenever stock BattlefieldFrame does not hold it");
  assert.match(npc, /export function showBattlegroundList\(\)[\s\S]{0,600}?drawBattlegroundList\(/,
    "the exported battlemaster response handler must render the native queue controls");
  assert.ok((await worldEventListener("BATTLEFIELD_LIST_CHANGED")).includes("showBattlegroundList()"),
    "the battlemaster packet must open its controls without optional FrameXML");
  assert.match(npc, /BattlegroundClient[^]*list\.fromWhere\s*!==\s*0/,
    "the native NPC window must use the shared metadata client and ignore queue-window lists");

  // The tabard activation packet has a dedicated UI edge rather than an unrelated guild repaint.
  const tabard = await worldWithNpcs();
  try {
    const changed = [];
    tabard.world.events.on("TABARD_VENDOR_CHANGED", (payload) => changed.push(payload.guid));
    tabard.world.openTabardVendor(NPC_B);
    tabard.connection.push(OPCODES.MSG_TABARDVENDOR_ACTIVATE, guidPacket(NPC_B));
    await settle();
    assert.deepEqual(changed, [NPC_B], "the tabard activation packet needs a dedicated UI edge");
  } finally { tabard.world.close(); }
  assert.match(npc, /export function showTabardVendor\(\)[\s\S]{0,3200}?saveGuildEmblem\(/,
    "the tabard response needs visible, functional emblem controls");
  assert.ok((await worldEventListener("TABARD_VENDOR_CHANGED")).includes("showTabardVendor()"));
  assert.match(npc, /guild\.emblemStyle/,
    "the editor must start from the current emblem instead of destructive zeroes");
  assert.match(npc, /Textures\\\\GuildEmblems/,
    "the editor must preview the original layered GuildEmblems textures");
  assert.doesNotMatch(npc, /input\.max\s*=\s*["']255["']/,
    "raw 0..255 service fields can erase the current emblem and expose invalid catalog values");

  assert.match(npc, /NPC_FLAG_FLIGHTMASTER[\s\S]{0,180}?showPendingNpcDialog\(/,
    "service-only NPCs should acknowledge the click while their server response is in flight");
});

test("an eligible game object exposes its server name in a cursor-following hover tooltip", async () => {
  for (const type of [goProtocol.GO_TYPE_DOOR, goProtocol.GO_TYPE_CHEST,
    goProtocol.GO_TYPE_MAILBOX, goProtocol.GO_TYPE_MEETINGSTONE]) {
    assert.equal(goProtocol.interactiveGameObjectType(type), true,
      "hover admission must use a finite supported-type list rather than treating every collision GO as interactive");
  }
  for (const type of [5, goProtocol.GO_TYPE_TRANSPORT, goProtocol.GO_TYPE_AREADAMAGE]) {
    assert.equal(goProtocol.interactiveGameObjectType(type), false,
      `unsupported technical game-object type ${type} must not get a hand or tooltip`);
  }
  const hoverName = await familyFunction("controls", "gameObjectHoverName");
  assert.deepEqual(callArguments(hoverName, "world.gameObjectTemplate"), ["entry", "object.guid"],
    "hover asks the server-owned gameobject template for the actual localized name");
  assert.ok(!(await familySource("controls")).includes("interactionDistance("),
    "the original client names a selectable object at a distance, even when a click is out of range");
  // 4.15 (15.11): the reach is Wow.exe's box test now (GameObjectUseReach.ts), not the centre against interactionDistance.
  assert.equal(interactionCase(goProtocol.GO_TYPE_DOOR, { far: true }), undefined,
    "a distant click still must not dispatch a game-object action");
  assert.deepEqual(interactionCase(goProtocol.GO_TYPE_DOOR), { kind: "use" }, "the same object in reach does");
  // 05.11 (7.60): Wow.exe's rule, tests/game-object-highlight.test.mjs.
  assert.equal(callArguments(await familyFunction("controls", "pickAt"), "game.scene?.pick").at(-1), "answersPointer",
    "server-authored non-selectable objects must remain scenery under the cursor");
  const waitHover = await familyFunction("controls", "waitForHoveredGameObjectTemplate");
  assertOrder(waitHover, ["world.waitForGameObjectTemplate(entry, object.guid)", "applyHoverCursor(hoveredPoint)"],
    "a localized query answer must repaint a stationary hover without waiting for pointermove");
  assertGuard(waitHover, "applyHoverCursor(hoveredPoint)", ["template || current !== object"], "an answer or a vanished spawn");
  assertOrder(await familyFunction("controls", "scheduleHoverWorldRefresh"), ["setTimeout(", "applyHoverCursor(hoveredPoint)"],
    "a stationary hover must refresh when world state changes");
  assert.ok((await familyFunction("controls", "clearHeldKeys")).includes("clearHoverCursor()"),
    "a world replacement must not leave the previous world's tooltip or inline cursor behind");
  const clearHover = await familyFunction("controls", "clearHoverCursor");
  assert.ok(clearHover.includes("clearWorldObjectTooltip()"), "clearing the hover clears the object's name card");
  assert.ok(!hoverName.includes("gameObjectLabel("),
    "a debug gameobject-entry label must not masquerade as a localized server name");
  // 4.04: through the shared tooltip's cursor mode (ui/Tooltip.ts), not a div of its own.
  assert.deepEqual(callArguments(await familyFunction("controls", "showWorldObjectTooltip"), "showTooltipAtPoint"),
    ["OBJECT_TIP", "worldObjectTooltip.content", "point.clientX", "point.clientY"],
    "the resolved hover name is painted in a cursor-following tooltip");
  const apply = await familyFunction("controls", "applyHoverCursor");
  assert.deepEqual(guardOf(apply, "showWorldObjectTooltip(objectName, point)"), ["objectName"]);
  assertOrder(apply, ["showWorldObjectTooltip(objectName, point)", "clearWorldObjectTooltip()"],
    "leaving an object must remove the hover tooltip");
  assert.deepEqual(guardOf(await familyFunction("controls", "updateHoverCursor"), "clearHoverCursor()"), ["drag.left || drag.right"],
    "starting a camera drag must remove the hover tooltip");
});

test("the first GO click waits once for its template, then revalidates the live object", async () => {
  const npc = await read("src/browser/ui/Npc.ts");
  const { world, connection } = await worldWithNpcs();
  try {
    // A click has a lifecycle-owned way to await the query it just started, and the answer releases it.
    assert.equal(world.gameObjectTemplate(GO_ENTRY, GO), undefined);
    assert.equal(connection.sentOf(OPCODES.CMSG_GAMEOBJECT_QUERY).length, 1);
    const answered = world.waitForGameObjectTemplate(GO_ENTRY, GO);
    assert.equal(world.waitForGameObjectTemplate(GO_ENTRY, GO), answered, "a second impatient click shares the wait");
    connection.push(OPCODES.SMSG_GAMEOBJECT_QUERY_RESPONSE, gameObjectQueryResponse(GO_ENTRY, goProtocol.GO_TYPE_DOOR, "Дверь"));
    await settle();
    assert.equal((await answered)?.name, "Дверь", "SMSG_GAMEOBJECT_QUERY_RESPONSE must release every matching one-shot waiter");
  } finally { world.close(); }

  const reuse = await worldWithNpcs();
  try {
    reuse.world.gameObjectTemplate(GO_ENTRY, GO);
    const waiting = reuse.world.waitForGameObjectTemplate(GO_ENTRY, GO);
    reuse.world.state.objects.set(GO, goObject(GO));
    reuse.connection.push(OPCODES.SMSG_GAMEOBJECT_QUERY_RESPONSE, gameObjectQueryResponse(GO_ENTRY, goProtocol.GO_TYPE_DOOR, "Дверь"));
    await settle();
    assert.equal(await waiting, undefined, "a guid reused for a fresh object generation must never inherit the old click");
  } finally { reuse.world.close(); }

  const destroyed = await worldWithNpcs();
  try {
    destroyed.world.gameObjectTemplate(GO_ENTRY, GO);
    const waiting = destroyed.world.waitForGameObjectTemplate(GO_ENTRY, GO);
    destroyed.connection.push(OPCODES.SMSG_DESTROY_OBJECT, new PacketWriter().u64(GO).u8(0).toUint8Array());
    await settle();
    assert.equal(await waiting, undefined, "destroying a GO must retire its deferred intent");
  } finally { destroyed.world.close(); }

  const closed = await worldWithNpcs();
  closed.world.gameObjectTemplate(GO_ENTRY, GO);
  const waiting = closed.world.waitForGameObjectTemplate(GO_ENTRY, GO);
  closed.world.close();
  assert.equal(await waiting, undefined, "closing or replacing a world must not retain deferred clicks");

  // UPDATE_OUT_OF_RANGE removes objects inside WorldState, so every object update retires the waiters it orphaned.
  for (const opcode of ["SMSG_UPDATE_OBJECT", "SMSG_COMPRESSED_UPDATE_OBJECT"]) {
    assertOrder(await opcodeBlock(opcode),["this.#applyObjectUpdate(", "this.#cancelStaleGameObjectTemplateWaiters()"],
      `${opcode}: UPDATE_OUT_OF_RANGE must retire a deferred click just like SMSG_DESTROY_OBJECT`);
  }
  const stale = await familyMember(WORLD_CLIENT, "#cancelStaleGameObjectTemplateWaiters");
  assert.deepEqual(guardOf(stale, "this.#cancelGameObjectTemplateWaiters(guid)"), ["this.state.objects.get(guid) !== waiter.object"]);

  assert.match(npc, /pendingGameObjectInteractions/,
    "two impatient clicks before one query response still produce only one interaction");
  assert.match(npc, /waitForGameObjectTemplate\(entry,\s*guid\)/);
  assert.match(npc, /current\s*!==\s*intent\.object|currentEntry\s*!==\s*entry/,
    "the response is ignored if that guid has been destroyed or reused, even for the same entry");
  assert.match(npc, /gameObjectAction\(world,\s*current,/,
    "range, type, Point and flags are evaluated again after the template arrives");
  assert.doesNotMatch(npc, /onGameObjectsChanged\s*=/,
    "deferred interaction must not steal the renderer/UI's legacy single callback");
});

test("all WotLK vendor title flags route both right-click and the target button", async () => {
  const [npc, frames] = await Promise.all([
    read("src/browser/ui/Npc.ts"),
    read("src/browser/ui/Frames.ts"),
  ]);
  assert.equal(NPC_FLAGS_VENDOR_MASK, 0x0f80,
    "generic, ammo, food, poison and reagent vendor flags occupy bits 0x80..0x800");
  assert.match(npc, /npcFlags\s*&\s*NPC_FLAGS_VENDOR_MASK/);
  assert.match(frames, /npcFlags\s*&\s*NPC_FLAGS_VENDOR_MASK/);
});

test("the target interact button is visible for every native neutral NPC service", async () => {
  const frames = await read("src/browser/ui/Frames.ts");
  assert.equal(NPC_FLAGS_INTERACTION_MASK & NPC_FLAGS_VENDOR_MASK, NPC_FLAGS_VENDOR_MASK,
    "every vendor bit is an interaction bit");
  assert.match(frames, /npcFlags\s*&\s*NPC_FLAGS_INTERACTION_MASK/,
    "flight masters, auctioneers, battleground masters, stable masters and mail NPCs need the same visible interact affordance as gossip NPCs");
  assert.doesNotMatch(frames, /\(npcFlags\s*&\s*0x0*03\)\s*===\s*0/,
    "gossip and quest bits alone do not describe all NPCs the interact dispatcher supports");
});

test("the GO name tooltip stays a compact label under the native skin", async () => {
  const css = (await read("src/browser/style.css")).replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/gs)]
    .filter(([, selector]) => selector.split(",").some((part) =>
      part.trim() === "body.native-wow-ui .ui-tooltip.world-object-tooltip"))
    .at(-1)?.[2] ?? "";
  assert.match(rule, /min-width:\s*0/);
  assert.match(rule, /width:\s*max-content/);
  assert.match(rule, /max-width:\s*min\([^;]*100vw/);
  assert.match(rule, /overflow:\s*visible/,
    "a one-line object name must not inherit the rich tooltip scrollbox");
  assert.match(rule, /white-space:\s*normal/);
});

test("technical game objects never enter the pick stack ahead of an interactive object", async () => {
  // 05.11 (7.60): the test is Wow.exe's own now (tests/game-object-highlight.test.mjs), and its caller holds the answer.
  // 22.10 ARC-2 S3a: `clickableGameObject` lives in GameObjectClickable.ts, shared with the renderer's published boxes.
  const flagged = (type, flags) => clickableGameObject({
    fields: new Map([[UPDATE_FIELDS.GAMEOBJECT_BYTES_1.offset, (type << 8) >>> 0], [UPDATE_FIELDS.GAMEOBJECT_FLAGS.offset, flags]]),
  });
  const answers = new Set();
  for (let type = 0; type < 40; type++) {
    for (const flags of [0, 0x10]) {
      assert.equal(flagged(type, flags), gameObjectMayHighlight(type, flags), `the scene asks Wow.exe's rule for type ${type}`);
      answers.add(flagged(type, flags));
    }
  }
  assert.deepEqual([...answers].sort(), [false, true], "some types answer the pointer and some never do");

  const draw = await familyMember(SIMPLE_SCENE, "draw");
  const gameObjectBranch = guardedBlock(draw, "this.#drawGameObject(");
  assert.deepEqual(gameObjectBranch.terms, ["object.typeId === 5"]);
  assert.equal(conditionTerms(initializerOf(gameObjectBranch.body, "clickable"))[0], "clickableGameObject(object)",
    "a GO gets a box only when its type can answer and it is selectable");
  assert.equal(callArguments(draw, "this.#drawGameObject")[6], "clickable");
  assert.deepEqual(guardOf(await familyMember(SIMPLE_SCENE, "#drawGameObject"), "this.#hits.push("), ["clickable"],
    "unsupported collision helpers must be rejected before they can hide a usable GO behind them in the hit stack");
});

test("NPC service replies belong to the current request and Escape retires the shared service", async () => {
  const windows = await read("src/browser/ui/Windows.ts");
  const { world, connection } = await worldWithNpcs();
  try {
    world.openGossip(NPC_A);
    world.openGossip(NPC_B);
    connection.push(OPCODES.SMSG_GOSSIP_MESSAGE, gossipPacket(NPC_A));
    await settle();
    assert.equal(world.gossip, undefined, "an old gossip response must not replace the newly requested NPC");
    connection.push(OPCODES.SMSG_GOSSIP_MESSAGE, gossipPacket(NPC_B));
    await settle();
    assert.equal(world.gossip?.guid, NPC_B);

    world.openVendor(NPC_A);
    world.openVendor(NPC_B);
    connection.push(OPCODES.SMSG_LIST_INVENTORY, new PacketWriter().u64(NPC_A).u8(0).u8(0).toUint8Array());
    await settle();
    assert.equal(world.vendor, undefined, "an old vendor inventory must not replace the newly requested vendor");
    connection.push(OPCODES.SMSG_LIST_INVENTORY, new PacketWriter().u64(NPC_B).u8(0).u8(0).toUint8Array());
    await settle();
    assert.equal(world.vendor?.guid, NPC_B);

    // Switching NPCs retires the current gossip page's request.
    world.openGossip(NPC_A);
    world.closeNpcServices();
    connection.push(OPCODES.SMSG_GOSSIP_MESSAGE, gossipPacket(NPC_A));
    await settle();
    assert.equal(world.gossip, undefined, "a closed service's gossip page does not come back");

    // An unsolicited or retired emblem result does not repaint another tabard editor.
    const repaints = [];
    world.events.on("TABARD_VENDOR_CHANGED", (payload) => repaints.push(payload.guid));
    const saved = () => new PacketWriter().i32(0).toUint8Array();
    connection.push(OPCODES.MSG_SAVE_GUILD_EMBLEM, saved());
    await settle();
    assert.deepEqual(repaints, [], "an unsolicited emblem result");
    world.openTabardVendor(NPC_A);
    connection.push(OPCODES.MSG_TABARDVENDOR_ACTIVATE, guidPacket(NPC_A));
    await settle();
    world.saveGuildEmblem(1, 2, 3, 4, 5);
    world.tabardVendorGuid = NPC_B;
    connection.push(OPCODES.MSG_SAVE_GUILD_EMBLEM, saved());
    await settle();
    assert.deepEqual(repaints, [NPC_A], "a result for a retired editor");
    world.tabardVendorGuid = NPC_A;
    world.saveGuildEmblem(1, 2, 3, 4, 5);
    connection.push(OPCODES.MSG_SAVE_GUILD_EMBLEM, saved());
    await settle();
    assert.deepEqual(repaints, [NPC_A, NPC_A], "the editor's own result repaints it");
  } finally { world.close(); }

  const taxiReply = await opcodeBlock("SMSG_ACTIVATETAXIREPLY");
  assert.ok(alternativeTerms(ifCondition(taxiReply, "!menu")).includes("client.taxiMenu !== menu"),
    "a reply to a closed flight request must not close a later flight map");
  assert.match(windows, /export function closeGameWindows\(\)[\s\S]{0,180}?closeNpcServiceWindow\(\)/,
    "Escape must cancel the same shared NPC lifecycle as its close button");
  assertOrder(await familyMember(WORLD_CLIENT, "closeNpcServices"), ["this.closeGossip()", "this.pendingTrainerGuid = undefined"],
    "switching NPCs must retire both the current gossip page and an in-flight trainer response");
});

test("a selected gossip option may open any server-authored NPC service for that same GUID", async () => {
  // Gossip option icons are decorative; the selected NPC GUID authorizes the service packet that follows.
  const { world, connection } = await worldWithNpcs();
  try {
    let gossipOpenAtMail;
    world.onMailChanged = () => { gossipOpenAtMail = world.gossip !== undefined; };
    world.openGossip(NPC_A);
    connection.push(OPCODES.SMSG_GOSSIP_MESSAGE, gossipPacket(NPC_A, [4]));
    await settle();
    assert.equal(world.gossip?.guid, NPC_A);
    connection.push(OPCODES.SMSG_SHOW_MAILBOX, guidPacket(NPC_A));
    await settle();
    assert.equal(world.mailboxGuid, 0n, "a mailbox nobody's option asked for stays shut");
    world.selectGossipOption(4);
    connection.push(OPCODES.SMSG_SHOW_MAILBOX, guidPacket(NPC_A));
    await settle();
    assert.equal(world.mailboxGuid, NPC_A, "the selected gossip NPC's service opens");
    assert.equal(world.gossip, undefined);
    assert.equal(gossipOpenAtMail, false, "the replaced gossip page must close before the service window is painted");
    const mailList = connection.sentOf(OPCODES.CMSG_GET_MAIL_LIST);
    assert.equal(mailList.length, 1, "a mailbox opened by a gossip option must fetch its letters just like a directly clicked mailbox");
    assert.equal(u64At(mailList[0].payload), NPC_A);
  } finally { world.close(); }

  for (const opcode of [
    "SMSG_QUESTGIVER_QUEST_LIST",
    "SMSG_LIST_INVENTORY",
    "SMSG_TRAINER_LIST",
    "SMSG_SHOWTAXINODES",
    "SMSG_BATTLEFIELD_LIST",
    "MSG_TABARDVENDOR_ACTIVATE",
    "MSG_AUCTION_HELLO",
    "SMSG_SHOW_BANK",
    "MSG_LIST_STABLED_PETS",
    "SMSG_SHOW_MAILBOX",
  ]) {
    const block = await opcodeBlock(opcode);
    // `this` in the class, `client` in a handler file.
    assert.ok(ifConditions(block).flat().some((term) => term.includes(".pendingGossipServiceGuid")),
      `${opcode} must accept the currently selected gossip NPC as well as a direct request`);
    assertOrder(block, [".pendingGossipServiceGuid", ".consumeGossipService("], `${opcode} consumes the gossip service it accepted`);
  }
  const textUpdate = await opcodeBlock("SMSG_NPC_TEXT_UPDATE");
  assert.deepEqual(guardOf(textUpdate, "client.onGossipChanged?.()"), ["client.gossip?.textId === text.id"],
    "late text from the replaced gossip page must not hide the shared service that followed it");
});

test("a character switch or exit retires the previous session's world subscriptions", async () => {
  // The realm connection outlives a character while every subscription below is per character:
  // a direct `world.events.on(` here would stack one more handler per switch and deliver every
  // packet to every past session's panels. All of them must flow through the session helpers,
  // which record the unsubscribe for the next entry or logout.
  const entry = await familySource("enterWorld");
  assert.ok(!entry.includes("world.events.on("),
    "enterWorld must subscribe through the session helper so re-entry retires the old session");
  assert.ok(!entry.includes("game.store?.events.on("),
    "store bindings ride the same session for the same reason");
  const enter = await familyFunction("enterWorld", "enterWorld");
  assert.equal(initializerOf(enter, "generation"), "entryLifecycle.begin()",
    "the next entry must retire the previous session before subscribing its own");
  assert.ok(allCallArguments(enter, "entryLifecycle.track").some((args) => args[0] === "bus.on(name, listener)"),
    "the session helpers must record their unsubscribes");
  assert.ok((await familyFunction("enterWorld", "retireEnterWorldSession")).includes("entryLifecycle.retire()"));
  assertOrder(await familyFunction("login", "resetWorldUi"), ["retireEnterWorldSession()", "game.store?.detach()"],
    "logout must retire the old event bus before dropping the store");
});
