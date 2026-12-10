/**
 * Melee as the server reports it: an attack starting and stopping, each swing's result, health, experience,
 * environmental damage, and the refusals of a swing.
 *
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. The state it fills and the commands that ask for these packets are in
 * `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import { UPDATE_FIELDS } from "../generated/updateFields.js";
import {
  parseAttackerStateUpdate, parseAttackStart, parseAttackStop, parseEnvironmentalDamage, parseExperienceGain,
  parseHealthUpdate, SHEATH_MELEE,
} from "./CombatProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleCombat(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_ATTACK_START) {
    const attack = parseAttackStart(packet.payload);
    client.onMeleeAttack?.(attack.attacker, attack.victim); // 05.10-A7a-D2
    if (attack.attacker === client.state.selfGuid) {
      // The victim, not the selection: 0x756800 case 0x143 writes only the unit's attack target (5.05).
      client.attackVictim = attack.victim;
      client.attacking = true;
      client.pendingRequests.confirm("attack");
      client.onCombatStatus?.("Автоатака началась", true, false);
    } else if (client.isOwnPet(attack.attacker) && client.petAttackVictim !== attack.victim) {
      client.petAttackVictim = attack.victim;
      client.events.emit("PET_ATTACK_CHANGED", { victim: attack.victim });
    }
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ATTACK_STOP) {
    const attack = parseAttackStop(packet.payload);
    client.onMeleeAttack?.(attack.attacker, undefined); // 05.10-A7a-D2
    client.fixedFacings.attackStopped(attack.attacker, attack.victim, attack.victimDied, client.state.objects); // 15.11 (5.32): 0x756770
    if (attack.attacker === client.state.selfGuid) {
      client.attacking = false;
      client.attackVictim = undefined;
      client.attackStops++;
      // Also the refusal of a request: HandleAttackSwingOpcode answers a bad target this way.
      client.pendingRequests.confirm("attack");
      if (attack.victimDied) client.state.setField(attack.victim, UPDATE_FIELDS.UNIT_FIELD_HEALTH.offset, 0);
      client.onCombatStatus?.(attack.victimDied ? "Цель погибла" : "Автоатака остановлена сервером", false, false);
    } else if (client.isOwnPet(attack.attacker) && client.petAttackVictim !== undefined) {
      client.petAttackVictim = undefined;
      client.events.emit("PET_ATTACK_CHANGED", { victim: undefined });
    }
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_HEALTH_UPDATE) {
    const update = parseHealthUpdate(packet.payload);
    client.state.setField(update.guid, UPDATE_FIELDS.UNIT_FIELD_HEALTH.offset, update.health);
    // This compact packet can be the only authoritative death edge for the selected target.
    // Re-run the same target invariant used after object updates so an active Auto Shot is
    // cancelled immediately instead of leaving Trinity's repeat slot to report BAD_TARGETS.
    if (update.guid === client.targetGuid) client.checkTarget();
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_ATTACKERSTATEUPDATE) {
    const swing = parseAttackerStateUpdate(packet.payload);
    // Landing a swing is the only signal the server ever sends that a swing can land again: it
    // reports "out of range" and "wrong way round" once each and stays silent afterwards,
    // whichever way the situation resolves.
    if (swing.attacker === client.state.selfGuid && client.swingWarning !== undefined) {
      client.swingWarning = undefined;
      client.onCombatStatus?.("Автоатака идёт", client.attacking, false);
    }
    // 5.05 (15.11, combat7): 0x00756800 case 0x14a draws melee on a known attacker whose held state is not 1 —
    // 0x00736d30(1, 1, 0), the packet for the player (re-2026-11-11/combat4/c1.c); the renderer does the same
    // for other units (UnitShownSheath.ts `swungAt`).
    const swinger = swing.attacker === client.state.selfGuid ? client.state.objects.get(swing.attacker) : undefined;
    if (swinger !== undefined) client.sendSheath(SHEATH_MELEE, swinger); // 5.05 (15.11, combat7)
    client.onSwing?.(swing);
    client.events.emit("UNIT_COMBAT", { source: "melee", swing });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LOG_XPGAIN) {
    client.onExperience?.(parseExperienceGain(packet.payload));
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ENVIRONMENTAL_DAMAGE_LOG) {
    const damage = parseEnvironmentalDamage(packet.payload);
    client.onEnvironmentalDamage?.(damage);
    // 3.01: ENVIRONMENTAL_DAMAGE; the single slot above stays the native line.
    client.events.emit("COMBAT_FACT", { source: "environmental", log: damage });
    return true;
  }

  // Out of range and facing the wrong way do NOT stop the attack. The server re-arms its swing
  // timer to a tenth of a second and keeps `UNIT_STATE_MELEE_ATTACKING` set; it only latches the
  // message so it is sent once. Clearing `attacking` here desynced the client permanently on the
  // first bad swing — the button offered to start an attack that was already running, and
  // pressing it sent another CMSG_ATTACK_SWING for a target already being attacked.
  const warning = packet.opcode === OPCODES.SMSG_ATTACK_SWING_NOT_IN_RANGE ? "Цель слишком далеко"
    : packet.opcode === OPCODES.SMSG_ATTACK_SWING_BAD_FACING ? "Нужно повернуться к цели"
      : undefined;
  if (warning) {
    client.swingWarning = warning;
    // 5.35 (26.10): the wrong facing is the player's to fix, as in Wow.exe, which only latches the error (0x00756800
    // case 0x146 → 0x006cee70(2)); this client turned the character here, and the camera with it (startAttack).
    client.onCombatStatus?.(warning, client.attacking, true);
    return true;
  }

  const error = packet.opcode === OPCODES.SMSG_ATTACK_SWING_DEAD_TARGET ? "Цель уже мертва"
    : packet.opcode === OPCODES.SMSG_ATTACK_SWING_CANT_ATTACK ? "Эту цель нельзя атаковать"
      : packet.opcode === OPCODES.SMSG_CANCEL_COMBAT ? "Бой завершён"
        : undefined;
  if (!error) return false;
  // L15 5.05: Wow.exe 0x00756800 cases 0x148/0x149 and SMSG_CANCEL_COMBAT's 0x006e2210 call StopAttack
  // 0x006e1660 — CMSG_ATTACK_STOP while a swing runs or is requested (the two above only latch an error).
  client.autoRanged.stop(); // L15 5.05: and the autoRangedCombat mode with it
  client.cancelMeleeAttack(false); // L15 5.05; L15-review: no sheath — 0x006e1660 sends only 0x007559e0's CMSG_ATTACKSTOP
  client.attacking = false;
  client.attackVictim = undefined;
  client.pendingRequests.confirm("attack");
  client.swingWarning = undefined;
  client.onCombatStatus?.(error, false, true);
  return true;
}
