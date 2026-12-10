/**
 * The loot window: what was found, an item or the money leaving it, and its release. The rolls of a group are in
 * `LootRollHandlers.ts`.
 *
 * One of `WorldClient`'s packet handlers, of those asked first (`#handleUtilityPacket` there): a handler answers
 * `true` when the packet is its own, and a packet taken here skips the end of `#dispatch`. The state it fills and the
 * commands that ask for these packets are in `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  parseLootMoneyNotify, parseLootReleaseResponse, parseLootRemoved, parseLootResponse,
} from "./LootProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleLoot(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_LOOT_RESPONSE) {
    client.loot = parseLootResponse(packet.payload);
    client.onLootChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LOOT_REMOVED) {
    const slot = parseLootRemoved(packet.payload);
    const taken = client.loot?.slots.find((candidate) => candidate.index === slot);
    if (taken) taken.taken = true;
    client.onLootChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LOOT_CLEAR_MONEY) {
    if (client.loot) client.loot.gold = 0;
    client.onLootChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LOOT_MONEY_NOTIFY) {
    const notify = parseLootMoneyNotify(packet.payload);
    client.onLootMoney?.(notify.amount, notify.alone);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LOOT_RELEASE_RESPONSE) {
    const guid = parseLootReleaseResponse(packet.payload);
    if (client.loot?.guid === guid) client.loot = undefined;
    client.onLootChanged?.();
    return true;
  }
  return false;
}
