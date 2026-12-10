/**
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. The state it fills and the commands that ask for these packets are in
 * `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import { UPDATE_FIELDS } from "../generated/updateFields.js";
import { petCastFailureErrorText } from "./CastFailureErrorRow.js";
import { castFailureWords } from "./CastFailureWords.js";
import { isVehicleSpellBar, missileShotSource } from "./MissileCast.js";
import { spellAttributeWords } from "./PetCastSpell.js";
import {
  parsePetActionFeedback, parsePetActionSound, parsePetCastFailed, parsePetComboPoints, parsePetLearnedSpell,
  parsePetNameInvalid, parsePetNameQueryResponse, parsePetSpells, parsePetTameFailure, parsePetUnlearnedSpell,
  petCooldownRemaining, petFeedbackText, petNameErrorText, petTameFailureText,
} from "./PetProtocol.js";
import { spellFailureText } from "./SpellProtocol.js";
import { isStableSuccess, parseStableList, parseStableResult, stableResultText } from "./StableProtocol.js";
import { parseCancelExpectedRideVehicleAura, parsePlayerVehicleData } from "./VehicleProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

/** 3.47 (11.11): 0x00806c30's caster — the player's UNIT_FIELD_CHARM, else UNIT_FIELD_SUMMON; undefined for neither. */
function charmOrSummon(client: WorldClient): bigint | undefined {
  const selfGuid = client.state.selfGuid;
  const fields = selfGuid === undefined ? undefined : client.state.objects.get(selfGuid)?.fields;
  if (!fields) return undefined;
  for (const at of [UPDATE_FIELDS.UNIT_FIELD_CHARM.offset, UPDATE_FIELDS.UNIT_FIELD_SUMMON.offset]) {
    const low = fields.get(at) ?? 0;
    const high = fields.get(at + 1) ?? 0;
    if (low !== 0 || high !== 0) return (BigInt(high >>> 0) << 32n) | BigInt(low >>> 0);
  }
  return undefined;
}

/**
 * The pet, the stable and riding something.
 *
 * Slice P6. The bar is the whole of it: ten fixed words that are commands, spells and reaction
 * modes at once, and everything else in the slice either fills that bar in or answers a button
 * pressed on it. Three pet opcodes the core declares are never built — the pet mode, the
 * renameable flag and the pet guid list — but only the last is named here, because it is the only
 * one the coverage report counts as live: its sole mention outside the opcode tables is a
 * comment, and the reference scan cannot tell a comment from code.
 */
export function handlePets(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_PET_SPELLS) {
    const spells = parsePetSpells(packet.payload);
    // A swing belongs to the unit that started it; a new or closed bar is another unit's, or none.
    if (client.petAttackVictim !== undefined && (spells.closed || spells.guid !== client.petSpells?.guid)) {
      client.petAttackVictim = undefined;
      client.events.emit("PET_ATTACK_CHANGED", { victim: undefined });
    }
    if (spells.closed) {
      // A bare zero guid is how the server says the pet is gone; there is no other signal.
      client.petSpells = undefined;
      client.petCooldowns.clear();
      client.petComboPoints = undefined;
    } else {
      client.petSpells = spells;
      if (isVehicleSpellBar(spells.bar)) missileShotSource()?.prime?.(); // 11.02-E: a vehicle's bar — the missile tables before its first shot
      client.petCooldowns.clear();
      const now = performance.now();
      for (const cooldown of spells.cooldowns) {
        const left = petCooldownRemaining(cooldown);
        if (left > 0) client.petCooldowns.set(cooldown.spellId, now + left);
      }
    }
    client.events.emit("PET_BAR_CHANGED", { guid: spells.closed ? 0n : spells.guid });
    client.events.emit("PET_COOLDOWNS_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PET_LEARNED_SPELL) {
    // A fresh bar follows this one, so the book is not patched here — it would be overwritten.
    parsePetLearnedSpell(packet.payload);
    return client.ignorePacket(packet);
  }
  if (packet.opcode === OPCODES.SMSG_PET_UNLEARNED_SPELL) {
    const spellId = parsePetUnlearnedSpell(packet.payload);
    if (client.petSpells) {
      client.petSpells.spells = client.petSpells.spells.filter((entry) => entry.spellId !== spellId);
    }
    client.petCooldowns.delete(spellId);
    client.events.emit("PET_BAR_CHANGED", { guid: client.petSpells?.guid ?? 0n });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PET_UPDATE_COMBO_POINTS) {
    const combo = parsePetComboPoints(packet.payload);
    client.petComboPoints = combo.points > 0 ? combo : undefined;
    // The holder comes first and the target second. `COMBO_POINTS_CHANGED` already means the
    // target everywhere else — the player's own packet carries nothing but that — so the second
    // guid is the one republished; the holder stays in `petComboPoints` for whoever wants it.
    client.events.emit("COMBO_POINTS_CHANGED", { guid: combo.targetGuid, points: combo.points });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PET_ACTION_FEEDBACK) {
    // No guid: it belongs to whichever pet is out.
    recordPetMessage(client, petFeedbackText(parsePetActionFeedback(packet.payload)), true);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PET_ACTION_SOUND) {
    // Only a summoned pet ever talks, and only about one time in ten; the sound itself is P8's.
    parsePetActionSound(packet.payload);
    return client.ignorePacket(packet);
  }
  if (packet.opcode === OPCODES.SMSG_PET_CAST_FAILED) {
    // Written by the player's own `WriteCastResultInfo` (Spell.cpp:4385-4386), tail and all, so it
    // is read and worded the same way; `DONT_REPORT` says nothing here either.
    // 3.47 (11.11): Wow.exe 0x00806c30 → 0x00805610 — the pet's own rows (ERR_PET_SPELL_*, the NO_POWER and
    // cooldown rows), else the sentence, with no prefix (CastFailureErrorRow.ts `petCastFailureErrorText`); then
    // 0x007fecc0 for the request's caster — the player's UNIT_FIELD_CHARM, else UNIT_FIELD_SUMMON — and 0x008054f0:
    // UNIT_SPELLCAST_FAILED with the packet's count for that unit, never the combat log (no `refusal`).
    const failure = parsePetCastFailed(packet.payload);
    const row = client.spellCooldownRow?.(failure.spellId); // 3.47 (11.11)
    const text = petCastFailureErrorText(failure.result, { category: row?.category, // 3.47 (11.11)
      attributes: spellAttributeWords(failure.spellId), powerType: row?.powerType }, spellFailureText(failure, client.castFailureNames()));
    if (text) recordPetMessage(client, text, true);
    const caster = charmOrSummon(client); // 3.47 (11.11)
    if (caster !== undefined) { // 3.47 (11.11)
      client.events.emit("SPELL_CAST_RESULT", { casterGuid: caster, spellId: failure.spellId, castCount: failure.castCount, // 3.47 (11.11)
        result: failure.result, ...castFailureWords(failure, () => text) }); // 3.47 (11.11)
    } // 3.47 (11.11)
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PET_TAME_FAILURE) {
    recordPetMessage(client, petTameFailureText(parsePetTameFailure(packet.payload)), true);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PET_NAME_QUERY_RESPONSE) {
    const name = parsePetNameQueryResponse(packet.payload);
    client.petNames.set(name.petNumber, name);
    // 5.24: answered. An empty name (the server could not see the pet) keeps its number marked as
    // asked, so a pet out of the server's reach is not asked about on every update.
    if (name.name) client.petNamesAsked.delete(name.petNumber);
    client.events.emit("PET_NAME_CHANGED", { petNumber: name.petNumber });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PET_NAME_INVALID) {
    const rejected = parsePetNameInvalid(packet.payload);
    recordPetMessage(client, petNameErrorText(rejected.error), true);
    client.onPetNameInvalid?.(rejected); // L17 3.09
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PET_GUIDS) {
    // Declared and never built: the only mention outside the opcode tables is a comment in
    // `SendInitialPacketsBeforeAddToMap`, which is also why the coverage report calls it live.
    // Named so the ratchet counts it, and not parsed, because there is no sender to read.
    return client.ignorePacket(packet);
  }

  if (packet.opcode === OPCODES.MSG_LIST_STABLED_PETS) {
    const stable = parseStableList(packet.payload);
    if (stable.npcGuid !== client.pendingStableMasterGuid
      && stable.npcGuid !== client.pendingGossipServiceGuid) return true;
    client.pendingStableMasterGuid = 0n;
    client.consumeGossipService(stable.npcGuid);
    client.stable = stable;
    client.stableMasterGuid = stable.npcGuid;
    client.events.emit("STABLE_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_STABLE_RESULT) {
    const result = parseStableResult(packet.payload);
    client.stableMessage = { text: stableResultText(result), error: !isStableSuccess(result) };
    // Success brings no fresh roster, so the list is asked for again rather than guessed at.
    if (isStableSuccess(result) && client.stableMasterGuid !== 0n) client.requestStable(client.stableMasterGuid);
    client.events.emit("STABLE_CHANGED", {});
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_PLAYER_VEHICLE_DATA) {
    const data = parsePlayerVehicleData(packet.payload);
    // A zero id is the message: this unit stopped being a vehicle.
    if (data.vehicleId === 0) client.vehicleKits.delete(data.guid);
    else client.vehicleKits.set(data.guid, data.vehicleId);
    client.state.setVehicleKit(data.guid, data.vehicleId); // 11.02-F1: the object's Vehicle.dbc id, as CREATE's
    client.events.emit("VEHICLE_CHANGED", data);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ON_CANCEL_EXPECTED_RIDE_VEHICLE_AURA) {
    // Empty body: stop waiting for the aura that would have seated the player.
    parseCancelExpectedRideVehicleAura(packet.payload);
    return client.ignorePacket(packet);
  }
  return false;
}

function recordPetMessage(client: WorldClient, text: string, error: boolean): void {
  client.petMessage = { text, error };
  client.events.emit("PET_MESSAGE", { text, error });
}
