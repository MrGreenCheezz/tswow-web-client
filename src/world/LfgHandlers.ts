/**
 * The dungeon finder, the part that is not the queue itself: what the player and the party may queue for, the role
 * check, the vote to kick, the reward, and the smaller notices. The queue, the proposal and the join result are
 * still in `WorldClient.ts` (`#handleUtilityPacket`).
 *
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. The state it fills and the commands that ask for these packets are in
 * `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  LFG_ROLECHECK_INITIALITING, lfgTeleportDeniedText, parseLfgBootProposal, parseLfgOfferContinue, parseLfgPartyInfo,
  parseLfgPlayerInfo, parseLfgPlayerReward, parseLfgRoleCheckUpdate, parseLfgTeleportDenied, parseLfgUpdateSearch,
  roleCheckStateText,
} from "./LfgProtocol.js";
import { lfgRewardSystemLines } from "./LfgRewardMessages.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleDungeonFinder(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_LFG_PLAYER_INFO) {
    client.lfgPlayerInfo = parseLfgPlayerInfo(packet.payload);
    client.events.emit("LFG_INFO_CHANGED", {});
    client.events.emit("LFG_STATE_CHANGED", { kind: "playerInfo" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LFG_PARTY_INFO) {
    client.lfgPartyInfo = parseLfgPartyInfo(packet.payload);
    for (const member of client.lfgPartyInfo) client.requestName(member.guid);
    client.events.emit("LFG_INFO_CHANGED", {});
    client.events.emit("LFG_STATE_CHANGED", { kind: "partyInfo" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LFG_ROLE_CHECK_UPDATE) {
    client.lfgRoleCheck = parseLfgRoleCheckUpdate(packet.payload);
    for (const member of client.lfgRoleCheck.members) client.requestName(member.guid);
    // Terminal states drop the per-member progress with the check itself; a re-issued
    // initializing update keeps it, because chosen answers arrive between those updates.
    if (client.lfgRoleCheck.state !== LFG_ROLECHECK_INITIALITING) client.lfgRolesChosen.clear();
    client.lfgMessage = roleCheckStateText(client.lfgRoleCheck.state);
    client.onLfgChanged?.();
    client.events.emit("LFG_INFO_CHANGED", {});
    client.events.emit("LFG_STATE_CHANGED", { kind: "roleCheck" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LFG_BOOT_PROPOSAL_UPDATE) {
    client.expireInteractionRequests();
    const boot = parseLfgBootProposal(packet.payload);
    if (boot.inProgress && (!client.lfgBoot || client.lfgBoot.victimGuid !== boot.victimGuid)) {
      client.lfgBootExpiresAt = performance.now() + (boot.secondsLeft > 0 ? boot.secondsLeft * 1000 : 120_000);
    }
    client.lfgBoot = boot.inProgress ? boot : undefined;
    // Every update carries the receiver's own vote: it is what answers CMSG_LFG_SET_BOOT_VOTE.
    client.pendingRequests.confirm("boot-vote");
    client.requestName(boot.victimGuid);
    client.events.emit("LFG_INFO_CHANGED", {});
    client.events.emit("LFG_STATE_CHANGED", { kind: "boot" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LFG_PLAYER_REWARD) {
    client.lfgReward = parseLfgPlayerReward(packet.payload);
    // 3.25 (11.11): the experience and money lines Wow.exe 0x0055bdc0 prints before the event.
    for (const line of lfgRewardSystemLines(client.lfgReward)) client.systemChat(line);
    client.events.emit("LFG_INFO_CHANGED", {});
    client.events.emit("LFG_STATE_CHANGED", { kind: "reward" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LFG_OFFER_CONTINUE) {
    const entry = parseLfgOfferContinue(packet.payload);
    client.lfgOfferContinue = entry & 0x00ffffff;
    client.lfgMessage = `Можно вернуться в подземелье ${client.lfgOfferContinue}`;
    client.onLfgChanged?.();
    // The entry keeps its queue type in the top byte; the stored field keeps only the id.
    client.events.emit("LFG_STATE_CHANGED", { kind: "offerContinue", entry });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LFG_TELEPORT_DENIED) {
    client.lfgMessage = lfgTeleportDeniedText(parseLfgTeleportDenied(packet.payload));
    client.onLfgChanged?.();
    client.events.emit("LFG_STATE_CHANGED", { kind: "teleportDenied", message: client.lfgMessage });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LFG_UPDATE_SEARCH) {
    client.lfgSearching = parseLfgUpdateSearch(packet.payload);
    client.events.emit("LFG_INFO_CHANGED", {});
    client.onLfgChanged?.();
    client.events.emit("LFG_STATE_CHANGED", { kind: "search" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LFG_DISABLED) {
    // No body. The builder exists and nothing in this build calls it, so it is answered for
    // rather than dropped.
    client.lfgDisabled = true;
    client.lfgMessage = "Поиск подземелий отключён";
    client.onLfgChanged?.();
    client.events.emit("LFG_STATE_CHANGED", { kind: "disabled" });
    return true;
  }
  return false;
}
