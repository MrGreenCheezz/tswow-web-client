/**
 * The calendar: the snapshot, one event, invitations and their statuses, the alerts, raid lockouts.
 *
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. The state it fills and the commands that ask for these packets are in
 * `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  calendarErrorText, parseCalendarCommandResult, parseCalendarEvent, parseCalendarEventRemovedAlert,
  parseCalendarEventStatus, parseCalendarEventStatusAlert, parseCalendarEventUpdatedAlert,
  parseCalendarInitialInvites, parseCalendarInviteAdded, parseCalendarInviteAlert, parseCalendarInviteNotes,
  parseCalendarInviteNotesAlert, parseCalendarInviteRemoved, parseCalendarModeratorStatus,
  parseCalendarPendingCount, parseCalendarSnapshot, parseRaidLockoutAdded, parseRaidLockoutRemoved,
  parseRaidLockoutUpdated,
} from "./CalendarProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleCalendar(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_CALENDAR_SEND_CALENDAR) {
    client.calendar = parseCalendarSnapshot(packet.payload);
    for (const invite of client.calendar.invites) client.requestName(invite.inviterGuid);
    for (const event of client.calendar.events) client.requestName(event.ownerGuid);
    client.events.emit("CALENDAR_CHANGED", { eventId: undefined, reason: "snapshot" });
    client.events.emit("CALENDAR_PACKET", { kind: "snapshot", snapshot: client.calendar });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CALENDAR_SEND_EVENT) {
    client.calendarEvent = parseCalendarEvent(packet.payload);
    client.requestName(client.calendarEvent.ownerGuid);
    for (const invite of client.calendarEvent.invites) client.requestName(invite.guid);
    client.events.emit("CALENDAR_CHANGED", { eventId: client.calendarEvent.eventId, reason: "event" });
    client.events.emit("CALENDAR_PACKET", { kind: "event", detail: client.calendarEvent });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CALENDAR_SEND_NUM_PENDING) {
    client.calendarPending = parseCalendarPendingCount(packet.payload);
    client.events.emit("CALENDAR_CHANGED", { eventId: undefined, reason: "pending" });
    client.events.emit("CALENDAR_PACKET", { kind: "pending", count: client.calendarPending });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CALENDAR_COMMAND_RESULT) {
    const result = parseCalendarCommandResult(packet.payload);
    client.calendarMessage = result.result === 0
      ? undefined
      : { text: calendarErrorText(result.result) + (result.name ? `: ${result.name}` : ""), error: true };
    client.events.emit("CALENDAR_CHANGED", { eventId: undefined, reason: result.result === 0 ? "complete" : "error" });
    client.events.emit("CALENDAR_PACKET", { kind: "result", result });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CALENDAR_ARENA_TEAM || packet.opcode === OPCODES.SMSG_CALENDAR_FILTER_GUILD) {
    // The same class with the opcode chosen by a flag: who could be mass-invited to an event.
    const invites = parseCalendarInitialInvites(packet.payload);
    for (const invite of invites) client.requestName(invite.guid);
    client.calendarCandidates = {
      source: packet.opcode === OPCODES.SMSG_CALENDAR_ARENA_TEAM ? "arena" : "guild",
      eventId: client.pendingCandidatesEvent,
      invites,
    };
    client.pendingCandidatesEvent = undefined;
    client.events.emit("CALENDAR_CHANGED", { eventId: undefined, reason: "snapshot" });
    client.events.emit("CALENDAR_PACKET", { kind: "candidates", source: client.calendarCandidates.source, invites });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CALENDAR_EVENT_INVITE) {
    const invite = parseCalendarInviteAdded(packet.payload);
    client.requestName(invite.inviteeGuid);
    client.events.emit("CALENDAR_CHANGED", { eventId: invite.eventId, reason: "invite" });
    client.events.emit("CALENDAR_PACKET", { kind: "inviteAdded", invite });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CALENDAR_EVENT_INVITE_ALERT) {
    const alert = parseCalendarInviteAlert(packet.payload);
    client.requestName(alert.invitedByGuid);
    client.calendarPending += 1;
    client.events.emit("CALENDAR_CHANGED", { eventId: alert.eventId });
    client.events.emit("CALENDAR_PACKET", { kind: "inviteAlert", alert });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CALENDAR_EVENT_INVITE_REMOVED) {
    const removed = parseCalendarInviteRemoved(packet.payload);
    client.events.emit("CALENDAR_CHANGED", { eventId: removed.eventId });
    client.events.emit("CALENDAR_PACKET", { kind: "inviteRemoved", removed });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CALENDAR_EVENT_INVITE_REMOVED_ALERT) {
    const alert = parseCalendarEventStatusAlert(packet.payload);
    client.events.emit("CALENDAR_CHANGED", { eventId: alert.eventId });
    client.events.emit("CALENDAR_PACKET", { kind: "inviteRemovedAlert", alert });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CALENDAR_EVENT_STATUS) {
    const status = parseCalendarEventStatus(packet.payload);
    client.events.emit("CALENDAR_CHANGED", { eventId: status.eventId });
    client.events.emit("CALENDAR_PACKET", { kind: "status", status });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CALENDAR_EVENT_MODERATOR_STATUS_ALERT) {
    const status = parseCalendarModeratorStatus(packet.payload);
    client.events.emit("CALENDAR_CHANGED", { eventId: status.eventId });
    client.events.emit("CALENDAR_PACKET", { kind: "moderator", status });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CALENDAR_EVENT_UPDATED_ALERT) {
    const alert = parseCalendarEventUpdatedAlert(packet.payload);
    client.events.emit("CALENDAR_CHANGED", { eventId: alert.eventId });
    client.events.emit("CALENDAR_PACKET", { kind: "updatedAlert", alert });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CALENDAR_EVENT_REMOVED_ALERT) {
    const alert = parseCalendarEventRemovedAlert(packet.payload);
    if (client.calendarEvent?.eventId === alert.eventId) client.calendarEvent = undefined;
    client.events.emit("CALENDAR_CHANGED", { eventId: alert.eventId });
    client.events.emit("CALENDAR_PACKET", { kind: "removedAlert", alert });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CALENDAR_CLEAR_PENDING_ACTION) {
    // No body at all: drop whatever the calendar was waiting on.
    client.calendarPending = 0;
    client.events.emit("CALENDAR_CHANGED", { eventId: undefined, reason: "complete" });
    client.events.emit("CALENDAR_PACKET", { kind: "clearPending" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CALENDAR_RAID_LOCKOUT_ADDED
    || packet.opcode === OPCODES.SMSG_CALENDAR_RAID_LOCKOUT_REMOVED
    || packet.opcode === OPCODES.SMSG_CALENDAR_RAID_LOCKOUT_UPDATED) {
    // Three shapes for one idea, and the removed one drops the leading time so every field after
    // it sits four bytes earlier.
    const lockout = packet.opcode === OPCODES.SMSG_CALENDAR_RAID_LOCKOUT_ADDED
      ? parseRaidLockoutAdded(packet.payload)
      : packet.opcode === OPCODES.SMSG_CALENDAR_RAID_LOCKOUT_REMOVED
        ? parseRaidLockoutRemoved(packet.payload)
        : parseRaidLockoutUpdated(packet.payload);
    const key = `${lockout.mapId}:${lockout.difficulty}`;
    if (packet.opcode === OPCODES.SMSG_CALENDAR_RAID_LOCKOUT_REMOVED) client.calendarLockouts.delete(key);
    else client.calendarLockouts.set(key, lockout);
    client.events.emit("INSTANCE_CHANGED", { lockouts: client.calendarLockouts.size });
    client.events.emit("CALENDAR_PACKET", {
      kind: "lockout", change: lockout, removed: packet.opcode === OPCODES.SMSG_CALENDAR_RAID_LOCKOUT_REMOVED,
    });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CALENDAR_EVENT_INVITE_NOTES) {
    // Compiled by the core and never constructed, so this never arrives from this build. The
    // layout is read off the real writer rather than guessed from a sibling.
    parseCalendarInviteNotes(packet.payload);
    return client.ignorePacket(packet);
  }
  if (packet.opcode === OPCODES.SMSG_CALENDAR_EVENT_INVITE_NOTES_ALERT) {
    parseCalendarInviteNotesAlert(packet.payload);
    return client.ignorePacket(packet);
  }
  if (packet.opcode === OPCODES.SMSG_CALENDAR_EVENT_INVITE_STATUS_ALERT) {
    // Also never constructed, and byte for byte the removed-invite alert above.
    parseCalendarEventStatusAlert(packet.payload);
    return client.ignorePacket(packet);
  }
  return false;
}
