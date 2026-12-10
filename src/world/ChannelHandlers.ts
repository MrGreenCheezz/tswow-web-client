/**
 * Chat channels: joining and leaving, member lists and counts, and the server's refusals to deliver a message.
 *
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. The state it fills and the commands that ask for these packets are in
 * `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  type ChannelMember, type ChannelNotify, channelNotifyText, CHAT_JOINED_NOTICE, CHAT_LEFT_NOTICE,
  CHAT_MODE_CHANGE_NOTICE, CHAT_YOU_JOINED_NOTICE, CHAT_YOU_LEFT_NOTICE, chatRestrictedText, parseChannelList,
  parseChannelMemberCount, parseChannelNotify, parseChatPlayerName, parseChatRestricted, parseComplainResult,
  parseUserlistChange,
} from "./ChannelProtocol.js";
import { CHAT_MSG_SYSTEM } from "./ChatProtocol.js";
import { formatGlobalStringByName } from "./GlobalStringFormat.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleChannels(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_CHANNEL_NOTIFY) {
    const notify = parseChannelNotify(packet.payload);
    if (notify.guid !== 0n) client.requestName(notify.guid);
    if (notify.actorGuid !== 0n) client.requestName(notify.actorGuid);
    // Joining is membership: until now only a roster, a member count or a userlist packet put a
    // channel here, and a freshly `/join`-ed custom channel gets none of those, so every line said
    // in it was dropped by the stock chat's channel filter (it matches lines against this map).
    if (notify.code === CHAT_YOU_JOINED_NOTICE) recordJoinedChannel(client, notify);
    const held = client.channels.get(notify.channel);
    if (held && notify.code === CHAT_MODE_CHANGE_NOTICE) {
      const member = held.members.find((candidate) => candidate.guid === notify.guid);
      if (member) member.flags = notify.newMemberFlags;
    }
    if (held && notify.code === CHAT_LEFT_NOTICE) {
      held.members = held.members.filter((candidate) => candidate.guid !== notify.guid);
    }
    if (held && notify.code === CHAT_JOINED_NOTICE && !held.members.some((c) => c.guid === notify.guid)) {
      held.members.push({ guid: notify.guid, flags: 0 });
    }
    // The line carries the notify itself (`ChatMessage.channelNotice`), so the FrameXML seam can
    // raise the stock `CHAT_MSG_CHANNEL_NOTICE` family instead of a system line. It is written
    // while a left channel is still in the map — the stock notice needs the channel's number,
    // and stock ChatFrame drops the channel from its own list on exactly that notice.
    client.pushLocalMessage({
      type: CHAT_MSG_SYSTEM, language: 0, senderGuid: 0n, senderName: "", receiverGuid: 0n,
      receiverName: "", channel: "", text: channelNotifyText(notify), tag: 0, achievementId: 0,
      channelNotice: notify,
    });
    if (notify.code === CHAT_YOU_LEFT_NOTICE) client.channels.delete(notify.channel);
    client.events.emit("CHANNEL_CHANGED", { channel: notify.channel });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CHANNEL_LIST) {
    const list = parseChannelList(packet.payload);
    // A roster says nothing of the ChatChannels id; keep the one the join gave.
    const channelId = client.channels.get(list.channel)?.channelId;
    client.channels.set(list.channel, {
      flags: list.channelFlags, count: list.members.length, members: list.members,
      ...(channelId === undefined ? {} : { channelId }),
    });
    for (const member of list.members) client.requestName(member.guid);
    client.events.emit("CHANNEL_CHANGED", { channel: list.channel });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CHANNEL_MEMBER_COUNT) {
    const count = parseChannelMemberCount(packet.payload);
    const held = client.channels.get(count.channel);
    if (held) {
      held.flags = count.channelFlags;
      held.count = count.count;
    } else {
      client.channels.set(count.channel, { flags: count.channelFlags, count: count.count, members: [] });
    }
    client.events.emit("CHANNEL_CHANGED", { channel: count.channel });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_USERLIST_ADD || packet.opcode === OPCODES.SMSG_USERLIST_UPDATE
    || packet.opcode === OPCODES.SMSG_USERLIST_REMOVE) {
    // Add and update share one builder; remove is a byte shorter because it has no member flags.
    const removal = packet.opcode === OPCODES.SMSG_USERLIST_REMOVE;
    const change = parseUserlistChange(packet.payload, removal);
    const held = client.channels.get(change.channel)
      ?? { flags: change.channelFlags, count: change.count, members: [] };
    held.flags = change.channelFlags;
    held.count = change.count;
    held.members = held.members.filter((candidate) => candidate.guid !== change.guid);
    if (!removal) held.members.push({ guid: change.guid, flags: change.memberFlags });
    client.channels.set(change.channel, held);
    client.requestName(change.guid);
    client.events.emit("CHANNEL_CHANGED", { channel: change.channel });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CHAT_PLAYER_NOT_FOUND) {
    const notFound = parseChatPlayerName(packet.payload); // L5c 3.18
    client.recordSystemLine(`Игрок ${notFound} не найден`);
    client.events.emit("CHAT_PLAYER_NOT_FOUND", { name: notFound }); // L5c 3.18: the autocomplete list
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CHAT_PLAYER_AMBIGUOUS) {
    client.recordSystemLine(`Имя ${parseChatPlayerName(packet.payload)} неоднозначно`);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CHAT_RESTRICTED) {
    client.recordSystemLine(chatRestrictedText(parseChatRestricted(packet.payload)));
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CHAT_WRONG_FACTION) {
    // No body at all, unlike the restriction next to it.
    client.recordSystemLine("Этот игрок из другой фракции");
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_COMPLAIN_RESULT) {
    // 8.17: Wow.exe 0x6e2e90 (0x3c8) — result 1 turns the complaint system off; otherwise
    // COMPLAINT_ADDED as a system line (the core only ever writes a single 0, MiscHandler.cpp:1223).
    const result = parseComplainResult(packet.payload);
    if (result === 1 && client.featureStatus) client.featureStatus = { ...client.featureStatus, complaintStatus: 0 };
    client.recordSystemLine(formatGlobalStringByName("COMPLAINT_ADDED", [], "Жалоба зарегистрирована."));
    return true;
  }
  return false;
}

/**
 * Put the channel a "you joined" names into `channels`.
 *
 * A zone channel is replaced, not left. Crossing into another zone the core joins that zone's
 * General (LocalDefense, …) under the same ChatChannels id and sends no "you left" for the old
 * one: `Player::UpdateLocalChannels` sets `sendRemove = false`, «it already replaced at client»
 * (Player.cpp:5271-5276). So a join whose id is already held under another name takes that
 * channel's place — same slot, so the channel keeps its number and `/1` is still General — and
 * the notify names what it replaced (`ChannelNotify.replacedChannel`). Appending instead left
 * every zone crossed behind: measured, two crossings held four channels and `/1` went to the
 * first zone's General, which the server had already taken the player out of.
 */
function recordJoinedChannel(client: WorldClient, notify: ChannelNotify): void {
  const channelId = notify.channelId > 0 ? notify.channelId : undefined;
  const joined = {
    flags: notify.channelFlags, count: 0, members: [] as ChannelMember[],
    ...(channelId === undefined ? {} : { channelId }),
  };
  let replaced: string | undefined;
  if (channelId !== undefined) {
    for (const [name, held] of client.channels) {
      if (name !== notify.channel && held.channelId === channelId) {
        replaced = name;
        break;
      }
    }
  }
  if (replaced === undefined) {
    const held = client.channels.get(notify.channel);
    if (!held) client.channels.set(notify.channel, joined);
    else if (channelId !== undefined) held.channelId = channelId;
    return;
  }
  // Rebuild in order: a Map cannot rename a key where it stands.
  const entries = [...client.channels];
  client.channels.clear();
  for (const [name, held] of entries) {
    if (name === replaced) client.channels.set(notify.channel, joined);
    else if (name !== notify.channel) client.channels.set(name, held);
  }
  notify.replacedChannel = replaced;
}
