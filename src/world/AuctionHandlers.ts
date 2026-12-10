/**
 * The auction house: its opening, its three lists, and the result of an auction command. The notices of a sale or
 * of being outbid are in `SessionHandlers.ts`.
 *
 * One of `WorldClient`'s packet handlers, of those asked first (`#handleUtilityPacket` there): a handler answers
 * `true` when the packet is its own, and a packet taken here skips the end of `#dispatch`. The state it fills and the
 * commands that ask for these packets are in `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  AUCTION_CANCEL, AUCTION_PLACE_BID, AUCTION_SELL_ITEM, auctionErrorText, parseAuctionCommandResult,
  parseAuctionHello, parseAuctionListResult,
} from "./AuctionProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleAuction(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.MSG_AUCTION_HELLO) {
    const hello = parseAuctionHello(packet.payload);
    if (hello.auctioneerGuid !== client.pendingAuctioneerGuid
      && hello.auctioneerGuid !== client.pendingGossipServiceGuid) return true;
    client.pendingAuctioneerGuid = 0n;
    client.consumeGossipService(hello.auctioneerGuid);
    client.auctioneerGuid = hello.auctioneerGuid;
    client.auctionMessage = hello.enabled ? undefined : { text: "Аукцион закрыт", error: true };
    const searched = hello.enabled && client.auctionHelloSearch?.() !== false;
    if (searched) client.searchAuctions();
    client.onAuctionChanged?.();
    client.events.emit("AUCTION_STATE_CHANGED", { kind: "hello", enabled: hello.enabled, houseId: hello.houseId, searched });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_AUCTION_LIST_RESULT) {
    client.auctions = parseAuctionListResult(packet.payload);
    client.onAuctionChanged?.();
    client.events.emit("AUCTION_STATE_CHANGED", { kind: "list" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_AUCTION_OWNER_LIST_RESULT) {
    client.ownAuctions = parseAuctionListResult(packet.payload);
    client.onAuctionChanged?.();
    client.events.emit("AUCTION_STATE_CHANGED", { kind: "owner" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_AUCTION_BIDDER_LIST_RESULT) {
    client.bidAuctions = parseAuctionListResult(packet.payload);
    client.onAuctionChanged?.();
    client.events.emit("AUCTION_STATE_CHANGED", { kind: "bidder" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_AUCTION_COMMAND_RESULT) {
    const result = parseAuctionCommandResult(packet.payload);
    client.auctionMessage = result.error === 0
      ? { text: "Готово", error: false }
      : { text: auctionErrorText(result.error), error: true };
    // The lists re-requested below, in send order: the stock model tells their answers from its own.
    const refreshed: ("list" | "owner" | "bidder")[] = [];
    if (result.error === 0 && client.auctioneerGuid !== 0n) {
      client.searchAuctions(client.auctionSearch);
      if (result.command === AUCTION_SELL_ITEM || result.command === AUCTION_CANCEL)
        client.listOwnAuctions();
      else if (result.command === AUCTION_PLACE_BID) client.listBidderAuctions();
      refreshed.push("list", ...(result.command === AUCTION_SELL_ITEM || result.command === AUCTION_CANCEL ? ["owner" as const]
        : result.command === AUCTION_PLACE_BID ? ["bidder" as const] : []));
    }
    client.onAuctionChanged?.();
    client.events.emit("AUCTION_STATE_CHANGED", {
      kind: "result", auctionId: result.auctionId, command: result.command, error: result.error, bagResult: result.bagResult,
      refreshed,
    });
    return true;
  }
  return false;
}
