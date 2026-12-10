/**
 * The spells themselves: the spell book at login, a cast going off, the player's cast being refused, and auras. The
 * cast bar and the combat log's lines are in `SpellLogHandlers.ts`; cooldowns are in `CooldownHandlers.ts`.
 *
 * One of `WorldClient`'s packet handlers, of those asked first (`#handleUtilityPacket` there): a handler answers
 * `true` when the packet is its own, and a packet taken here skips the end of `#dispatch`. The state it fills and the
 * commands that ask for these packets are in `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import { applyAuraUpdate, auraDiff, parseAuraUpdate } from "./AuraProtocol.js";
import { autoRepeatRefusalAction, refusalLimitCategoryText } from "./AutoRepeatRefusal.js";
import { castFailureErrorRowIsInfo } from "./CastFailureErrorRow.js";
import { castFailureWords } from "./CastFailureWords.js";
import { missileMissTiming } from "./MissileMissLog.js";
import {
  CAST_FLAG_PENDING, isCooldownOnHold, parseCastFailure, parseInitialSpells, parseSpellGo,
  SPELL_CAST_RESULT_SUCCESS, SPELL_FAILED_CUSTOM_ERROR, spellFailureText,
} from "./SpellProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleSpellCast(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_SPELL_GO) {
    const cast = parseSpellGo(packet.payload);
    const selfGuid = client.state.selfGuid;
    const ownCast = selfGuid === undefined || cast.casterUnit === selfGuid || cast.casterGuid === selfGuid;
    if (ownCast) {
      client.confirmPendingCast(cast.spellId, cast.castId);
      client.ownCastMark.end(cast.spellId, cast.castId); // 5.05 (15.11, sheath6): 0x0080e1b0 → 0x007fecc0
    }
    if ((cast.castFlags & CAST_FLAG_PENDING) === 0) client.refusalQuiet.spellGo(); // 05.10-5.05: 0x0080e1b0, whoever cast it
    // 3.02: Wow.exe 0x0080e1b0 hands a GO without CAST_FLAG_PENDING (not triggered: Spell.cpp:4484-4485) to 0x007fecc0
    // as 187, its own «success» — UNIT_SPELLCAST_SUCCEEDED, then STOP for the unit's current cast.
    // 3.01-go-order (03.10): first, as 0x0080e1b0 does — before the missile, SPELL_CAST_SUCCESS (0x007519e0, the
    // log's SPELL_GO) and the misses (0x00751b80).
    if ((cast.castFlags & CAST_FLAG_PENDING) === 0) { // 3.01-go-order
      client.events.emit("SPELL_CAST_RESULT", { // 3.01-go-order
        casterGuid: cast.casterUnit, spellId: cast.spellId, castCount: cast.castId, result: SPELL_CAST_RESULT_SUCCESS, // 3.01-go-order
      }); // 3.01-go-order
    } // 3.01-go-order
    client.events.emit("SPELL_GO", cast);
    client.launchMissileCollision(cast); // 11.02 (11.11)
    client.onSpellVisual?.(cast.casterUnit, cast.spellId, cast.hits);
    // Resist, dodge, parry, deflect, absorb, reflect and immunity are rolled when the spell goes
    // off and written only here (Spell::UpdateSpellCastDataTargets, Spell.cpp:4677-4708); the miss
    // log below carries only what is decided on landing (:2467-2471). Told the same way.
    // 13.10 (3.01): Wow.exe 0x0080e1b0 tells a GO's misses itself only for a spell without speed (and none with
    // AttributesEx2 0x80); a missile's are told when it lands (0x00700e20) — MissileMissLog.ts.
    const missRow = client.spellMissileRow?.(cast.spellId); // 13.10 (3.01)
    const missFrom = client.state.objects.get(cast.casterUnit)?.position; // 13.10 (3.01)
    for (const miss of cast.misses) {
      const timing = missileMissTiming(missRow, missFrom, client.state.objects.get(miss.guid)?.position); // 13.10 (3.01)
      client.missileMisses.tell(timing, () => client.reportSpellMiss(cast.casterUnit, miss.guid, cast.spellId, miss.reason));
    }
    // 3.01-go-order: the GO's SPELL_CAST_RESULT (187) moved above SPELL_GO.
    // A successful non-channel GO is the authoritative end of its cast bar. Channels remain in
    // `casts` until MSG_CHANNEL_UPDATE says zero, because their GO can arrive while the channel
    // is still ticking.
    for (const casterGuid of [cast.casterUnit, cast.casterGuid]) {
      const active = client.casts.get(casterGuid);
      if (active?.spellId === cast.spellId
        && !active.channel
        && (active.castCount === undefined || active.castCount === cast.castId)) {
        client.endCast(casterGuid, cast.spellId, "success");
        break;
      }
    }
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_AURA_UPDATE || packet.opcode === OPCODES.SMSG_AURA_UPDATE_ALL) {
    const update = parseAuraUpdate(packet.payload, packet.opcode === OPCODES.SMSG_AURA_UPDATE_ALL);
    const previousAuras = new Map(client.auras.get(update.guid));
    const auras = applyAuraUpdate(client.auras.get(update.guid), update, performance.now());
    if (auras.size > 0) client.auras.set(update.guid, auras);
    else client.auras.delete(update.guid);
    const currentAuras = new Map(auras);
    const diff = auraDiff(previousAuras, currentAuras);
    client.events.emit("AURA_CHANGED", {
      guid: update.guid, previous: previousAuras, current: currentAuras, ...diff,
      // 3.01: the combat log takes a unit's first full list as its quiet baseline.
      replaceAll: update.replaceAll,
    });
    client.onAurasChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_INITIAL_SPELLS) {
    const initial = parseInitialSpells(packet.payload);
    client.knownSpells = initial.spells;
    client.initialSpellsReceived = true;
    const now = performance.now();
    client.cooldowns.clear();
    client.cooldownSnapshots.clear();
    client.cooldownHolds.clear();
    client.categoryCooldowns.clear(); // 3.37(б): the packet is the whole history, shared lockouts too
    client.categorySnapshots.clear(); // 3.39
    client.holdParts.clear(); // 3.39
    client.pendingCasts.length = 0;
    client.ownCastMark.clear(); // 5.05 (15.11, sheath6)
    client.locallyStartedCooldowns.clear();
    for (const cooldown of initial.cooldowns) {
      if (cooldown.categoryId !== 0) client.spellCategories.set(cooldown.spellId, cooldown.categoryId);
      // On hold until its aura ends, not a 24.8-day timer: no end, no snapshot, no category
      // lockout. Its SMSG_COOLDOWN_EVENT starts the real one.
      if (isCooldownOnHold(cooldown)) {
        client.cooldownHolds.set(cooldown.spellId, cooldown.categoryId);
        continue;
      }
      const duration = Math.max(cooldown.cooldown, cooldown.categoryCooldown);
      if (duration > 0) {
        client.cooldowns.set(cooldown.spellId, now + duration);
        client.cooldownSnapshots.set(cooldown.spellId, { startedAt: now, duration, endsAt: now + duration });
        // Share the category timer across spells: a category cooldown blocks every spell in it,
        // not only the one that triggered it. Keep the longest end so a shorter spell does not
        // shorten a longer sibling's shared lockout.
        if (cooldown.categoryId !== 0 && cooldown.categoryCooldown > 0) {
          const end = now + cooldown.categoryCooldown;
          if ((client.categoryCooldowns.get(cooldown.categoryId) ?? 0) < end) {
            client.categoryCooldowns.set(cooldown.categoryId, end);
            // 3.39: a sibling's sweep (`cooldownState`) runs what is left from the login on.
            client.categorySnapshots.set(cooldown.categoryId, { startedAt: now, duration: cooldown.categoryCooldown, endsAt: end });
          }
        }
      }
    }
    client.onSpellsChanged?.(client.knownSpells);
    client.onCooldownsChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CAST_FAILED) {
    const failure = parseCastFailure(packet.payload);
    const pending = client.rejectPendingCast(failure.spellId, failure.castCount);
    client.ownCastMark.end(failure.spellId, failure.castCount); // 5.05 (15.11, sheath6): 0x00808200 → 0x007fecc0
    // 3.02: Wow.exe 0x00809af0 (opcode 0x130) hands the player's refusal through 0x00808200 to 0x007fecc0
    // (UNIT_SPELLCAST_FAILED[_QUIET]); 0x00805610 is the pet's (SMSG_PET_CAST_FAILED 0x138 → 0x00806c30). (3.01-go-order: comment corrected)
    if (client.state.selfGuid !== undefined) {
      client.events.emit("SPELL_CAST_RESULT", {
        casterGuid: client.state.selfGuid, spellId: failure.spellId, castCount: failure.castCount, result: failure.result,
        refusal: true, // 3.01-castlog: the one SPELL_CAST_FAILED source (0x00809af0 → 0x00808200)
        ...castFailureWords(failure, () => spellFailureText(failure, client.castFailureNames())), // 05.10-3.01
      });
    }
    // 05.10-5.05: Wow.exe 0x00808200 (the realm's refusal, last argument 1) — the repeat's stop rules, then the
    // error frame's quiet rules against the wanted spell, both in AutoRepeatRefusal.ts (was: duplicates of the
    // repeating spell kept quiet until a GO, a start or a stop; the repeat was never stopped).
    client.wandRepeatRule(failure.result); // 5.05 (11.10): its first rule, before the repeat's own
    const repeat = autoRepeatRefusalAction({ // 05.10-5.05
      spellId: failure.spellId, result: failure.result, repeating: client.autoRepeatSpellId, // 05.10-5.05
      wanted: client.autoRanged.wantedSpellId, fromServer: true, answersRequest: pending !== undefined, // 05.10-5.05
    }); // 05.10-5.05
    if (repeat !== "keep") client.stopAutoRepeat(repeat === "stop"); // 05.10-5.05: 0x00807560(1) — 0x26d alone
    const quiet = client.refusalQuiet.quiet(failure.spellId, failure.result, performance.now(), // 05.10-5.05
      client.autoRanged.wantedSpellId, client.autoRanged.failureResets); // 05.10-5.05
    // 05.10-3.02: case 0x81 — a known limit category's ERR_ITEM_MAX_LIMIT_CATEGORY_COUNT_EXCEEDED_IS, past local_14.
    const limited = refusalLimitCategoryText(failure.result, failure.extra, client.castFailureLimitCategory); // 05.10-3.02
    if (limited !== undefined) { client.onSpellStatus?.(limited, true); return true; } // 05.10-3.02
    // 3.02 (13.10): case 0xac — 0x007fef10 says SPELL_FAILED_CUSTOM_ERROR_<n> through ERR_SPELL_FAILED_S ("%s",
    // 0x005216f0(0x30): UIErrorsFrame) before `local_14` is read, and sets it, so the general line never follows:
    // never quiet by the 3 s or wanted-spell rule, and nothing at all for a custom error without a string.
    if (failure.result === SPELL_FAILED_CUSTOM_ERROR) { // 3.02 (13.10)
      const custom = spellFailureText(failure, client.castFailureNames()); // 3.02 (13.10)
      if (custom) client.onSpellStatus?.(custom, true); // 3.02 (13.10)
      return true; // 3.02 (13.10)
    } // 3.02 (13.10)
    if (quiet) return true; // 05.10-5.05
    // The words are the realm's own, out of its GlobalStrings, filled from the packet's tail;
    // `DONT_REPORT` means say nothing. 3.47 (12.10): NOT_READY and ITEM_NOT_READY show the row 0x00807f10 picks
    // by the spell row's Category and Attributes (CooldownRefusalWords.ts), as the client's own refusal does.
    // 3.47 (11.11): every result through 0x00807f10's row (CastFailureErrorRow.ts), the sentence its argument.
    const text = client.refusalErrorText(failure.spellId, failure.result, spellFailureText(failure, client.castFailureNames()));
    const info = castFailureErrorRowIsInfo(failure.result); // 3.47 (11.11): a type-1 row is UI_INFO_MESSAGE
    if (text) client.onSpellStatus?.(text, !info, info);
    return true;
  }
  return false;
}
