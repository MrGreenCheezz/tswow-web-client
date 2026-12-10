/**
 * Group loot: a roll starting, each roll, the winner, everybody passing, the master looter's candidates and the
 * players a corpse's loot belongs to.
 *
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. The state it fills and the commands that ask for these packets are in
 * `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  lootRollText, parseLootAllPassed, parseLootList, parseLootMasterList, parseLootRoll, parseLootRollWon,
  parseLootStartRoll,
} from "./LootRollProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

/**
 * Some result packets use a zero item GUID. Match those only when the remaining item fields
 * identify exactly one live roll; a slot shared by two corpses must never close the wrong one.
 */
function matchingLootRoll(client: WorldClient, identity: {
  itemGuid: bigint; itemSlot: number; itemId: number;
  randomSuffix: number; randomPropertyId: number;
}) {
  if (identity.itemGuid !== 0n) {
    const roll = client.lootRolls.get(identity.itemGuid);
    return roll?.start.itemSlot === identity.itemSlot ? roll : undefined;
  }
  const candidates = [...client.lootRolls.values()].filter((roll) =>
    !roll.won && !roll.passed
    && roll.start.itemSlot === identity.itemSlot
    && roll.start.itemId === identity.itemId
    && roll.start.randomSuffix === identity.randomSuffix
    && roll.start.randomPropertyId === identity.randomPropertyId);
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function handleLootRolls(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_LOOT_START_ROLL) {
    const start = parseLootStartRoll(packet.payload);
    client.lootRolls.set(start.itemGuid, { start, startedAt: Date.now(), votes: [] });
    client.events.emit("LOOT_ROLL_CHANGED", { itemSlot: start.itemSlot, newItemGuid: start.itemGuid });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LOOT_ROLL) {
    const vote = parseLootRoll(packet.payload);
    const roll = matchingLootRoll(client, vote);
    if (roll) roll.votes.push(vote);
    const name = client.names.get(vote.playerGuid);
    if (!name) client.requestName(vote.playerGuid);
    client.systemChat(lootRollText(vote, name ?? ""));
    client.events.emit("LOOT_ROLL_CHANGED", { itemSlot: vote.itemSlot });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LOOT_ROLL_WON) {
    const won = parseLootRollWon(packet.payload);
    const roll = matchingLootRoll(client, won);
    if (roll) roll.won = won;
    const name = client.names.get(won.winnerGuid);
    if (!name) client.requestName(won.winnerGuid);
    client.systemChat(`${name || "Игрок"} выигрывает предмет ${won.itemId} с броском ${won.rollNumber}`);
    client.events.emit("LOOT_ROLL_CHANGED", { itemSlot: won.itemSlot });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LOOT_ALL_PASSED) {
    const passed = parseLootAllPassed(packet.payload);
    const roll = matchingLootRoll(client, passed);
    if (roll) roll.passed = true;
    client.systemChat(`Все пропустили предмет ${passed.itemId}`);
    client.events.emit("LOOT_ROLL_CHANGED", { itemSlot: passed.itemSlot });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LOOT_MASTER_LIST) {
    client.masterLootCandidates = parseLootMasterList(packet.payload);
    for (const guid of client.masterLootCandidates) client.requestName(guid);
    client.events.emit("LOOT_ROLL_CHANGED", { itemSlot: undefined });
    client.onLootChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LOOT_LIST) {
    client.lootOwners = parseLootList(packet.payload);
    if (client.state.objects.has(client.lootOwners.corpseGuid)) client.lootOwnersByUnit.set(client.lootOwners.corpseGuid, client.lootOwners); // 5.28 (L6)
    // The window names them ("master looter: …"); both are packed and may be empty (5.28).
    if (client.lootOwners.masterLooterGuid !== 0n) client.requestName(client.lootOwners.masterLooterGuid);
    if (client.lootOwners.allowedLooterGuid !== 0n) client.requestName(client.lootOwners.allowedLooterGuid);
    client.events.emit("LOOT_LIST_CHANGED", { corpseGuid: client.lootOwners.corpseGuid });
    client.onLootChanged?.();
    return true;
  }
  return false;
}
