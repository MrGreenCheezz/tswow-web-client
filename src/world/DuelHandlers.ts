/**
 * Duels: the challenge, the countdown, the end and its winner, and leaving the duel's bounds.
 *
 * One of `WorldClient`'s packet handlers, of those asked first (`#handleUtilityPacket` there): a handler answers
 * `true` when the packet is its own, and a packet taken here skips the end of `#dispatch`. The state it fills and the
 * commands that ask for these packets are in `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import { parseDuelComplete, parseDuelCountdown, parseDuelRequested, parseDuelWinner } from "./DuelProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleDuel(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_DUEL_REQUESTED) {
    client.duelRequest = parseDuelRequested(packet.payload);
    client.duelFlag = client.duelRequest.flagGuid;
    client.requestName(client.duelRequest.challengerGuid);
    client.onDuelChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_DUEL_COUNTDOWN) {
    client.duelCountdown = parseDuelCountdown(packet.payload);
    client.onDuelChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_DUEL_COMPLETE) {
    parseDuelComplete(packet.payload);
    client.duelRequest = undefined;
    client.duelCountdown = 0;
    client.duelInBounds = undefined;
    client.duelFlag = undefined;
    client.onDuelChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_DUEL_WINNER) {
    client.duelFlag = undefined;
    const winner = parseDuelWinner(packet.payload);
    client.groupMessage = {
      text: winner.fled ? `${winner.loser} сбежал, победил ${winner.winner}` : `${winner.winner} побеждает ${winner.loser}`,
      error: false,
    };
    client.onGroupChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_DUEL_INBOUNDS || packet.opcode === OPCODES.SMSG_DUEL_OUTOFBOUNDS) {
    const inBounds = packet.opcode === OPCODES.SMSG_DUEL_INBOUNDS;
    if (client.duelInBounds !== inBounds) {
      client.duelInBounds = inBounds;
      // A running duel has no prompt to hang this on: queue one chat line, consumed by
      // `showDuel`, so crossing the flag says so exactly once instead of never.
      client.duelBoundsMessage = inBounds ? undefined
        : "Вы вышли за границы дуэли — вернитесь, иначе засчитают поражение.";
      client.onDuelChanged?.();
    }
    return true;
  }
  return false;
}
