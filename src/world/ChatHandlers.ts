/**
 * What is said and done nearby: chat lines, the names that go with guids, emotes and text emotes. Channels are in
 * `ChannelHandlers.ts`.
 *
 * One of `WorldClient`'s packet handlers, of those asked first (`#handleUtilityPacket` there): a handler answers
 * `true` when the packet is its own, and a packet taken here skips the end of `#dispatch`. The state it fills and the
 * commands that ask for these packets are in `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  CHAT_MSG_TEXT_EMOTE, type ChatMessage, parseChatMessage, parseEmote, parseTextEmote,
} from "./ChatProtocol.js";
import { parseNameQueryResponse } from "./NameQueryProtocol.js";
import { CHAT_MSG_ADDON, LANG_ADDON, parseAddonMessageBody } from "./SessionProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

function recordChat(client: WorldClient, message: ChatMessage): void {
  message.at ??= Date.now();
  // The addon channel is ordinary chat with `LANG_ADDON` in the language field — read signed,
  // that is −1 — and a body split at the first tab into a prefix and a payload. Nothing marks
  // the split but the tab, and nothing but the language marks the message: an addon message on
  // the party channel is a party message the player must never see, so it is republished on its
  // own event and never reaches the chat log.
  if (message.language === (LANG_ADDON | 0) || message.type === CHAT_MSG_ADDON) {
    const body = parseAddonMessageBody(message.text);
    client.events.emit("ADDON_MESSAGE", {
      prefix: body.prefix,
      message: body.message,
      senderGuid: message.senderGuid,
      senderName: message.senderName,
      type: message.type,
    });
    return;
  }
  client.chatLog.push(message);
  if (client.chatLog.length > 500) client.chatLog.splice(0, client.chatLog.length - 500);
  if (!message.senderName) client.requestName(message.senderGuid);
  client.events.emit("CHAT_MESSAGE", message);
  client.onChatMessage?.(message);
}

export function handleChat(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_MESSAGECHAT || packet.opcode === OPCODES.SMSG_GM_MESSAGECHAT) {
    recordChat(client, parseChatMessage(packet.payload, packet.opcode === OPCODES.SMSG_GM_MESSAGECHAT));
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_NAME_QUERY_RESPONSE) {
    if (client.names.accept(parseNameQueryResponse(packet.payload))) {
      // Emote lines are sentences with a name inside them, so they are rewritten here rather
      // than merely redrawn: the renderer has no way to put a name back into finished prose.
      client.refreshEmoteLines();
      client.onNamesChanged?.();
    }
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_EMOTE) {
    const emote = parseEmote(packet.payload);
    client.onEmote?.(emote.guid, emote.emoteId);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_TEXT_EMOTE) {
    const emote = parseTextEmote(packet.payload);
    // Keep text emotes distinct from SMSG_EMOTE: the latter is only the animation edge and must
    // never cause a second sound lookup. Audio consumers subscribe to this event exclusively.
    client.events.emit("TEXT_EMOTE", emote);
    client.requestName(emote.guid);
    const message: ChatMessage = {
      type: CHAT_MSG_TEXT_EMOTE, language: 0, senderGuid: emote.guid, senderName: "",
      receiverGuid: 0n, receiverName: emote.targetName, channel: "", text: "", tag: 0,
      achievementId: 0, emote,
    };
    message.text = client.emoteLine(emote);
    client.pushLocalMessage(message);
    return true;
  }
  return false;
}
