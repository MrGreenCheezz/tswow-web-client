/**
 * Who is in the group: the list of members, an invitation and its refusal, the group ending, and the results of
 * party commands. What the members are doing is in `PartyHandlers.ts`.
 *
 * One of `WorldClient`'s packet handlers, of those asked first (`#handleUtilityPacket` there): a handler answers
 * `true` when the packet is its own, and a packet taken here skips the end of `#dispatch`. The state it fills and the
 * commands that ask for these packets are in `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  ERR_VOTE_KICK_REASON_NEEDED, parseGroupDecline, parseGroupInvite, parseGroupList, parsePartyCommandResult,
  partyResultText,
} from "./GroupProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleGroup(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_GROUP_LIST) {
    const list = parseGroupList(packet.payload);
    // This is also how the core tells a player they are out: `Group::RemoveMember` and
    // `Group::Disband` send the leaver a list with no members and a zero leader (Group.cpp:821-824,
    // :1101-1104), and a plain leave sends no SMSG_GROUP_DESTROYED with it. Kept as a group, it
    // left `UnitInParty("player")` true and a later solo dungeon-finder queue «unempowered», its
    // «Leave queue» disabled. A group of one still names its leader, so it stays a group.
    if (list.members.length === 0 && list.leaderGuid === 0n) {
      client.group = undefined;
      client.onGroupChanged?.();
      return true;
    }
    client.group = list;
    // 5.28 (L6): a list with members carries the player difficulty too (Wow.exe 0x6d8fd0).
    if (list.members.length > 0 && list.raidHeroic !== undefined) client.instancePlayerDifficulty = list.raidHeroic;
    // 06.11 (9.05): the list names its members and nothing more. Out of sight, UnitRace, UnitClass and
    // GetRaidRosterInfo answer from the name cache (Wow.exe 0x60fd40/0x60fec0 → 0x67d770, 0x573690), so each
    // member is asked once; the zeros written here before read as «male, no class» for the whole group.
    for (const member of client.group.members) {
      client.names.seed(member.guid, member.name);
      if (member.guid !== client.state.selfGuid) client.requestName(member.guid);
    }
    client.onGroupChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GROUP_INVITE) {
    client.groupInvite = parseGroupInvite(packet.payload);
    client.onGroupChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GROUP_DECLINE) {
    client.groupMessage = { text: `${parseGroupDecline(packet.payload)} отклонил приглашение`, error: true };
    client.onGroupChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GROUP_DESTROYED || packet.opcode === OPCODES.SMSG_GROUP_UNINVITE) {
    client.group = undefined;
    client.groupMessage = { text: packet.opcode === OPCODES.SMSG_GROUP_UNINVITE ? "Вас исключили из группы" : "Группа распущена", error: false };
    client.onGroupChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PARTY_COMMAND_RESULT) {
    const result = parsePartyCommandResult(packet.payload);
    client.groupMessage = result.result === 0 ? undefined : { text: partyResultText(result.result, result.member), error: true };
    client.onGroupChanged?.();
    if (result.result === ERR_VOTE_KICK_REASON_NEEDED) {
      client.events.emit("LFG_STATE_CHANGED", { kind: "voteKickReasonNeeded", name: result.member });
    }
    return true;
  }
  return false;
}
