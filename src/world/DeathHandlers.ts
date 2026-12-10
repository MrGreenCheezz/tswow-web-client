/**
 * Dying and coming back: where the corpse is, the wait before it can be reclaimed, where releasing leads, and an
 * offer to be resurrected.
 *
 * One of `WorldClient`'s packet handlers, of those asked first (`#handleUtilityPacket` there): a handler answers
 * `true` when the packet is its own, and a packet taken here skips the end of `#dispatch`. The state it fills and the
 * commands that ask for these packets are in `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  parseCorpseQuery, parseCorpseReclaimDelay, parseDeathReleaseLoc, parseResurrectRequest,
} from "./DeathProtocol.js";
import { isPlayerGhost } from "./Fields.js";
import { spiritHealerMarkAfterRelease } from "./SpiritHealerMark.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleDeath(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.MSG_CORPSE_QUERY) {
    client.corpse = parseCorpseQuery(packet.payload);
    client.onDeathChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CORPSE_RECLAIM_DELAY) {
    client.corpseReclaimDelay = parseCorpseReclaimDelay(packet.payload);
    client.corpseReclaimReportedAt = performance.now();
    client.onDeathChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_DEATH_RELEASE_LOC) {
    client.deathReleaseLocation = parseDeathReleaseLoc(packet.payload);
    // 3.13 (11.11): the minimap's spirit healer mark (SpiritHealerMark.ts, Wow.exe 0x0051f690).
    const releaser = client.state.selfGuid === undefined ? undefined : client.state.objects.get(client.state.selfGuid);
    client.spiritHealerMark = spiritHealerMarkAfterRelease(client.spiritHealerMark, client.deathReleaseLocation, client.mapId,
      releaser !== undefined && isPlayerGhost(releaser));
    client.onDeathChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_RESURRECT_REQUEST) {
    client.resurrectRequest = parseResurrectRequest(packet.payload);
    // Player spells carry an empty name; the core expects the client to resolve the caster GUID.
    if (!client.resurrectRequest.casterName) client.requestName(client.resurrectRequest.casterGuid);
    client.onDeathChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PRE_RESURRECT || packet.opcode === OPCODES.SMSG_RESURRECT_FAILED) {
    // Nothing to show yet: the state that matters arrives with the following object update.
    return client.ignorePacket(packet);
  }
  return false;
}
