/**
 * The dungeon finder's queue: the answer to joining, the wait, the queue's state for the player and for the party,
 * the proposed group, and a member's chosen roles. The rest of the dungeon finder is in `LfgHandlers.ts`.
 *
 * One of `WorldClient`'s packet handlers, of those asked first (`#handleUtilityPacket` there): a handler answers
 * `true` when the packet is its own, and a packet taken here skips the end of `#dispatch`. The state it fills and the
 * commands that ask for these packets are in `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  lfgJoinResultText, parseLfgJoinResult, parseLfgProposalUpdate, parseLfgQueueStatus, parseLfgRoleChosen,
  parseLfgUpdate,
} from "./LfgProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleLfgQueue(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_LFG_JOIN_RESULT) {
    const result = parseLfgJoinResult(packet.payload);
    client.lfgMessage = lfgJoinResultText(result.result);
    client.onLfgChanged?.();
    client.events.emit("LFG_STATE_CHANGED", { kind: "joinResult", result: result.result, message: client.lfgMessage });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LFG_QUEUE_STATUS) {
    client.lfgQueue = parseLfgQueueStatus(packet.payload);
    client.onLfgChanged?.();
    client.events.emit("LFG_STATE_CHANGED", { kind: "queue" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LFG_UPDATE_PLAYER || packet.opcode === OPCODES.SMSG_LFG_UPDATE_PARTY) {
    client.lfgStatus = parseLfgUpdate(packet.payload, packet.opcode === OPCODES.SMSG_LFG_UPDATE_PARTY);
    if (!client.lfgStatus.joined) client.lfgQueue = undefined;
    client.onLfgChanged?.();
    client.events.emit("LFG_STATE_CHANGED", { kind: "update" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LFG_PROPOSAL_UPDATE) {
    client.lfgProposal = parseLfgProposalUpdate(packet.payload);
    client.lfgRolesChosen.clear();
    client.onLfgChanged?.();
    client.events.emit("LFG_STATE_CHANGED", { kind: "proposal" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LFG_ROLE_CHOSEN) {
    const chosen = parseLfgRoleChosen(packet.payload);
    client.lfgRolesChosen.set(chosen.guid, chosen);
    client.requestName(chosen.guid);
    client.events.emit("LFG_INFO_CHANGED", {});
    client.onLfgChanged?.();
    client.events.emit("LFG_STATE_CHANGED", { kind: "roleChosen", guid: chosen.guid, roles: chosen.roles });
    return true;
  }
  return false;
}
