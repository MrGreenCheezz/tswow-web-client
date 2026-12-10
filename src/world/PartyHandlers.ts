/**
 * The party and the raid: each member's stats, the leader, ready checks, raid target icons, minimap pings and `/roll`.
 *
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. The state it fills and the commands that ask for these packets are in
 * `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  mergePartyMemberStats, parseGroupSetLeader, parseMinimapPing, parsePartyMemberStats, parseRaidTargetUpdate,
  parseRandomRoll, parseReadyCheckAnswer, parseReadyCheckStart, parseRealGroupUpdate, type RaidTargetUpdate,
} from "./PartyProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleParty(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_PARTY_MEMBER_STATS || packet.opcode === OPCODES.SMSG_PARTY_MEMBER_STATS_FULL) {
    const stats = parsePartyMemberStats(packet.payload, packet.opcode === OPCODES.SMSG_PARTY_MEMBER_STATS_FULL);
    client.partyStats.set(stats.guid, mergePartyMemberStats(client.partyStats.get(stats.guid), stats));
    client.events.emit("PARTY_MEMBER_STATS", { guid: stats.guid });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GROUP_SET_LEADER) {
    const name = parseGroupSetLeader(packet.payload);
    // The packet names the new leader and nothing else, so the group list is matched by name.
    const member = client.group?.members.find((candidate) => candidate.name === name);
    if (client.group && member) client.group.leaderGuid = member.guid;
    client.groupMessage = { text: `${name} теперь лидер группы`, error: false };
    client.onGroupChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_REAL_GROUP_UPDATE) {
    // How big the party is behind a battleground or dungeon-finder group. Held rather than shown.
    client.realGroup = parseRealGroupUpdate(packet.payload);
    return true;
  }
  if (packet.opcode === OPCODES.MSG_RAID_READY_CHECK) {
    const initiatorGuid = parseReadyCheckStart(packet.payload);
    client.readyCheck = { initiatorGuid, startedAt: performance.now(), answers: new Map() };
    client.requestName(initiatorGuid);
    client.events.emit("READY_CHECK", { initiatorGuid });
    return true;
  }
  if (packet.opcode === OPCODES.MSG_RAID_READY_CHECK_CONFIRM) {
    // The answers come back on their own opcode, and the server answers for everyone offline the
    // moment the check starts — so these usually arrive before any person has pressed anything.
    const answer = parseReadyCheckAnswer(packet.payload);
    client.readyCheck?.answers.set(answer.guid, answer.ready);
    client.events.emit("READY_CHECK", { initiatorGuid: client.readyCheck?.initiatorGuid, answeredGuid: answer.guid });
    return true;
  }
  if (packet.opcode === OPCODES.MSG_RAID_READY_CHECK_FINISHED) {
    client.readyCheck = undefined;
    client.events.emit("READY_CHECK", { initiatorGuid: undefined });
    return true;
  }
  if (packet.opcode === OPCODES.MSG_RAID_TARGET_UPDATE) {
    const update: RaidTargetUpdate = parseRaidTargetUpdate(packet.payload);
    if (update.whole) {
      client.raidTargets.clear();
      for (const entry of update.icons) client.raidTargets.set(entry.icon, entry.guid);
      client.events.emit("RAID_TARGET_UPDATE", { icon: undefined });
      return true;
    }
    const entry = update.icons[0]!;
    // A zero target is how the server clears a marker, including the clearing packet it sends
    // before moving one that was already in use.
    if (entry.guid === 0n) client.raidTargets.delete(entry.icon);
    else client.raidTargets.set(entry.icon, entry.guid);
    client.events.emit("RAID_TARGET_UPDATE", { icon: entry.icon });
    return true;
  }
  if (packet.opcode === OPCODES.MSG_MINIMAP_PING) {
    client.events.emit("MINIMAP_PING", parseMinimapPing(packet.payload));
    return true;
  }
  if (packet.opcode === OPCODES.MSG_RANDOM_ROLL) {
    const roll = parseRandomRoll(packet.payload);
    const name = client.names.get(roll.rollerGuid);
    if (!name) client.requestName(roll.rollerGuid);
    client.groupMessage = {
      text: `${name || "Игрок"} выбрасывает ${roll.result} (${roll.minimum}-${roll.maximum})`,
      error: false,
    };
    client.onGroupChanged?.();
    return true;
  }
  return false;
}
