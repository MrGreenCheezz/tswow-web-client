/**
 * The guild bank and the guild's logs: tabs and their items, the bank log and the event log, rank permissions, the
 * money left to withdraw, tab texts, and the tabard designer's answers.
 *
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. The state it fills and the commands that ask for these packets are in
 * `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  guildEmblemErrorText, parseGuildBankList, parseGuildBankLog, parseGuildBankMoneyWithdrawn, parseGuildBankTabText,
  parseGuildEventLog, parseGuildPermissions, parseSaveGuildEmblem, parseTabardVendorActivate,
} from "./GuildBankProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleGuildBank(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_GUILD_BANK_LIST) {
    const list = parseGuildBankList(packet.payload);
    // An incremental update names only the slots that moved, so it is folded into what is held
    // rather than replacing it; a full refresh of the same tab is the replacement.
    const held = client.guildBank;
    if (!held || list.fullUpdate || held.tabId !== list.tabId) {
      client.guildBank = list;
    } else {
      held.money = list.money;
      held.withdrawalsRemaining = list.withdrawalsRemaining;
      for (const item of list.items) {
        const index = held.items.findIndex((candidate) => candidate.slot === item.slot);
        if (item.itemId === 0) {
          if (index >= 0) held.items.splice(index, 1);
        } else if (index >= 0) {
          held.items[index] = item;
        } else {
          held.items.push(item);
        }
      }
    }
    client.events.emit("GUILD_BANK_CHANGED", { list });
    return true;
  }
  if (packet.opcode === OPCODES.MSG_GUILD_BANK_LOG_QUERY) {
    client.guildBankLog = parseGuildBankLog(packet.payload);
    for (const entry of client.guildBankLog.entries) client.requestName(entry.playerGuid);
    client.events.emit("GUILD_BANK_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.MSG_GUILD_EVENT_LOG_QUERY) {
    client.guildEventLog = parseGuildEventLog(packet.payload);
    for (const entry of client.guildEventLog) {
      client.requestName(entry.playerGuid);
      if (entry.otherGuid !== 0n) client.requestName(entry.otherGuid);
    }
    client.onGuildChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.MSG_GUILD_PERMISSIONS) {
    client.guildPermissions = parseGuildPermissions(packet.payload);
    client.events.emit("GUILD_BANK_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.MSG_GUILD_BANK_MONEY_WITHDRAWN) {
    client.guildBankWithdrawRemaining = parseGuildBankMoneyWithdrawn(packet.payload);
    client.events.emit("GUILD_BANK_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.MSG_QUERY_GUILD_BANK_TEXT) {
    // Also arrives unasked: setting a tab's text broadcasts this to the whole guild.
    const text = parseGuildBankTabText(packet.payload);
    client.guildBankTabText.set(text.tabId, text.text);
    client.events.emit("GUILD_BANK_CHANGED", { textTab: text.tabId });
    return true;
  }
  if (packet.opcode === OPCODES.MSG_SAVE_GUILD_EMBLEM) {
    if (client.pendingTabardSaveGuid === 0n || client.pendingTabardSaveGuid !== client.tabardVendorGuid) return true;
    client.pendingTabardSaveGuid = 0n;
    const error = parseSaveGuildEmblem(packet.payload);
    client.tabardMessage = { text: guildEmblemErrorText(error), error: error !== 0 };
    client.events.emit("TABARD_VENDOR_CHANGED", { guid: client.tabardVendorGuid });
    return true;
  }
  if (packet.opcode === OPCODES.MSG_TABARDVENDOR_ACTIVATE) {
    const guid = parseTabardVendorActivate(packet.payload);
    if (guid !== client.pendingTabardVendorGuid && guid !== client.pendingGossipServiceGuid) return true;
    client.pendingTabardVendorGuid = 0n;
    client.consumeGossipService(guid);
    client.tabardVendorGuid = guid;
    client.tabardMessage = undefined;
    client.pendingTabardSaveGuid = 0n;
    client.events.emit("TABARD_VENDOR_CHANGED", { guid: client.tabardVendorGuid });
    return true;
  }
  return false;
}
