/**
 * The trainer's window: the list of what is taught, and how buying from it ended.
 *
 * One of `WorldClient`'s packet handlers, of those asked first (`#handleUtilityPacket` there): a handler answers
 * `true` when the packet is its own, and a packet taken here skips the end of `#dispatch`. The state it fills and the
 * commands that ask for these packets are in `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  parseTrainerBuyFailed, parseTrainerBuySucceeded, parseTrainerList, trainerBuyFailureText,
} from "./TrainerProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import { learnedSpellText } from "./WorldMessageTexts.js";
import type { WorldClient } from "./WorldClient.js";

export function handleTrainer(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_TRAINER_LIST) {
    const trainer = parseTrainerList(packet.payload);
    if (client.closed || (client.pendingTrainerGuid !== trainer.guid
      && client.pendingGossipServiceGuid !== trainer.guid)) return true;
    client.pendingTrainerGuid = undefined;
    client.consumeGossipService(trainer.guid);
    client.trainer = trainer;
    client.merchantMessage = undefined;
    client.onTrainerChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_TRAINER_BUY_SUCCEEDED) {
    const result = parseTrainerBuySucceeded(packet.payload);
    if (client.closed || !client.trainer || result.guid !== client.trainer.guid) return true;
    // Refresh the list so the spell flips to "known" and any follow-up rank appears.
    if (client.trainer) client.openTrainer(client.trainer.guid);
    // openTrainer intentionally clears an old interaction message. Publish this result after
    // the refresh request so it remains visible until the replacement list arrives.
    client.merchantMessage = { text: learnedSpellText(client.knownName("spell", result.spellId)), error: false };
    client.onTrainerChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_TRAINER_BUY_FAILED) {
    const result = parseTrainerBuyFailed(packet.payload);
    if (client.closed || !client.trainer || result.guid !== client.trainer.guid) return true;
    client.merchantMessage = { text: trainerBuyFailureText(result.reason), error: true };
    client.onTrainerChanged?.();
    return true;
  }
  return false;
}
