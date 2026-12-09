import assert from "node:assert/strict";
import test from "node:test";
import { assertOrder, blockAfter, familyFunction } from "./source-pins.mjs";
import { EventBus } from "../dist/code/world/EventBus.js";
import { WorldEntryLifecycle } from "../dist/code/browser/app/WorldEntryLifecycle.js";

test("logout removes packet and store listeners before another character enters", () => {
  const lifecycle = new WorldEntryLifecycle();
  const packets = new EventBus();
  const store = new EventBus();
  const seen = [];
  const oldGeneration = lifecycle.begin();
  lifecycle.track(packets.on("LOGOUT_CHANGED", () => seen.push("old packet")));
  lifecycle.track(store.on("UNIT_HEALTH", () => seen.push("old store")));
  packets.emit("LOGOUT_CHANGED", { pending: false, complete: false });
  assert.deepEqual(seen, ["old packet"]);

  lifecycle.retire();
  assert.equal(lifecycle.isCurrent(oldGeneration), false);
  assert.equal(packets.listenerCount("LOGOUT_CHANGED"), 0);
  assert.equal(store.listenerCount("UNIT_HEALTH"), 0);
  packets.emit("LOGOUT_CHANGED", { pending: false, complete: true });
  store.emit("UNIT_HEALTH", { guid: 1n });
  assert.deepEqual(seen, ["old packet"], "retired character cannot update a returned screen");

  const newGeneration = lifecycle.begin();
  lifecycle.track(packets.on("LOGOUT_CHANGED", () => seen.push("new packet")));
  packets.emit("LOGOUT_CHANGED", { pending: false, complete: false });
  assert.deepEqual(seen, ["old packet", "new packet"]);
  assert.equal(lifecycle.isCurrent(newGeneration), true);
  lifecycle.retire();
  assert.equal(packets.listenerCount("LOGOUT_CHANGED"), 0);
});

test("a reply from a retired character login is gated before rebuilding world clients", async () => {
  // 09.12 (13.09): inside `enterWorld`: the guard sits between the login reply and the first client it builds.
  const source = await familyFunction("enterWorld", "enterWorld");
  const guard = "if (!entryLifecycle.isCurrent(generation) || game.world !== world) return;";
  const [reply, gated] = assertOrder(source, ["await world.loginCharacter(character.guid);", guard, "new TerrainClient("],
    "a reply from a retired login builds no asset client");
  assert.doesNotMatch(source.slice(reply, gated).replace(/\/\/[^\n]*/g, ""), /\bnew \w|game\.\w+ = /,
    "nothing is built between the reply and the guard");
  const failed = blockAfter(source, "} catch (error) {");
  assertOrder(failed, [guard, "hideLoadingScreen();"], "a late rejection cannot hide the new world loading screen");
});
