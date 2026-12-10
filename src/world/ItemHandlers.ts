/**
 * Items changing hands: an inventory error, a new item arriving, a vendor's list, buying and selling.
 *
 * One of `WorldClient`'s packet handlers, of those asked first (`#handleUtilityPacket` there): a handler answers
 * `true` when the packet is its own, and a packet taken here skips the end of `#dispatch`. The state it fills and the
 * commands that ask for these packets are in `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import { equipErrorText, parseInventoryChangeFailure, parseItemPushResult } from "./ItemProtocol.js";
import {
  buyErrorText, parseBuyFailed, parseBuyItem, parseListInventory, parseSellItem, sellErrorText,
} from "./VendorProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import { itemPushText } from "./WorldMessageTexts.js";
import type { WorldClient } from "./WorldClient.js";

export function handleItems(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_INVENTORY_CHANGE_FAILURE) {
    const failure = parseInventoryChangeFailure(packet.payload);
    client.itemMessage = failure.result === 0 ? undefined : { text: equipErrorText(failure), error: true };
    client.onItemMessage?.();
    client.events.emit("INVENTORY_CHANGE_FAILURE", failure);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ITEM_PUSH_RESULT) {
    const push = parseItemPushResult(packet.payload);
    // Group loot calls Player::SendNewItem with broadcast=true. Every group member receives
    // the packet, but its player GUID identifies whose inventory the realm actually changed.
    if (push.playerGuid !== client.state.selfGuid) return true;
    client.itemMessage = { text: itemPushText(client.knownName("item", push.itemId), push.count), error: false };
    client.onItemMessage?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LIST_INVENTORY) {
    const vendor = parseListInventory(packet.payload);
    if (vendor.guid !== client.pendingVendorGuid && vendor.guid !== client.pendingGossipServiceGuid) return true;
    client.pendingVendorGuid = 0n;
    client.consumeGossipService(vendor.guid);
    client.vendor = vendor;
    client.sweepItemRefunds();
    client.merchantMessage = client.vendor.error === undefined
      ? undefined
      : { text: "У торговца нечего купить", error: true };
    client.onVendorChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_BUY_ITEM) {
    const result = parseBuyItem(packet.payload);
    if (!client.vendor || result.guid !== client.vendor.guid) return true;
    const item = client.vendor?.items.find((candidate) => candidate.slot === result.slot);
    if (item && result.leftInStock >= 0) item.leftInStock = result.leftInStock;
    client.merchantMessage = { text: `Куплено: ${result.count} шт.`, error: false };
    client.onVendorChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_BUY_FAILED) {
    const failure = parseBuyFailed(packet.payload);
    if (!client.vendor || failure.guid !== client.vendor.guid) return true;
    client.merchantMessage = { text: buyErrorText(failure.error), error: true };
    client.onVendorChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SELL_ITEM) {
    // The server only ever writes this packet from SendSellError, so it always means failure.
    const failure = parseSellItem(packet.payload);
    if (!client.vendor || failure.guid !== client.vendor.guid) return true;
    client.merchantMessage = { text: sellErrorText(failure.error), error: true };
    client.onVendorChanged?.();
    return true;
  }
  return false;
}
