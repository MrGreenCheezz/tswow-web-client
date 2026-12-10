/**
 * The clocks: the answer to a ping, the bars the world runs against the character (breath, fatigue, fire), the
 * game's time of day, and the time sync the server asks for.
 *
 * One of `WorldClient`'s packet handlers, of those asked first (`#handleUtilityPacket` there): a handler answers
 * `true` when the packet is its own, and a packet taken here skips the end of `#dispatch`. The state it fills and the
 * commands that ask for these packets are in `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import { PacketReader } from "../protocol/PacketReader.js";
import { PacketWriter } from "../protocol/PacketWriter.js";
import { parseLoginSetTimeSpeed } from "./GameTimeProtocol.js";
import {
  mirrorTimerRemaining, parsePauseMirrorTimer, parseStartMirrorTimer, parseStopMirrorTimer,
} from "./MirrorTimerProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleTime(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_PONG) {
    client.receivePong(packet.payload);
    return true;
  }
  // The three bars the world runs against the character: breath under water, fatigue in the deep
  // ocean, and fire. All three are the server's own reading of the liquid it thinks the character
  // is standing in, so none of them can be computed here — which is why swimming had no breath.
  if (packet.opcode === OPCODES.SMSG_START_MIRROR_TIMER) {
    const timer = parseStartMirrorTimer(packet.payload);
    client.mirrorTimers.set(timer.timer, { timer, receivedAt: performance.now() });
    client.onMirrorTimersChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PAUSE_MIRROR_TIMER) {
    const paused = parsePauseMirrorTimer(packet.payload);
    const held = client.mirrorTimers.get(paused.timer);
    // Paused where it stands, so the bar has to be brought up to now before it stops moving.
    if (held) {
      held.timer = { ...held.timer, value: mirrorTimerRemaining(held.timer, held.receivedAt, performance.now()), paused: paused.paused };
      held.receivedAt = performance.now();
      client.onMirrorTimersChanged?.();
    }
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_STOP_MIRROR_TIMER) {
    if (client.mirrorTimers.delete(parseStopMirrorTimer(packet.payload))) client.onMirrorTimersChanged?.();
    return true;
  }
  // The only packet that says what time of day it is. It arrives once, on entering the world,
  // and the clock runs from it afterwards.
  if (packet.opcode === OPCODES.SMSG_LOGIN_SET_TIME_SPEED) {
    client.gameTime = parseLoginSetTimeSpeed(packet.payload);
    client.gameTimeReceived = performance.now();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_TIME_SYNC_REQ) {
    const reader = new PacketReader(packet.payload);
    const sequence = reader.u32();
    reader.assertFinished();
    client.connection.send(
      OPCODES.CMSG_TIME_SYNC_RESP,
      new PacketWriter().u32(sequence).u32(Math.trunc(performance.now()) >>> 0).toUint8Array(),
    );
    return true;
  }
  return false;
}
