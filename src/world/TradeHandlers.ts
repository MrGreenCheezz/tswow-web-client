/**
 * Trading with a player: each step of the trade's status, and what the other side has put up.
 *
 * One of `WorldClient`'s packet handlers, of those asked first (`#handleUtilityPacket` there): a handler answers
 * `true` when the packet is its own, and a packet taken here skips the end of `#dispatch`. The state it fills and the
 * commands that ask for these packets are in `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import { SOCIAL_FLAG_IGNORED } from "./ContactProtocol.js";
import { formatGlobalStringByName } from "./GlobalStringFormat.js";
import { equipErrorText } from "./ItemProtocol.js";
import {
  parseTradeStatus, parseTradeStatusExtended, TRADE_STATUS_BEGIN_TRADE, TRADE_STATUS_BUSY,
  TRADE_STATUS_CLOSE_WINDOW, TRADE_STATUS_NOT_ON_TAPLIST, TRADE_STATUS_OPEN_WINDOW, TRADE_STATUS_TRADE_ACCEPT,
  TRADE_STATUS_TRADE_CANCELED, TRADE_STATUS_TRADE_COMPLETE, tradeStatusText,
} from "./TradeProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleTrade(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_TRADE_STATUS) {
    const info = parseTradeStatus(packet.payload);
    // 5.25, Wow.exe 0x5873e0 status 1: an offer from someone on the ignore list is answered
    // CMSG_IGNORE_TRADE (0x703ee0); with blockTrades on, CMSG_BUSY_TRADE (0x703e70) and
    // ERR_TRADE_BLOCKED_S naming them (message 0xca, a system line). Neither opens a request.
    if (info.status === TRADE_STATUS_BEGIN_TRADE && info.traderGuid !== 0n && !client.tradeOpen && !client.tradePending) {
      const ignored = client.contacts?.contacts.some((contact) => contact.guid === info.traderGuid
        && (contact.flags & SOCIAL_FLAG_IGNORED) !== 0) ?? false;
      if (ignored || client.blockTrades()) {
        if (!client.closed) client.connection.send(ignored ? OPCODES.CMSG_IGNORE_TRADE : OPCODES.CMSG_BUSY_TRADE);
        client.tradeRefused = true;
        if (!ignored) {
          client.recordSystemLine(formatGlobalStringByName("ERR_TRADE_BLOCKED_S",
            [client.names.get(info.traderGuid) ?? ""], "%s предлагает вам обмен. Вы отказались."));
        }
        return true;
      }
    }
    // The core's TradeCancel(true, …) echoes the refusal (BUSY 0, IGNORE_YOU 14) to the refuser too;
    // Wow.exe says nothing then (0x5873e0 cases 0 and 0xe need a trade partner, and none was kept).
    if (client.tradeRefused && !client.tradeOpen && !client.tradePending && (info.status === TRADE_STATUS_BUSY || info.status === 14)) {
      client.tradeRefused = false;
      return true;
    }
    if (info.status === TRADE_STATUS_BEGIN_TRADE) {
      client.tradeRefused = false;
      client.tradeOpen = false;
      client.tradePending = true;
      client.tradeBeginRequested = false;
      client.localTradeSlots.clear();
      client.localTradeGold = undefined;
      client.myOffer = undefined;
      client.theirOffer = undefined;
      client.tradePartnerGuid = info.traderGuid;
      client.tradePartnerAccepted = false;
      client.requestName(info.traderGuid);
    } else if (info.status === TRADE_STATUS_OPEN_WINDOW) {
      client.tradeOpen = true;
      client.tradePending = false;
      client.tradeBeginRequested = false;
    } else if (info.status === TRADE_STATUS_NOT_ON_TAPLIST) {
      // NOT_ON_TAPLIST: the core rejected one offered slot without closing the trade.
      client.localTradeSlots.delete(info.slot);
    } else if (info.status === TRADE_STATUS_TRADE_ACCEPT) {
      client.tradePartnerAccepted = true;
    } else if (info.status === TRADE_STATUS_TRADE_CANCELED || info.status === TRADE_STATUS_TRADE_COMPLETE || info.status === TRADE_STATUS_CLOSE_WINDOW) {
      client.closeTrade();
      if (info.status === TRADE_STATUS_CLOSE_WINDOW && info.result !== 0) {
        const owner = info.targetResult ? "У партнёра: " : "";
        client.systemChat(`Обмен не завершён: ${owner}${equipErrorText({ result: info.result })}`);
      }
    } else {
      client.tradePartnerAccepted = false;
    }
    client.tradeMessage = tradeStatusText(info.status) || undefined;
    client.onTradeChanged?.();
    client.events.emit("TRADE_STATE_CHANGED", { kind: "status", status: info.status });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_TRADE_STATUS_EXTENDED) {
    const offer = parseTradeStatusExtended(packet.payload);
    if (offer.traderData) client.theirOffer = offer;
    else client.myOffer = offer;
    client.onTradeChanged?.();
    client.events.emit("TRADE_STATE_CHANGED", { kind: "offer", trader: offer.traderData });
    return true;
  }
  return false;
}
