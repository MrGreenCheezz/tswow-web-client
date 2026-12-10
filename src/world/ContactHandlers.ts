/**
 * Friends and the ignore list, `/who`, `/whois`, and the time of the next mail.
 *
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. The state it fills and the commands that ask for these packets are in
 * `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  type Contact, FRIEND_ADDED_OFFLINE, FRIEND_ADDED_ONLINE, FRIEND_IGNORE_ADDED, FRIEND_IGNORE_REMOVED,
  FRIEND_OFFLINE, FRIEND_ONLINE, FRIEND_REMOVED, friendResultText, parseContactList, parseFriendStatus,
  parseNextMailTime, parseWho, parseWhois, SOCIAL_FLAG_FRIEND, SOCIAL_FLAG_IGNORED,
} from "./ContactProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleContacts(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_CONTACT_LIST) {
    client.contacts = parseContactList(packet.payload);
    for (const contact of client.contacts.contacts) client.requestName(contact.guid);
    client.events.emit("CONTACTS_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_FRIEND_STATUS) {
    const status = parseFriendStatus(packet.payload);
    applyFriendStatus(client, status);
    const name = client.names.get(status.guid);
    if (!name && status.guid !== 0n) client.requestName(status.guid);
    client.recordSystemLine(friendResultText(status.result, name ?? ""));
    client.events.emit("CONTACTS_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_WHO) {
    client.whoResult = parseWho(packet.payload);
    client.events.emit("WHO_RESULTS", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_WHOIS) {
    client.whois = parseWhois(packet.payload);
    client.recordSystemLine(client.whois);
    client.events.emit("WHO_RESULTS", {});
    return true;
  }
  if (packet.opcode === OPCODES.MSG_QUERY_NEXT_MAIL_TIME) {
    client.nextMailTime = parseNextMailTime(packet.payload);
    for (const sender of client.nextMailTime.senders) {
      if (sender.senderGuid !== 0n) client.requestName(sender.senderGuid);
    }
    client.events.emit("MAIL_TIME_CHANGED", {});
    return true;
  }
  return false;
}

/** Folds one friend-status packet into the held contact list rather than asking for it again. */
function applyFriendStatus(client: WorldClient, status: { result: number; guid: bigint; note: string; status: number; areaId: number; level: number; classId: number }): void {
  if (!client.contacts || status.guid === 0n) return;
  const held = client.contacts.contacts.find((candidate) => candidate.guid === status.guid);
  if (status.result === FRIEND_REMOVED || status.result === FRIEND_IGNORE_REMOVED) {
    if (!held) return;
    held.flags &= status.result === FRIEND_REMOVED ? ~SOCIAL_FLAG_FRIEND : ~SOCIAL_FLAG_IGNORED;
    if (status.result === FRIEND_REMOVED) {
      held.status = 0;
      held.areaId = 0;
      held.level = 0;
      held.classId = 0;
    }
    if (held.flags === 0) client.contacts.contacts = client.contacts.contacts.filter((candidate) => candidate !== held);
    return;
  }
  if (status.result === FRIEND_IGNORE_ADDED) {
    if (held) held.flags |= SOCIAL_FLAG_IGNORED;
    else client.contacts.contacts.push({
      guid: status.guid, flags: SOCIAL_FLAG_IGNORED, note: "", status: 0,
      areaId: 0, level: 0, classId: 0,
    });
    return;
  }
  const friendAdded = status.result === FRIEND_ADDED_ONLINE || status.result === FRIEND_ADDED_OFFLINE;
  if (!friendAdded && status.result !== FRIEND_ONLINE && status.result !== FRIEND_OFFLINE) return;
  if (held) {
    held.flags |= SOCIAL_FLAG_FRIEND;
    held.status = status.status;
    held.areaId = status.areaId;
    held.level = status.level;
    held.classId = status.classId;
    if (friendAdded) held.note = status.note;
    return;
  }
  const contact: Contact = {
    guid: status.guid,
    flags: SOCIAL_FLAG_FRIEND,
    note: status.note,
    status: status.status,
    areaId: status.areaId,
    level: status.level,
    classId: status.classId,
  };
  client.contacts.contacts.push(contact);
}
