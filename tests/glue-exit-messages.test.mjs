import assert from "node:assert/strict";
import test from "node:test";
import {
  assertOrder, blockAfter, callArguments, familyFunction, familySource, guardOf, ifCondition, initializerOf, memberSource,
} from "./source-pins.mjs";
import {
  GATEWAY_RESTARTING, describeFailure, WORLD_CONNECTION_LOST, worldConnectionLost,
} from "../dist/code/browser/glue/GlueMessages.js";
import { GATEWAY_RESTARTING_MESSAGE } from "../dist/code/browser/data/PatchChainChanged.js";
import { enterWorldRefusal } from "../dist/code/browser/glue/GlueEnterGate.js";
import { TransportClosedError } from "../dist/code/transport/WebSocketByteStream.js";

/**
 * 10.06 review, items 3 and 4: the way back from the world speaks in coded messages, never an
 * exception's text; a lost connection in the world is DISCONNECTED; and both front doors refuse a
 * character the core would kick with the client's own gate (FUN_004d9bd0), in its order.
 */

/** The front door's host: no part of `SOURCE_FAMILIES` yet (09.12: named `frontDoorHost` in the lane's report). */
const FRONT_DOOR_HOST = ["browser/glue/FrontDoorHost.ts"];

test("a read that failed in the world is DISCONNECTED, whatever broke it", () => {
  assert.equal(WORLD_CONNECTION_LOST.key, "DISCONNECTED");
  assert.equal(WORLD_CONNECTION_LOST.dialog, "OKAY");
  // What describeFailure says for a connection phase is not what the world loop says: a stream
  // error there is a login that failed, here it is a dropped connection.
  assert.equal(describeFailure(new Error("stream error"), "world").key, "CHAR_LOGIN_FAILED");
});

test("10.15: a world lost to the gateway's restart after an update says so; any other loss is DISCONNECTED", () => {
  const restart = worldConnectionLost(new TransportClosedError(4001, "Gateway restarting after an update", true));
  assert.equal(restart, GATEWAY_RESTARTING);
  assert.deepEqual([restart.dialog, restart.text], ["OKAY", "Сервер перезапускается после обновления"]);
  assert.equal(restart.text, GATEWAY_RESTARTING_MESSAGE, "the dialog and the patch banner say the same words");
  for (const other of [new TransportClosedError(1006, "", false), new TransportClosedError(1011, "Backend unavailable", true),
    new Error("stream error"), "not an Error", undefined]) {
    assert.equal(worldConnectionLost(other), WORLD_CONNECTION_LOST);
  }
});

test("a failed enter is coded: a dropped socket is DISCONNECTED, anything else CHAR_LOGIN_FAILED", () => {
  assert.equal(describeFailure(new TransportClosedError(1006, "", false), "world").key, "DISCONNECTED");
  assert.equal(describeFailure(new Error("Worldserver did not send opcode 0x236"), "world").key, "CHAR_LOGIN_FAILED");
  assert.ok(!describeFailure(new Error("Worldserver did not send opcode 0x236"), "world").text?.includes("opcode"));
});

test("the enter gate: 0x4 → 84, 0x01000000 → 85, both before 0x4000", () => {
  assert.equal(enterWorldRefusal(0), undefined);
  assert.equal(enterWorldRefusal(0x2000 | 0x400), undefined, "ghost and hidden helm are no reason");
  assert.equal(enterWorldRefusal(0x4 | 0x4000 | 0x01000000)?.code, 84);
  assert.equal(enterWorldRefusal(0x4 | 0x4000 | 0x01000000)?.key, "CHAR_LOGIN_LOCKED_FOR_TRANSFER");
  assert.equal(enterWorldRefusal(0x01000000 | 0x4000)?.code, 85);
  assert.equal(enterWorldRefusal(0x01000000 | 0x4000)?.key, "CHAR_LOGIN_LOCKED_BY_BILLING");
  assert.equal(enterWorldRefusal(0x4000)?.kind, "rename");
  assert.equal(enterWorldRefusal(0x4000)?.key, "CHAR_RENAME_DESCRIPTION");
});

test("the entry is guarded before anything is sent", async () => {
  // 09.12 (13.09): inside `enterWorld`, by order: both early returns come before the first thing the entry does.
  const source = await familyFunction("enterWorld", "enterWorld");
  assert.equal(ifCondition(source, "enterWorldRefusal("), "enterWorldRefusal(character.flags)");
  assertOrder(source, ["if (!game.world) return;", "if (enterWorldRefusal(character.flags)) return;",
    "entryLifecycle.begin()", "clearQuestLog();", "world.loginCharacter("], "the gate runs before the world is touched");
});

test("the world's two ways out carry coded messages, never error.message", async () => {
  // 09.12 (13.09): each exit inside its own handler of `enterWorld`, by the argument it leaves with.
  const source = await familyFunction("enterWorld", "enterWorld");
  const lostBlock = blockAfter(source, "world.onWorldError = (error) => {");
  assert.equal(initializerOf(lostBlock, "lost"), "worldConnectionLost(error)");
  assert.deepEqual(callArguments(lostBlock, "leaveWorld"), ['"connection-lost"', "lost"]);
  const failed = blockAfter(source, "} catch (error) {");
  assert.equal(initializerOf(failed, "message"), 'describeFailure(error, "world")');
  assert.deepEqual(callArguments(failed, "leaveWorld"), ['"enter-failed"', "message"]);
  const whole = await familySource("enterWorld");
  assert.doesNotMatch(whole, /characterStatus\.textContent = message;/, "no raw exception text on the panel");
  assert.doesNotMatch(whole, /const message = error instanceof Error \? error\.message/);
  // The front door draws the message through the corpus' own dialog, after the screen it belongs to.
  const back = memberSource(await familySource(FRONT_DOOR_HOST), "returnFromWorld");
  assert.deepEqual(guardOf(back, "handle?.runtime.api.showMessage(message)"), ["message"]);
  assertOrder(back, ["handle?.resume(plan.screen)", "showMessage(message)"], "the dialog is drawn over the screen");
  assert.doesNotMatch(back, /fireEvent\("OPEN_STATUS_DIALOG", "OKAY", message\)/);
});
