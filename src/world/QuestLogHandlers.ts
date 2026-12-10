/**
 * The quest log: quest templates, the marks over quest givers, progress of objectives, completion and failure,
 * shared quests, and points of interest.
 *
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. The state it fills and the commands that ask for these packets are in
 * `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  parseCompletedQuests, parseGossipPoi, parseQuestConfirmAccept, parseQuestGiverStatus,
  parseQuestGiverStatusMultiple, parseQuestIdUpdate, parseQuestKillUpdate, parseQuestPoi, parseQuestPushResult,
  parseQuestQueryResponse,
} from "./QuestProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleQuestLog(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_QUEST_QUERY_RESPONSE) {
    const template = parseQuestQueryResponse(packet.payload);
    client.questTemplates.set(template.questId, template);
    client.events.emit("QUEST_LOG_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_QUESTGIVER_STATUS) {
    const status = parseQuestGiverStatus(packet.payload);
    client.questGiverStatus.set(status.guid, status.status);
    client.events.emit("QUEST_GIVER_STATUS", { guid: status.guid });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_QUESTGIVER_STATUS_MULTIPLE) {
    for (const status of parseQuestGiverStatusMultiple(packet.payload)) {
      client.questGiverStatus.set(status.guid, status.status);
    }
    client.events.emit("QUEST_GIVER_STATUS", { guid: undefined });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_QUESTUPDATE_ADD_KILL) {
    const update = parseQuestKillUpdate(packet.payload);
    client.events.emit("QUEST_PROGRESS", {
      questId: update.questId, entry: update.entry, count: update.count, required: update.required,
    });
    client.events.emit("QUEST_LOG_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_QUESTUPDATE_ADD_ITEM) {
    // The core builds this one empty: the body is commented out in Player::SendQuestUpdateAddItem
    // and the counter arrives through the update fields instead.
    client.events.emit("QUEST_LOG_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_QUESTUPDATE_ADD_PVP_KILL) {
    client.events.emit("QUEST_LOG_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_QUESTUPDATE_COMPLETE || packet.opcode === OPCODES.SMSG_QUESTUPDATE_FAILEDTIMER) {
    const questId = parseQuestIdUpdate(packet.payload);
    const failed = packet.opcode === OPCODES.SMSG_QUESTUPDATE_FAILEDTIMER;
    client.events.emit("QUEST_FINISHED", { questId, failed });
    client.events.emit("QUEST_LOG_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_QUEST_CONFIRM_ACCEPT) {
    client.sharedQuest = parseQuestConfirmAccept(packet.payload);
    client.requestName(client.sharedQuest.initiatorGuid);
    client.events.emit("QUEST_SHARED", { quest: client.sharedQuest });
    return true;
  }
  if (packet.opcode === OPCODES.MSG_QUEST_PUSH_RESULT) {
    client.events.emit("QUEST_PUSH_RESULT", parseQuestPushResult(packet.payload));
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_QUERY_QUESTS_COMPLETED_RESPONSE) {
    client.completedQuests.clear();
    for (const questId of parseCompletedQuests(packet.payload)) client.completedQuests.add(questId);
    client.events.emit("QUESTS_COMPLETED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_QUEST_POI_QUERY_RESPONSE) {
    // The answer only ever covers quests that are in the log right now, and a quest with no
    // points comes back with an empty list — which is a real answer and is kept as one, or the
    // map asks for it again on every log change forever.
    for (const [questId, blobs] of parseQuestPoi(packet.payload)) client.questPoi.set(questId, blobs);
    client.events.emit("QUEST_POI", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GOSSIP_POI) {
    // The packet says nothing about which map it belongs to, so the map is stamped on here and
    // the marker is dropped when the character changes continent.
    client.gossipPoi = { ...parseGossipPoi(packet.payload), mapId: client.mapId };
    client.events.emit("QUEST_POI", {});
    return true;
  }
  return false;
}
