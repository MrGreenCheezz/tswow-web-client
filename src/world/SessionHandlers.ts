/**
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. The state it fills and the commands that ask for these packets are in
 * `WorldClient.ts`.
 */
import { playerInventory, slotAt } from "../browser/game/Inventory.js";
import { OPCODES } from "../generated/opcodes.js";
import { UPDATE_FIELDS } from "../generated/updateFields.js";
import {
  parseAuctionBidderNotification, parseAuctionListPendingSales, parseAuctionOwnerNotification,
} from "./AuctionProtocol.js";
import {
  BARBER_SHOP_RESULT_SUCCESS, barberShopResultText, parseBarberShopResult, parseCharacterServiceResult,
} from "./CharacterServiceProtocol.js";
import { parseEnableBarberShop, parseFishingFailure, parseGameObjectPageText } from "./GameObjectProtocol.js";
import { formatGlobalStringByName } from "./GlobalStringFormat.js";
import { buildGetMailList, parseShowMailbox } from "./MailProtocol.js";
import {
  parseCreatureQueryResponse, parseItemNameQueryResponse, parseItemQueryResponse, parseItemTextQueryResponse,
  parsePageTextQueryResponse,
} from "./QueryCacheProtocol.js";
import {
  chatServerMessageText, inflateAccountData, parseAccountDataTimes, parseAddonInfo, parseChatServerMessage,
  parseClientCacheVersion, parseDeclinedNamesResult, parseEmptySessionPacket, parseFeatureSystemStatus,
  parseLogoutResponse, parseMotd, parseNotification, parseQueryTimeResponse, parseRealmSplit, parseTutorialFlags,
  parseUpdateAccountData, parseUpdateAccountDataComplete, parseWardenData,
} from "./SessionProtocol.js";
import { parsePlayObjectSound, parsePlaySound } from "./SoundProtocol.js";
import {
  GMTICKET_QUEUE_STATUS_ENABLED, GMTICKET_STATUS_HASTEXT, isTicketSuccess, parseGmResponse,
  parseGmResponseStatusUpdate, parseGmTicket, parseGmTicketStatusUpdate, parseTicketResponse,
  parseTicketSystemStatus, ticketResponseText,
} from "./TicketProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

/** Account blobs are stored as C strings, so what comes back has to be decoded, not sliced. */
const TEXT_DECODER = new TextDecoder();

/**
 * The session itself: what the account remembers, what the realm announces, what a query
 * answers, the ticket window, the barber's chair and the sounds.
 *
 * Slice P8. Two threads run through it. The account blobs and the addon block are deflate on the
 * wire in both directions. Inflating used to be a `DecompressionStream`, which made this the one
 * asynchronous handler and held every later packet for several task turns; it is a synchronous
 * call now (`inflateAccountData`, P1-21a), so the loop goes on in the same turn. The five query answers are the replacement for the original
 * client's `WDB` cache: they are asked for once, kept for the session, and thrown away when
 * `SMSG_CLIENTCACHE_VERSION` says the realm's data moved, which is the one job that packet has.
 */
export function handleSession(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_ACCOUNT_DATA_TIMES) {
    client.accountDataTimes = parseAccountDataTimes(packet.payload);
    client.events.emit("ACCOUNT_DATA_CHANGED", { type: undefined });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_UPDATE_ACCOUNT_DATA) {
    const blob = parseUpdateAccountData(packet.payload);
    if (blob.decompressedSize === 0) client.accountData.delete(blob.type);
    else {
      const plain = inflateAccountData(blob.compressed, blob.decompressedSize);
      // The stored value is a C string: the server wrote it out of a std::string and the
      // terminator travels with it, so the last byte is dropped rather than kept as a NUL.
      const end = plain.indexOf(0) < 0 ? plain.byteLength : plain.indexOf(0);
      client.accountData.set(blob.type, { time: blob.time, text: TEXT_DECODER.decode(plain.subarray(0, end)) });
    }
    client.events.emit("ACCOUNT_DATA_CHANGED", { type: blob.type });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_UPDATE_ACCOUNT_DATA_COMPLETE) {
    client.events.emit("ACCOUNT_DATA_CHANGED", { type: parseUpdateAccountDataComplete(packet.payload) });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_TUTORIAL_FLAGS) {
    client.tutorialFlags = parseTutorialFlags(packet.payload);
    client.events.emit("TUTORIALS_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_FEATURE_SYSTEM_STATUS) {
    client.featureStatus = parseFeatureSystemStatus(packet.payload);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CLIENTCACHE_VERSION) {
    const version = parseClientCacheVersion(packet.payload);
    // The whole point of this packet: the realm's static data changed, so anything cached from a
    // query is stale. Dropping the maps costs a few packets and removes the entire class of bug
    // the original client's WDB files are famous for.
    if (version !== client.clientCacheVersion) client.clearQueryCache();
    client.clientCacheVersion = version;
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_REALM_SPLIT) {
    client.realmSplit = parseRealmSplit(packet.payload);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_QUERY_TIME_RESPONSE) {
    client.serverTime = parseQueryTimeResponse(packet.payload);
    client.serverTimeReceived = performance.now();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_MOTD) {
    client.motd = parseMotd(packet.payload);
    for (const line of client.motd) client.events.emit("SESSION_MESSAGE", { text: line, kind: "motd" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_NOTIFICATION) {
    client.notification = parseNotification(packet.payload);
    client.events.emit("SESSION_MESSAGE", { text: client.notification, kind: "notification" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CHAT_SERVER_MESSAGE) {
    client.events.emit("SESSION_MESSAGE", {
      text: chatServerMessageText(parseChatServerMessage(packet.payload)), kind: "server",
    });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SET_PLAYER_DECLINED_NAMES_RESULT) {
    const result = parseDeclinedNamesResult(packet.payload);
    client.serviceMessage = {
      text: result.result === 0 ? "Склонения имени приняты" : "Склонения имени отклонены",
      error: result.result !== 0,
    };
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ADDON_INFO) {
    // Readable only because the count comes from what this client declared: the packet carries
    // none of its own.
    client.addonInfo = parseAddonInfo(packet.payload, client.declaredAddons);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_WARDEN_DATA) {
    // RC4 over a key derived from the session key. Answering wrongly is worse than not
    // answering — the server kicks on a bad response and waits on a missing one — so the bytes
    // are counted and dropped. This realm has Warden off, so this should never run.
    parseWardenData(packet.payload);
    client.wardenPackets++;
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_LOGOUT_RESPONSE) {
    const response = parseLogoutResponse(packet.payload);
    client.logout = response;
    // A granted logout is not the end: the countdown runs on the server and SMSG_LOGOUT_COMPLETE
    // is what ends the session. Treating a zero result as "we are out" leaves twenty seconds of
    // world running behind a logged-out interface.
    client.events.emit("LOGOUT_CHANGED", { pending: response.result === 0, complete: false });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LOGOUT_COMPLETE) {
    parseEmptySessionPacket(packet.payload);
    client.loggedOut = true;
    client.logout = undefined;
    client.events.emit("LOGOUT_CHANGED", { pending: false, complete: true });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LOGOUT_CANCEL_ACK) {
    parseEmptySessionPacket(packet.payload);
    client.logout = undefined;
    client.events.emit("LOGOUT_CHANGED", { pending: false, complete: false });
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_CREATURE_QUERY_RESPONSE) {
    const template = parseCreatureQueryResponse(packet.payload);
    client.creatureTemplates.set(template.entry, template);
    client.creatureTemplatesRevision++; // 22.10 ARC-2 S2a
    client.events.emit("QUERY_CACHE_CHANGED", { kind: "creature", id: template.entry });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ITEM_QUERY_SINGLE_RESPONSE) {
    const template = parseItemQueryResponse(packet.payload);
    client.itemTemplates.set(template.entry, template);
    client.events.emit("QUERY_CACHE_CHANGED", { kind: "item", id: template.entry });
    for (const [guid, pending] of client.pendingItemUses) {
      if (pending.entry !== template.entry) continue;
      client.pendingItemUses.delete(guid);
      const inventory = playerInventory(client.state);
      if (inventory && slotAt(inventory, pending.bag, pending.slot)?.guid === guid) {
        client.useItem(pending.bag, pending.slot, guid);
      }
    }
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ITEM_NAME_QUERY_RESPONSE) {
    const name = parseItemNameQueryResponse(packet.payload);
    client.itemSetNames.set(name.entry, name);
    client.events.emit("QUERY_CACHE_CHANGED", { kind: "itemSet", id: name.entry });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ITEM_TEXT_QUERY_RESPONSE) {
    const text = parseItemTextQueryResponse(packet.payload);
    if (text.guid !== 0n) client.itemTexts.set(text.guid, text.text);
    client.events.emit("QUERY_CACHE_CHANGED", { kind: "itemText", id: text.guid });
    if (text.guid !== 0n) client.events.emit("ITEM_TEXT_RECEIVED", { guid: text.guid });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PAGE_TEXT_QUERY_RESPONSE) {
    const page = parsePageTextQueryResponse(packet.payload);
    client.pageTexts.set(page.pageId, page);
    // The server walks the chain itself and sends one packet per page, so the rest of the book
    // arrives unasked; marking each as asked stops a re-request when the reader turns the page.
    client.pagesAsked.add(page.pageId);
    client.events.emit("QUERY_CACHE_CHANGED", { kind: "page", id: page.pageId });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GAMEOBJECT_PAGETEXT) {
    const guid = parseGameObjectPageText(packet.payload);
    client.openPageObject = guid;
    // The packet names no page. Which page this object holds is in its template, so opening a
    // sign is three round trips deep: this, then the template, then the page text itself.
    const entry = client.state.objects.get(guid)?.fields.get(UPDATE_FIELDS.OBJECT_FIELD_ENTRY.offset) ?? 0;
    if (entry !== 0) client.gameObjectTemplate(entry, guid);
    client.events.emit("ITEM_TEXT_OPENED", { kind: "object", guid });
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_GMTICKET_GETTICKET) {
    const ticket = parseGmTicket(packet.payload);
    client.gmTicket = ticket.status === GMTICKET_STATUS_HASTEXT ? ticket : undefined;
    // 3.24: the status word too — the stock help frame's UPDATE_TICKET tells 0 (an error) from «none».
    client.events.emit("GM_TICKET_CHANGED", { kind: "snapshot", status: ticket.status });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GMTICKET_CREATE
    || packet.opcode === OPCODES.SMSG_GMTICKET_UPDATETEXT
    || packet.opcode === OPCODES.SMSG_GMTICKET_DELETETICKET) {
    const response = parseTicketResponse(packet.payload);
    client.ticketMessage = { text: ticketResponseText(response), error: !isTicketSuccess(response) };
    if (packet.opcode === OPCODES.SMSG_GMTICKET_DELETETICKET && isTicketSuccess(response)) client.gmTicket = undefined;
    // 3.24: which answer and its code, for the stock help frame (Wow.exe 0x005ad240).
    const request = packet.opcode === OPCODES.SMSG_GMTICKET_CREATE ? "create"
      : packet.opcode === OPCODES.SMSG_GMTICKET_UPDATETEXT ? "update" : "delete";
    client.events.emit("GM_TICKET_CHANGED", { kind: "result", request, status: response });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GMTICKET_SYSTEMSTATUS) {
    const status = parseTicketSystemStatus(packet.payload);
    client.ticketsEnabled = status === GMTICKET_QUEUE_STATUS_ENABLED;
    client.events.emit("GM_TICKET_CHANGED", { kind: "system", status });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GMRESPONSE_RECEIVED) {
    client.gmResponse = parseGmResponse(packet.payload);
    client.events.emit("GM_TICKET_CHANGED", { kind: "response" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GMRESPONSE_STATUS_UPDATE) {
    client.ticketSurveyPending = parseGmResponseStatusUpdate(packet.payload);
    client.gmResponse = undefined;
    // 3.24: Wow.exe (0x005ad240) forgets the ticket with the response, then asks the survey or says «none».
    client.gmTicket = undefined;
    client.events.emit("GM_TICKET_CHANGED", { kind: "resolved" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GM_TICKET_STATUS_UPDATE) {
    // 11.11 (3.24): Wow.exe 0x005ad240 — 1/4 ask the ticket again; 2/3 forget ticket and response (TicketProtocol.ts).
    const update = parseGmTicketStatusUpdate(packet.payload);
    if (update === "refresh") client.requestTicket();
    else if (update !== "none") {
      client.gmTicket = undefined;
      client.gmResponse = undefined;
      client.ticketSurveyPending = update === "survey";
      client.events.emit("GM_TICKET_CHANGED", { kind: "resolved" });
    }
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_ENABLE_BARBER_SHOP) {
    parseEnableBarberShop(packet.payload);
    client.barberShopOpen = true;
    client.events.emit("BARBER_SHOP", { open: true });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_BARBER_SHOP_RESULT) {
    const result = parseBarberShopResult(packet.payload);
    client.serviceMessage = { text: barberShopResultText(result), error: result !== BARBER_SHOP_RESULT_SUCCESS };
    // Success stands the character up, which closes the window; a refusal leaves it open.
    if (result === BARBER_SHOP_RESULT_SUCCESS) client.barberShopOpen = false;
    client.events.emit("CHARACTER_SERVICE", { kind: "barber", result });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CHAR_RENAME
    || packet.opcode === OPCODES.SMSG_CHAR_CUSTOMIZE
    || packet.opcode === OPCODES.SMSG_CHAR_FACTION_CHANGE) {
    const kind = packet.opcode === OPCODES.SMSG_CHAR_RENAME ? "rename"
      : packet.opcode === OPCODES.SMSG_CHAR_CUSTOMIZE ? "customize" : "factionChange";
    const result = parseCharacterServiceResult(packet.payload, kind);
    client.characterService = result;
    client.events.emit("CHARACTER_SERVICE", { kind, result: result.result });
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_PLAY_SOUND || packet.opcode === OPCODES.SMSG_PLAY_MUSIC) {
    client.lastSound = parsePlaySound(packet.payload, packet.opcode === OPCODES.SMSG_PLAY_MUSIC);
    client.events.emit("PLAY_SOUND", client.lastSound);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PLAY_OBJECT_SOUND) {
    client.lastSound = parsePlayObjectSound(packet.payload);
    client.events.emit("PLAY_SOUND", client.lastSound);
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_FISH_ESCAPED || packet.opcode === OPCODES.SMSG_FISH_NOT_HOOKED) {
    parseFishingFailure(packet.payload);
    client.events.emit("SESSION_MESSAGE", {
      text: packet.opcode === OPCODES.SMSG_FISH_ESCAPED ? "Рыба сорвалась" : "Рыба ещё не клюнула",
      kind: "notification",
    });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SHOW_MAILBOX) {
    const mailboxGuid = parseShowMailbox(packet.payload);
    if (mailboxGuid !== client.pendingGossipServiceGuid) return true;
    client.consumeGossipService(mailboxGuid);
    client.mailboxGuid = mailboxGuid;
    client.mailMessage = undefined;
    client.connection.send(OPCODES.CMSG_GET_MAIL_LIST, buildGetMailList(mailboxGuid));
    client.onMailChanged?.();
    client.events.emit("MAIL_STATE_CHANGED", { kind: "open" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_AUCTION_BIDDER_NOTIFICATION) {
    const notification = parseAuctionBidderNotification(packet.payload);
    // One packet for "you won" and "you were outbid": the winner hears its own guid with bid and
    // difference zero (AuctionHouseMgr.cpp:173), the outbid player the NEW bidder's guid (:277).
    // So "mine" is the character's guid — not the unit it steers, which is a vehicle's in a
    // vehicle and nobody's under fear or a charm, and turned a won lot into an outbid one. The
    // controlled unit stands in only before the self CREATE has named the character.
    const character = client.state.selfGuid ?? client.controlledGuid;
    const mine = character !== undefined && notification.bidderGuid === character;
    // The stock lines (the words FrameXmlAuction's notice prints too); the packet has no price
    // for a win, so none is printed.
    const item = client.nameOf("item", notification.itemId);
    client.auctionMessage = {
      text: mine
        ? formatGlobalStringByName("ERR_AUCTION_WON_S", [item], "Вы выиграли торги. Куплен предмет: %s.")
        : formatGlobalStringByName("ERR_AUCTION_OUTBID_S", [item], "%s: предмет перекуплен."),
      error: !mine,
    };
    client.onAuctionChanged?.();
    client.events.emit("AUCTION_STATE_CHANGED", {
      kind: "bidderNotification", auctionId: notification.auctionId, itemId: notification.itemId,
      randomPropertyId: notification.randomPropertyId, won: mine, bid: notification.bidSum,
    });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_AUCTION_OWNER_NOTIFICATION) {
    const sold = parseAuctionOwnerNotification(packet.payload);
    // A sale and an expiry send this same packet (AuctionHouseMgr.cpp:226, :250); an expiry has
    // no bid. Stock words either way, as FrameXmlAuction's notice chooses them.
    const item = client.nameOf("item", sold.itemEntry);
    client.auctionMessage = {
      text: sold.bid > 0
        ? formatGlobalStringByName("ERR_AUCTION_SOLD_S", [item], "На ваш товар \"%s\" нашелся покупатель.")
        : formatGlobalStringByName("ERR_AUCTION_EXPIRED_S", [item], "Ваш товар (%s) снят с аукциона."),
      error: false,
    };
    client.onAuctionChanged?.();
    client.events.emit("AUCTION_STATE_CHANGED", {
      kind: "ownerNotification", auctionId: sold.auctionId, itemId: sold.itemEntry,
      randomPropertyId: sold.randomPropertyId, bid: sold.bid,
    });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_AUCTION_LIST_PENDING_SALES) {
    // Always zero in this core: the loop that would fill it is commented out.
    parseAuctionListPendingSales(packet.payload);
    return client.ignorePacket(packet);
  }
  return false;
}
