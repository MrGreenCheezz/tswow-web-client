/**
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. The state it fills and the commands that ask for these packets are in
 * `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  ARENA_TEAM_EVENT_DISBANDED, arenaErrorText, arenaTeamCommandResultText, arenaTeamEventText, parseArenaError,
  parseArenaTeamCommandResult, parseArenaTeamEvent, parseArenaTeamInvite, parseArenaTeamQueryResponse,
  parseArenaTeamRoster, parseArenaTeamStats, parseInspectArenaTeams, parseInspectHonorStats,
} from "./ArenaProtocol.js";
import {
  battlefieldLeaveReasonText, parseBattlefieldEjected, parseBattlefieldEntered, parseBattlefieldEntryInvite,
  parseBattlefieldQueueInvite, parseBattlefieldQueueResponse,
} from "./BattlefieldProtocol.js";
import {
  battlegroundJoinResultText, isBattlegroundJoinFailure, parseArenaUnitDestroyed, parseBattlefieldList,
  parseBattlefieldStatus, parseBattlegroundPlayer, parseBattlegroundPlayerPositions, parseGroupJoinedBattleground,
  parsePvpCredit, parsePvpLogData, STATUS_IN_PROGRESS, STATUS_WAIT_JOIN,
} from "./PvpProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import { parseInitWorldStates, parseUpdateWorldState, parseWorldStateUiTimer } from "./WorldStateProtocol.js";
import type { WorldClient } from "./WorldClient.js";

/**
 * Battlegrounds, arenas, the outdoor battlefield and the numbered variables all four of them
 * publish.
 *
 * Slice P7. Three of these packets are told apart by their length rather than by anything in
 * them: a queue slot going free, an arena team event that names somebody, and a group's failure
 * to queue. The core writes the optional tail only when it is non-zero and puts no marker on the
 * wire saying it did, so each of those parsers reads what is left rather than a flag.
 *
 * World states live here because that is where the plan put them, but they are not PvP: every
 * zone publishes them, and a boss's remaining pylons arrives on the same two opcodes as a
 * battleground's flag count. The context is kept beside them for exactly that reason.
 */
export function handlePvp(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_BATTLEFIELD_STATUS) {
    const status = parseBattlefieldStatus(packet.payload);
    const previous = client.battlefieldQueues.get(status.queueSlot);
    const enteredMatch = !status.cleared && status.status === STATUS_IN_PROGRESS
      && (previous?.status !== STATUS_IN_PROGRESS || previous.bgTypeId !== status.bgTypeId
        || previous.arenaType !== status.arenaType || previous.clientInstanceId !== status.clientInstanceId
        || previous.mapId !== status.mapId);
    if (!status.cleared && status.status === STATUS_WAIT_JOIN) {
      client.battlefieldInviteDeadlines.set(status.queueSlot, performance.now() + status.removeTime);
    } else client.battlefieldInviteDeadlines.delete(status.queueSlot);
    if (status.cleared) client.battlefieldQueues.delete(status.queueSlot);
    else client.battlefieldQueues.set(status.queueSlot, status);
    const leftMatch = previous?.status === STATUS_IN_PROGRESS
      && (status.cleared || status.status !== STATUS_IN_PROGRESS)
      && ![...client.battlefieldQueues.values()].some((queued) => queued.status === STATUS_IN_PROGRESS);
    if (enteredMatch || leftMatch) {
      // The score and carrier packets name no match. Once the authoritative status moves to a
      // different match or clears the last active slot, showing either old snapshot is wrong;
      // arena score queries are refused until the match ends, so a refresh cannot repair it.
      const hadScores = client.pvpScores !== undefined;
      const hadCarriers = client.flagCarriers.length > 0;
      client.pvpScores = undefined;
      client.flagCarriers = [];
      // A new match asks for its carriers on the next poll rather than up to a second later.
      client.flagCarriersRequestedAt = Number.NEGATIVE_INFINITY;
      client.battlegroundPlayers.clear();
      if (hadScores) client.events.emit("PVP_SCOREBOARD_CHANGED", { ended: false });
      if (hadCarriers) client.events.emit("FLAG_CARRIERS_CHANGED", {});
    }
    client.events.emit("BATTLEFIELD_QUEUE_CHANGED", {
      queueSlot: status.queueSlot, status: status.status, cleared: status.cleared,
    });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_BATTLEFIELD_LIST) {
    const list = parseBattlefieldList(packet.payload);
    if (list.fromWhere === 0) {
      if (list.battlemasterGuid !== client.pendingBattlemasterGuid
        && list.battlemasterGuid !== client.pendingGossipServiceGuid) return true;
      client.pendingBattlemasterGuid = 0n;
      client.consumeGossipService(list.battlemasterGuid);
    }
    client.battlefieldList = list;
    client.events.emit("BATTLEFIELD_LIST_CHANGED", { bgTypeId: client.battlefieldList.bgTypeId });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GROUP_JOINED_BATTLEGROUND) {
    const joined = parseGroupJoinedBattleground(packet.payload);
    recordPvpMessage(client, battlegroundJoinResultText(joined.result), isBattlegroundJoinFailure(joined.result));
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_BATTLEGROUND_PLAYER_JOINED || packet.opcode === OPCODES.SMSG_BATTLEGROUND_PLAYER_LEFT) {
    const guid = parseBattlegroundPlayer(packet.payload);
    const joined = packet.opcode === OPCODES.SMSG_BATTLEGROUND_PLAYER_JOINED;
    if (joined) client.battlegroundPlayers.add(guid);
    else client.battlegroundPlayers.delete(guid);
    // The packet carries a guid and nothing else, so the name has to be asked for separately.
    client.requestName(guid);
    // `SendPacketToTeam(team, &data, player, false)`: the player's own side, and not the player
    // who moved. So this set is arrivals and departures on one team since this client joined —
    // never a roster. The roster is the scoreboard, which arrives on entry and at the end.
    client.events.emit("BATTLEGROUND_PLAYER_CHANGED", { guid, joined });
    return true;
  }
  if (packet.opcode === OPCODES.MSG_BATTLEGROUND_PLAYER_POSITIONS) {
    const positions = parseBattlegroundPlayerPositions(packet.payload);
    client.flagCarriers = [...positions.players, ...positions.carriers];
    client.events.emit("FLAG_CARRIERS_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.MSG_PVP_LOG_DATA) {
    client.pvpScores = parsePvpLogData(packet.payload);
    client.events.emit("PVP_SCOREBOARD_CHANGED", { ended: client.pvpScores.ended });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PVP_CREDIT) {
    const credit = parsePvpCredit(packet.payload);
    client.lastHonorKill = credit;
    client.honorThisSession += credit.honor;
    client.events.emit("HONOR_AWARDED", credit);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ARENA_UNIT_DESTROYED) {
    // An arena-only hint that arrives just before SMSG_DESTROY_OBJECT for the same guid. Acting
    // on it would take the unit down a frame early and leave the real destroy nothing to remove.
    parseArenaUnitDestroyed(packet.payload);
    return client.ignorePacket(packet);
  }

  if (packet.opcode === OPCODES.SMSG_INIT_WORLD_STATES) {
    const init = parseInitWorldStates(packet.payload);
    client.worldStateContext = { mapId: init.mapId, zoneId: init.zoneId, areaId: init.areaId };
    client.worldStates.clear();
    for (const state of init.states) client.worldStates.set(state.variableId, state.value);
    client.events.emit("WORLD_STATE_CHANGED", { variableId: undefined });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_UPDATE_WORLD_STATE) {
    const state = parseUpdateWorldState(packet.payload);
    client.worldStates.set(state.variableId, state.value);
    client.events.emit("WORLD_STATE_CHANGED", { variableId: state.variableId });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_WORLD_STATE_UI_TIMER_UPDATE) {
    client.worldStateTime = parseWorldStateUiTimer(packet.payload);
    client.worldStateTimeReceived = performance.now();
    client.events.emit("WORLD_STATE_CHANGED", { variableId: undefined });
    if (client.battlefieldWarInvite) client.events.emit("BATTLEFIELD_CHANGED", { battleId: client.battlefieldWarInvite.battleId });
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_ARENA_TEAM_QUERY_RESPONSE) {
    const info = parseArenaTeamQueryResponse(packet.payload);
    client.arenaTeams.set(info.teamId, info);
    client.events.emit("ARENA_TEAM_CHANGED", { teamId: info.teamId });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ARENA_TEAM_STATS) {
    const stats = parseArenaTeamStats(packet.payload);
    client.arenaTeamStats.set(stats.teamId, stats);
    client.events.emit("ARENA_TEAM_CHANGED", { teamId: stats.teamId });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ARENA_TEAM_ROSTER) {
    const roster = parseArenaTeamRoster(packet.payload);
    client.arenaTeamRosters.set(roster.teamId, roster);
    client.events.emit("ARENA_TEAM_CHANGED", { teamId: roster.teamId });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ARENA_TEAM_INVITE) {
    client.arenaTeamInvite = parseArenaTeamInvite(packet.payload);
    client.events.emit("ARENA_TEAM_CHANGED", { teamId: undefined });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ARENA_TEAM_EVENT) {
    const event = parseArenaTeamEvent(packet.payload);
    recordPvpMessage(client, arenaTeamEventText(event), false);
    // A disband names the team by name and never by id — no arena packet but the three queries
    // carries an id at all — so the held team is found by the name in the event and dropped.
    // Nothing replaces it: a team that stopped existing must not go on being shown.
    if (event.event === ARENA_TEAM_EVENT_DISBANDED) forgetArenaTeam(client, event.strings[1] ?? "");
    client.events.emit("ARENA_TEAM_CHANGED", { teamId: undefined });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ARENA_TEAM_COMMAND_RESULT) {
    recordPvpMessage(client, arenaTeamCommandResultText(parseArenaTeamCommandResult(packet.payload)), true);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ARENA_ERROR) {
    recordPvpMessage(client, arenaErrorText(parseArenaError(packet.payload)), true);
    return true;
  }
  if (packet.opcode === OPCODES.MSG_INSPECT_ARENA_TEAMS) {
    const team = parseInspectArenaTeams(packet.payload);
    // One packet per team the inspected player is on, so up to three arrive for one request and
    // only the slot inside tells them apart. The slot is replaced rather than appended, or a
    // second inspection would double the list.
    const teams = (client.inspectedArenaTeams.get(team.guid) ?? []).filter((held) => held.slot !== team.slot);
    teams.push(team);
    teams.sort((left, right) => left.slot - right.slot);
    client.inspectedArenaTeams.set(team.guid, teams);
    client.events.emit("PVP_INSPECTION", { guid: team.guid });
    return true;
  }
  if (packet.opcode === OPCODES.MSG_INSPECT_HONOR_STATS) {
    const stats = parseInspectHonorStats(packet.payload);
    client.inspectedHonor.set(stats.guid, stats);
    client.events.emit("PVP_INSPECTION", { guid: stats.guid });
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_BATTLEFIELD_MGR_QUEUE_INVITE) {
    client.battlefieldQueueInvite = parseBattlefieldQueueInvite(packet.payload);
    client.events.emit("BATTLEFIELD_CHANGED", { battleId: client.battlefieldQueueInvite.battleId,
      edge: { kind: "queueInvite", warmup: client.battlefieldQueueInvite.warmup } }); // 3.24
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_BATTLEFIELD_MGR_QUEUE_REQUEST_RESPONSE) {
    const response = parseBattlefieldQueueResponse(packet.payload);
    client.battlefieldQueuedId = response.queued ? response.battleId : 0;
    client.battlefieldQueuedZoneId = response.queued ? response.zoneId : 0; // 3.24
    if (response.queued) client.battlefieldQueueInvite = undefined;
    recordPvpMessage(client, 
      response.queued ? "Вы в очереди на битву" : response.hasRoom ? "В очередь встать не удалось" : "Битва заполнена",
      !response.queued,
    );
    client.events.emit("BATTLEFIELD_CHANGED", { battleId: response.battleId, edge: { kind: "queueResponse", // 3.24
      queued: response.queued, loggingIn: response.hasRoom, warmup: response.warmup, zoneId: response.zoneId } });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_BATTLEFIELD_MGR_ENTRY_INVITE) {
    client.battlefieldWarInvite = parseBattlefieldEntryInvite(packet.payload);
    client.requestWorldStateTime();
    client.events.emit("BATTLEFIELD_CHANGED", { battleId: client.battlefieldWarInvite.battleId,
      edge: { kind: "entryInvite", zoneId: client.battlefieldWarInvite.zoneId } }); // 3.24
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_BATTLEFIELD_MGR_ENTERED) {
    const entered = parseBattlefieldEntered(packet.payload);
    client.battlefieldBattleId = entered.battleId;
    client.battlefieldQueuedId = 0;
    client.battlefieldWarInvite = undefined;
    client.battlefieldQueueInvite = undefined;
    client.events.emit("BATTLEFIELD_CHANGED", { battleId: entered.battleId,
      edge: { kind: "entered", flag1: entered.flag1 === true, flag2: entered.flag2 === true } }); // 3.24
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_BATTLEFIELD_MGR_EJECTED) {
    const ejected = parseBattlefieldEjected(packet.payload);
    client.battlefieldBattleId = 0;
    client.battlefieldQueuedId = 0;
    client.battlefieldWarInvite = undefined;
    client.battlefieldQueueInvite = undefined;
    recordPvpMessage(client, battlefieldLeaveReasonText(ejected.reason), true);
    client.events.emit("BATTLEFIELD_CHANGED", { battleId: ejected.battleId, edge: { kind: "ejected", // 3.24
      reason: ejected.reason, battleStatus: ejected.battleStatus, relocated: ejected.relocated } });
    return true;
  }
  return false;
}

/** Drops a team by name, which is all a disband event gives to identify it by. */
function forgetArenaTeam(client: WorldClient, name: string): void {
  if (!name) return;
  for (const [teamId, info] of client.arenaTeams) {
    if (info.name !== name) continue;
    client.arenaTeams.delete(teamId);
    client.arenaTeamStats.delete(teamId);
    client.arenaTeamRosters.delete(teamId);
  }
}

function recordPvpMessage(client: WorldClient, text: string, error: boolean): void {
  client.pvpMessage = { text, error };
  client.events.emit("PVP_MESSAGE", { text, error });
}
