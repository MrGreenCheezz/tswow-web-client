/**
 * Charters of a guild or an arena team: the charter, its signatures, and the results of signing and turning in.
 *
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. The state it fills and the commands that ask for these packets are in
 * `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  parsePetitionDecline, parsePetitionQueryResponse, parsePetitionRenamed, parsePetitionShowList,
  parsePetitionSignatures, parsePetitionSignResult, parseTurnInPetitionResult, petitionSignText, petitionTurnInText,
} from "./PetitionProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handlePetitions(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_PETITION_QUERY_RESPONSE) {
    client.petition = parsePetitionQueryResponse(packet.payload);
    client.requestName(client.petition.ownerGuid);
    client.events.emit("PETITION_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PETITION_SHOWLIST) {
    client.petitionVendor = parsePetitionShowList(packet.payload);
    client.events.emit("PETITION_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PETITION_SHOW_SIGNATURES) {
    client.petitionSignatures = parsePetitionSignatures(packet.payload);
    client.requestName(client.petitionSignatures.ownerGuid);
    for (const signer of client.petitionSignatures.signers) client.requestName(signer);
    client.events.emit("PETITION_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PETITION_SIGN_RESULTS) {
    const result = parsePetitionSignResult(packet.payload);
    // The charter's owner receives this too, and then the guid names somebody else.
    const mine = result.signerGuid === client.state.selfGuid;
    const name = client.names.get(result.signerGuid);
    if (!name) client.requestName(result.signerGuid);
    client.petitionMessage = {
      text: mine ? petitionSignText(result.result) : `${name || "Игрок"} подписал хартию`,
      error: mine && result.result !== 0,
    };
    client.events.emit("PETITION_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_TURN_IN_PETITION_RESULTS) {
    const result = parseTurnInPetitionResult(packet.payload);
    client.petitionMessage = { text: petitionTurnInText(result), error: result !== 0 };
    client.events.emit("PETITION_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.MSG_PETITION_DECLINE) {
    // The client asked about a charter; what comes back is the guid of whoever refused it.
    const guid = parsePetitionDecline(packet.payload);
    const name = client.names.get(guid);
    if (!name) client.requestName(guid);
    client.petitionMessage = { text: `${name || "Игрок"} отказался подписать хартию`, error: true };
    client.events.emit("PETITION_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.MSG_PETITION_RENAME) {
    const renamed = parsePetitionRenamed(packet.payload);
    if (client.petition) client.petition.name = renamed.name;
    client.petitionMessage = { text: `Хартия переименована: ${renamed.name}`, error: false };
    client.events.emit("PETITION_CHANGED", {});
    return true;
  }
  return false;
}
