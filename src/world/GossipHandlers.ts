/**
 * Talking to an NPC: the gossip page and its text, and the quest giver's windows - the list of quests, a quest's
 * details, what it asks for, its reward, and how taking or handing in a quest ended.
 *
 * One of `WorldClient`'s packet handlers, of those asked first (`#handleUtilityPacket` there): a handler answers
 * `true` when the packet is its own, and a packet taken here skips the end of `#dispatch`. The state it fills and the
 * commands that ask for these packets are in `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import { PacketReader } from "../protocol/PacketReader.js";
import { equipErrorText } from "./ItemProtocol.js";
import {
  buildNpcTextQuery, parseGossipMessage, parseNpcText, parseQuestDetails, parseQuestList, parseQuestOfferReward,
  parseQuestRequestItems,
} from "./NpcProtocol.js";
import { parseQuestGiverFailed } from "./QuestProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import { questCompleteText, questFailedText, questInvalidText, questLogFullText } from "./WorldMessageTexts.js";
import type { WorldClient } from "./WorldClient.js";

export function handleGossip(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_GOSSIP_MESSAGE) {
    const gossip = parseGossipMessage(packet.payload);
    if (client.pendingGossipGuid === 0n || gossip.guid !== client.pendingGossipGuid) return true;
    client.pendingGossipGuid = 0n;
    client.pendingGossipServiceGuid = 0n;
    client.gossip = gossip;
    client.connection.send(OPCODES.CMSG_NPC_TEXT_QUERY, buildNpcTextQuery(client.gossip.textId, client.gossip.guid));
    client.onGossipChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_NPC_TEXT_UPDATE) {
    const text = parseNpcText(packet.payload);
    client.npcTexts.set(text.id, text);
    // The query may outlive the gossip page that asked for it. Repainting with no matching page
    // would hide a taxi, battleground or tabard dialog that has since replaced that page.
    if (client.gossip?.textId === text.id) client.onGossipChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_QUESTGIVER_QUEST_LIST) {
    const questList = parseQuestList(packet.payload);
    if (questList.guid !== client.pendingQuestGiverGuid
      && questList.guid !== client.pendingGossipServiceGuid) return true;
    client.pendingQuestGiverGuid = 0n;
    client.consumeGossipService(questList.guid);
    client.questList = questList;
    client.pendingGossipGuid = 0n;
    client.pendingGossipServiceGuid = 0n;
    client.questDialog = undefined;
    client.questMessage = undefined;
    client.gossip = undefined;
    client.onGossipChanged?.();
    client.onQuestChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_QUEST_GIVER_QUEST_DETAILS) {
    client.questDialog = parseQuestDetails(packet.payload);
    client.questList = undefined;
    client.questMessage = undefined;
    client.onQuestChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_QUESTGIVER_REQUEST_ITEMS) {
    client.questDialog = parseQuestRequestItems(packet.payload);
    client.questList = undefined;
    client.questMessage = undefined;
    client.onQuestChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_QUEST_GIVER_OFFER_REWARD_MESSAGE) {
    client.questDialog = parseQuestOfferReward(packet.payload);
    client.questList = undefined;
    client.questMessage = undefined;
    client.onQuestChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_QUESTGIVER_QUEST_FAILED) {
    const { questId, reason } = parseQuestGiverFailed(packet.payload);
    const detail = reason === 0 ? "Задание не выполнено" : equipErrorText({ result: reason });
    client.questMessage = { text: questFailedText(client.knownName("quest", questId), detail), error: true };
    client.onQuestChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_QUESTGIVER_QUEST_INVALID || packet.opcode === OPCODES.SMSG_QUESTLOG_FULL) {
    const reader = new PacketReader(packet.payload);
    const reason = reader.remaining >= 4 ? reader.u32() : 0;
    client.questMessage = { text: packet.opcode === OPCODES.SMSG_QUESTLOG_FULL ? questLogFullText() : questInvalidText(reason), error: true };
    client.onQuestChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_QUESTGIVER_QUEST_COMPLETE) {
    const reader = new PacketReader(packet.payload);
    const questId = reader.u32();
    const xp = reader.u32();
    // Player::SendQuestReward serializes signed RewOrReqMoney through a uint32 word.
    const money = reader.i32();
    // Player::SendQuestReward: ten times the honor, the bonus talents, the arena points.
    const honorWord = reader.u32();
    reader.u32();
    const arenaPoints = reader.u32();
    reader.assertFinished();
    client.events.emit("QUEST_REWARD_POINTS", { questId, honorWord, arenaPoints });
    client.questList = undefined;
    client.questDialog = undefined;
    client.gossip = undefined;
    const moneyText = money < 0 ? `списано ${-money} медных` : `деньги ${money}`;
    client.questMessage = { text: `${questCompleteText(client.knownName("quest", questId))} · опыт ${xp} · ${moneyText}`, error: false };
    client.onGossipChanged?.();
    client.onQuestChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GOSSIP_COMPLETE) {
    client.closeGossip();
    if (client.questDialog || client.questList) {
      client.questDialog = undefined;
      client.questList = undefined;
      client.onQuestChanged?.();
    }
    return true;
  }
  return false;
}
