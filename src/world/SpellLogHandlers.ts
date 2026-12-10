/**
 * Spells as the server reports them: a cast starting, channelling, failing and being pushed back; the combat log's
 * spell lines; threat, combo points, runes, changed cooldowns and the smaller unit events.
 *
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. The state it fills and the commands that ask for these packets are in
 * `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import { UPDATE_FIELDS } from "../generated/updateFields.js";
import { ACTION_BUTTON_STATE_CLEAR, parseActionButtons } from "./ActionBarProtocol.js";
import { parseDispelFailed, parseExecuteLogDetail } from "./CombatFacts.js";
import { ITEM_EQUIP_COOLDOWN_MS } from "./ItemProtocol.js";
import {
  AURA_OBS_MOD_HEALTH, AURA_OBS_MOD_POWER, AURA_PERIODIC_ENERGIZE, AURA_PERIODIC_HEAL, parseDamageShieldLog,
  parseDispelLog, parseEnchantmentLog, parseInstantKillLog, parseMirrorImageData, parsePeriodicAuraLog,
  parseSpellDamageLog, parseSpellEnergizeLog, parseSpellHealLog, parseSpellLogPair, parseSpellMissLog,
  parseSpellVisualKit,
} from "./SpellLogProtocol.js";
import {
  parseAddRunePower, parseChannelStart, parseChannelUpdate, parseConvertRune, parseItemCooldown,
  parseModifyCooldown, parseMountResult, parseProjectilePosition, parseResyncRunes, parseSpellDelayed,
  parseSpellFailure, parseSpellModifier, parseSpellStart, parseTotemCreated,
} from "./SpellProtocol.js";
import { parseThreatClear, parseThreatRemove, parseThreatUpdate } from "./ThreatProtocol.js";
import {
  parseAiReaction, parseBreakTarget, parseCancelAutoRepeat, parseClearTarget, parseComboPoints, parseDismount,
  parseFeignDeathResisted, parseMountSpecial, parsePartyKill, parsePowerUpdate,
} from "./UnitEventProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

/** TrinityCore/AzerothCore WotLK SpellCastResult values for a true cancel/interruption. */
const SPELL_FAILED_INTERRUPTED = 40;
const SPELL_FAILED_INTERRUPTED_COMBAT = 41;

export function handleSpellLog(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_SPELL_START) {
    const start = parseSpellStart(packet.payload);
    const selfGuid = client.state.selfGuid;
    if (selfGuid === undefined || start.casterUnit === selfGuid || start.casterGuid === selfGuid) {
      client.acceptPendingCast(start.spellId, start.castId, "start");
    }
    // 3.02: the caster's immunities ride the cast for notInterruptible (Wow.exe +0xa64/+0xa68).
    client.beginCast(start.casterUnit, start.spellId, start.castTime, false, start.castId,
      { school: start.schoolImmunityMask, mechanic: start.mechanicImmunityMask });
    // 11.02-E: the active mover's noted trajectory cast is re-aimed when its cast time is up (0x00806700 → 0x006fbe50).
    if (start.casterUnit === (client.controlledGuid ?? selfGuid)) client.missiles.spellStart(start.casterUnit, start.spellId, start.castTime, performance.now()); // 11.02-E
    // 5.05 (15.11, bow9): 0x00806700 → 0x00805330 → 0x007fa2e0 (the repeat mark) and → 0x007206a0 (the ammo).
    client.rangedRepeat.spellStart(start.casterUnit, start.spellId, start.castFlags, start.ammo?.displayId);
    // 3.01-castlog: every start, after the cast bar — 0x00806700 logs (0x00751920) after 0x00805330.
    client.events.emit("SPELL_START", start); // 3.01-castlog
    return true;
  }
  if (packet.opcode === OPCODES.MSG_CHANNEL_START) {
    const start = parseChannelStart(packet.payload);
    client.beginCast(start.casterGuid, start.spellId, start.duration, true);
    return true;
  }
  if (packet.opcode === OPCODES.MSG_CHANNEL_UPDATE) {
    const update = parseChannelUpdate(packet.payload);
    const cast = client.casts.get(update.casterGuid);
    const spellId = cast?.spellId ?? 0;
    if (update.remaining === 0) {
      // The zero update is the channel's final state and must be observable before the cast
      // stop. Keep the identity captured at CHANNEL_START while the cast is still available.
      client.events.emit("SPELL_CHANNEL_UPDATE", {
        casterGuid: update.casterGuid, spellId, remaining: update.remaining,
      });
      client.endCast(update.casterGuid, spellId, "success");
    } else if (cast) {
      cast.duration = update.remaining;
      cast.startedAt = performance.now();
      client.events.emit("SPELL_CHANNEL_UPDATE", {
        casterGuid: update.casterGuid, spellId, remaining: update.remaining,
      });
    } else {
      client.events.emit("SPELL_CHANNEL_UPDATE", {
        casterGuid: update.casterGuid, spellId, remaining: update.remaining,
      });
    }
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SPELL_FAILURE || packet.opcode === OPCODES.SMSG_SPELL_FAILED_OTHER) {
    const failure = parseSpellFailure(packet.payload);
    if (client.state.selfGuid === undefined || failure.casterGuid === client.state.selfGuid) {
      client.rejectPendingCast(failure.spellId, failure.castCount);
      client.ownCastMark.end(failure.spellId, failure.castCount); // 5.05 (15.11, sheath6): → 0x007fecc0
    }
    // 3.02: both packets reach 0x007fecc0 in Wow.exe (SPELL_FAILURE 0x00809c70, SPELL_FAILED_OTHER 0x00806ad0 —
    // registration 0x008100e0; 3.01-go-order: comment corrected) — the core sends the
    // pair for every interrupt (Spell::SendInterrupted, Spell.cpp:4822-4837), so INTERRUPTED is
    // raised twice, as in the original. STOP follows only while the cast is still current.
    client.events.emit("SPELL_CAST_RESULT", {
      casterGuid: failure.casterGuid, spellId: failure.spellId, castCount: failure.castCount, result: failure.result,
    });
    const active = client.casts.get(failure.casterGuid);
    if (!active || active.spellId === failure.spellId) {
      const reason = failure.result === SPELL_FAILED_INTERRUPTED
        || failure.result === SPELL_FAILED_INTERRUPTED_COMBAT
        ? "interrupted"
        : "failed";
      client.endCast(failure.casterGuid, failure.spellId, reason, failure.castCount);
      // 11.02-E-review: 0x007fecc0 ends the unit's current cast through 0x007fec00, which clears that spell's trajectory
      // note (0x006fbe80 at 0x007fecb6): the next shot is not SPELL_IN_PROGRESS and no re-aim follows.
      if (active?.castCount === undefined || active.castCount === failure.castCount) client.missiles.clear(failure.spellId, failure.casterGuid); // 11.02-E-review
    }
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SPELL_DELAYED) {
    const delayed = parseSpellDelayed(packet.payload);
    const cast = client.casts.get(delayed.casterGuid);
    if (cast) cast.duration += delayed.delay;
    client.events.emit("SPELL_CAST_DELAYED", delayed);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SPELLNONMELEEDAMAGELOG) {
    const log = parseSpellDamageLog(packet.payload);
    const parts = [`${log.damage}`];
    if (log.absorbed > 0) parts.push(`поглощено ${log.absorbed}`);
    if (log.resisted > 0) parts.push(`сопротивление ${log.resisted}`);
    if (log.blocked > 0) parts.push(`блок ${log.blocked}`);
    client.events.emit("COMBAT_LOG", {
      casterGuid: log.casterGuid, targetGuid: log.targetGuid, spellId: log.spellId, critical: log.critical,
      kind: "damage",
      text: `${client.spellName(log.spellId)}: ${parts.join(", ")}${log.critical ? " (крит)" : ""}`,
    });
    client.events.emit("FLOATING_TEXT", { guid: log.targetGuid, amount: log.damage, kind: "damage", critical: log.critical });
    client.events.emit("UNIT_COMBAT", { source: "spellDamage", log });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SPELLHEALLOG) {
    const log = parseSpellHealLog(packet.payload);
    const effective = log.amount - log.overheal;
    client.events.emit("COMBAT_LOG", {
      casterGuid: log.casterGuid, targetGuid: log.targetGuid, spellId: log.spellId, critical: log.critical,
      kind: "heal",
      text: `${client.spellName(log.spellId)}: лечение ${effective}${log.overheal > 0 ? ` (сверх ${log.overheal})` : ""}`,
    });
    client.events.emit("FLOATING_TEXT", { guid: log.targetGuid, amount: effective, kind: "heal", critical: log.critical });
    client.events.emit("UNIT_COMBAT", { source: "heal", log });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SPELLENERGIZELOG) {
    const log = parseSpellEnergizeLog(packet.payload);
    client.events.emit("FLOATING_TEXT", { guid: log.targetGuid, amount: log.amount, kind: "power", critical: false });
    client.events.emit("UNIT_COMBAT", { source: "energize", log });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PERIODICAURALOG) {
    const log = parsePeriodicAuraLog(packet.payload);
    const healing = log.auraType === AURA_PERIODIC_HEAL || log.auraType === AURA_OBS_MOD_HEALTH;
    const power = log.auraType === AURA_PERIODIC_ENERGIZE || log.auraType === AURA_OBS_MOD_POWER;
    client.events.emit("FLOATING_TEXT", {
      guid: log.targetGuid, amount: log.amount, critical: log.critical,
      kind: healing ? "heal" : power ? "power" : "damage",
    });
    client.events.emit("UNIT_COMBAT", { source: "periodic", log });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SPELLLOGMISS) {
    // Only what is decided on landing — a hit-time evade or immunity (Spell.cpp:2467-2471) — and
    // damage shields and splits (Unit.cpp:1731, :2164, :2210); cast-time misses are SPELL_GO's.
    const log = parseSpellMissLog(packet.payload);
    for (const target of log.targets) client.reportSpellMiss(log.casterGuid, target.guid, log.spellId, target.missInfo);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SPELLDAMAGESHIELD) {
    const log = parseDamageShieldLog(packet.payload);
    client.events.emit("FLOATING_TEXT", { guid: log.targetGuid, amount: log.damage, kind: "damage", critical: false });
    client.events.emit("UNIT_COMBAT", { source: "damageShield", log });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SPELLINSTAKILLLOG) {
    const log = parseInstantKillLog(packet.payload);
    client.events.emit("COMBAT_LOG", {
      ...log, critical: false, kind: "kill", text: `${client.spellName(log.spellId)}: цель уничтожена`,
    });
    client.events.emit("COMBAT_FACT", { source: "instakill", log });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SPELLDISPELLOG || packet.opcode === OPCODES.SMSG_SPELLSTEALLOG) {
    const log = parseDispelLog(packet.payload);
    const stolen = packet.opcode === OPCODES.SMSG_SPELLSTEALLOG;
    for (const entry of log.dispelled) {
      client.events.emit("COMBAT_LOG", {
        casterGuid: log.casterGuid, targetGuid: log.targetGuid, spellId: entry.spellId, critical: false,
        kind: "utility",
        text: `${stolen ? "похищено" : "рассеяно"}: ${client.spellName(entry.spellId)}`,
      });
    }
    client.events.emit("COMBAT_FACT", { source: "dispel", log, stolen });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PROCRESIST || packet.opcode === OPCODES.SMSG_SPELLORDAMAGE_IMMUNE) {
    const log = parseSpellLogPair(packet.payload);
    const immune = packet.opcode === OPCODES.SMSG_SPELLORDAMAGE_IMMUNE;
    client.events.emit("FLOATING_TEXT", { guid: log.targetGuid, amount: 0, kind: "miss", critical: false, text: immune ? "иммунитет" : "сопротивление" });
    client.events.emit("UNIT_COMBAT", { source: immune ? "immune" : "resist", log });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_DISPEL_FAILED) {
    // Caster, target, then the spells that would not come off — full guids (SpellEffects.cpp:2643-2647).
    const log = parseDispelFailed(packet.payload);
    client.events.emit("COMBAT_LOG", {
      casterGuid: log.casterGuid, targetGuid: log.targetGuid, spellId: log.spellId, critical: false,
      kind: "utility", text: "рассеивание не удалось",
    });
    client.events.emit("COMBAT_FACT", { source: "dispelFailed", log });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SPELLLOGEXECUTE) {
    // 3.01: the effect records feed the combat log (SPELL_DRAIN, _INTERRUPT, _SUMMON…).
    client.events.emit("COMBAT_FACT", { source: "execute", log: parseExecuteLogDetail(packet.payload) });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ENCHANTMENTLOG) {
    // 3.01: ENCHANT_APPLIED.
    client.events.emit("COMBAT_FACT", { source: "enchant", log: parseEnchantmentLog(packet.payload) });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_MIRRORIMAGE_DATA) {
    const mirror = parseMirrorImageData(packet.payload); // 05.10-A7a-H 6.11б
    // 05.10-A7a-H review: a reply for a unit already gone (despawned, teleported away) is not kept.
    if (client.state.objects.has(mirror.guid)) client.mirrorImages.receive(mirror);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PLAY_SPELL_VISUAL || packet.opcode === OPCODES.SMSG_PLAY_SPELL_IMPACT) {
    const visual = parseSpellVisualKit(packet.payload);
    client.events.emit("SPELL_VISUAL", { ...visual, impact: packet.opcode === OPCODES.SMSG_PLAY_SPELL_IMPACT });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ACTION_BUTTONS) {
    const buttons = parseActionButtons(packet.payload);
    if (buttons.state !== ACTION_BUTTON_STATE_CLEAR || buttons.buttons.length > 0) client.actionButtonsWire = buttons.buttons;
    else client.actionButtonsWire = [];
    // 5.37: this client's view of them (a macro by its slot here), through the page's codec.
    const codec = client.actionButtonCodec;
    client.actionButtons = codec ? client.actionButtonsWire.flatMap((button) => codec.view(button) ?? []) : [...client.actionButtonsWire];
    client.events.emit("ACTION_BUTTONS_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_THREAT_UPDATE || packet.opcode === OPCODES.SMSG_HIGHEST_THREAT_UPDATE) {
    const update = parseThreatUpdate(packet.payload, packet.opcode === OPCODES.SMSG_HIGHEST_THREAT_UPDATE);
    client.threat.apply(update);
    client.events.emit("THREAT_CHANGED", { guid: update.guid });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_THREAT_REMOVE) {
    const removal = parseThreatRemove(packet.payload);
    client.threat.remove(removal);
    client.events.emit("THREAT_CHANGED", { guid: removal.guid });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_THREAT_CLEAR) {
    const guid = parseThreatClear(packet.payload);
    client.threat.clear(guid);
    client.events.emit("THREAT_CHANGED", { guid });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_UPDATE_COMBO_POINTS) {
    const combo = parseComboPoints(packet.payload);
    client.comboPoints = combo.points > 0 ? combo : undefined;
    client.events.emit("COMBO_POINTS_CHANGED", combo);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_RESYNC_RUNES) {
    client.runes = parseResyncRunes(packet.payload);
    client.events.emit("RUNES_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CONVERT_RUNE) {
    const converted = parseConvertRune(packet.payload);
    const rune = client.runes[converted.index];
    if (rune) rune.type = converted.type;
    client.events.emit("RUNES_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ADD_RUNE_POWER) {
    const mask = parseAddRunePower(packet.payload);
    for (let index = 0; index < client.runes.length; index++) {
      if (mask & (1 << index)) client.runes[index]!.readiness = 255;
    }
    client.events.emit("RUNES_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_MODIFY_COOLDOWN) {
    const change = parseModifyCooldown(packet.payload);
    if (client.state.selfGuid !== undefined && change.guid !== client.state.selfGuid) return true;
    const cooldown = client.cooldowns.get(change.spellId);
    if (cooldown !== undefined) {
      const end = cooldown + change.delta;
      if (end <= performance.now()) client.eraseCooldown(change.spellId); // 3.37(б): ModifyCooldown → EraseCooldown
      else {
        client.cooldowns.set(change.spellId, end);
        const snapshot = client.cooldownSnapshots.get(change.spellId);
        if (snapshot) client.cooldownSnapshots.set(change.spellId, {
          startedAt: snapshot.startedAt,
          duration: Math.max(0, end - snapshot.startedAt),
          endsAt: end,
        });
      }
    }
    client.onCooldownsChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ITEM_COOLDOWN) {
    const cooldown = parseItemCooldown(packet.payload);
    // Player::ApplyEquipCooldown is the sole sender in this core. It adds a fixed 30-second
    // cooldown before sending the guid+spell packet; the packet itself has no duration field.
    const now = performance.now();
    const marker = now + ITEM_EQUIP_COOLDOWN_MS;
    if ((client.itemCooldowns.get(cooldown.spellId) ?? 0) < marker) {
      client.itemCooldowns.set(cooldown.spellId, marker);
      client.events.emit("ITEM_COOLDOWN_STARTED", { spellId: cooldown.spellId, itemGuid: cooldown.itemGuid });
      client.onCooldownsChanged?.();
    }
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CLEAR_TARGET) {
    // The guid in it is the *caster's*, not this player's: `Spell::EffectForceDeselect` writes
    // `unitCaster->GetGUID()` (`SpellEffects.cpp:4314-4317`) and sends it to everyone hostile to
    // that caster. Compared against `selfGuid` the branch could never fire for anybody — a
    // player never receives a packet naming themselves through a hostile deliverer — so
    // SPELL_EFFECT_FORCE_DESELECT did nothing here at all.
    const guid = parseClearTarget(packet.payload);
    // L2 1.10: Wow.exe 0x756800 case 0x3bf lets go through 0x5241b0, not SetTarget(0): the
    // dropped unit does not become the last target.
    const lastTarget = client.targetHistory.lastTarget; // L2 1.10
    if (guid === client.targetGuid) client.selectTarget(undefined);
    client.targetHistory.lastTarget = lastTarget; // L2 1.10
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_BREAK_TARGET) {
    // The other half of the same effect, sent three lines earlier (`SpellEffects.cpp:4308-4311`)
    // with the same caster guid, packed rather than full. It was parsed and thrown away, so the
    // *focus* survived a fear or a vanish that took the selection with it. The focus lives in
    // the interface and not in here, hence the announcement.
    //
    // The focus and nothing else, which is what the core's own two comments call this pair:
    // «clear focus» over this packet (`SpellEffects.cpp:4307`) and «and selection» over its
    // sibling (`:4313`). The split is not bookkeeping, because this one has a second sender.
    // `Unit::SendClearTarget` (`Unit.cpp:13413-13418`) broadcasts it with `SendMessageToSet` to
    // everyone in sight rather than to everyone hostile, and `Vehicle.cpp:933` calls it on the
    // passenger every time somebody boards a controllable seat. Dropping the selection here
    // would deselect that passenger for every bystander who had them selected, and put a
    // `CMSG_SET_SELECTION 0` on the wire for each of them. Nothing is lost by leaving it alone:
    // a fear sends `SMSG_CLEAR_TARGET` with the same guid three lines later, and that branch
    // above drops the selection.
    const broken = parseBreakTarget(packet.payload); // L2 1.10
    // L2 1.10: 0x526530 case 0x152 → 0x524350 — the caster leaves the target history too.
    client.targetHistory.unitLeft(broken, client);
    client.events.emit("TARGET_BROKEN", { guid: broken }); // L2 1.10: was parseBreakTarget(packet.payload) inline
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_AI_REACTION) {
    client.events.emit("AI_REACTION", parseAiReaction(packet.payload));
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PARTYKILLLOG) {
    client.events.emit("PARTY_KILL", parsePartyKill(packet.payload));
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_FEIGN_DEATH_RESISTED) {
    parseFeignDeathResisted(packet.payload);
    return client.ignorePacket(packet);
  }
  if (packet.opcode === OPCODES.SMSG_DISMOUNT) {
    // Announced rather than dropped. The state behind it arrives anyway as MOUNTDISPLAYID going
    // to zero, but only this packet says *when*, and a ride that ends has a sound and a camera
    // to go with it. Its sibling `SMSG_MOVE_SET_COLLISION_HGT` is sent in the same breath by
    // `Unit::Dismount` (`Unit.cpp:8750-8756`) and is handled elsewhere.
    client.events.emit("UNIT_DISMOUNTED", { guid: parseDismount(packet.payload) });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_MOUNTSPECIAL_ANIM) {
    // Broadcast to everyone in sight (`MovementHandler.cpp:603-609`) with `self == false`, so
    // the guid is never this player: `MessageDistDeliverer::SendPacket` (`GridNotifiers.h:147-149`)
    // refuses the source. Nothing in the update fields carries the trick either.
    client.events.emit("MOUNT_SPECIAL", { guid: parseMountSpecial(packet.payload) });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SET_PROJECTILE_POSITION) {
    const position = parseProjectilePosition(packet.payload);
    client.projectiles.set(position.casterGuid, {
      castCount: position.castCount, x: position.x, y: position.y, z: position.z,
    });
    client.events.emit("PROJECTILE_MOVED", position);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_POWER_UPDATE) {
    // The same number the update fields carry, sent early. Writing it into the object keeps the
    // one reader — a panel asks the unit for its power and does not care which packet moved it.
    const update = parsePowerUpdate(packet.payload);
    if (update.powerType < 7) client.state.setField(update.guid, UPDATE_FIELDS.UNIT_FIELD_POWER1.offset + update.powerType, update.value);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CANCEL_AUTO_REPEAT) {
    // Ranged auto-repeat is a spell container, not the melee swing controlled by `attacking`.
    // Keep that state intact and publish the stop edge for UI/state consumers. The packet's guid
    // is packed (`WorldPackets::Combat::CancelAutoRepeat`).
    const guid = parseCancelAutoRepeat(packet.payload);
    // The server already cancelled the repeat; acknowledge only in local state. 5.05 (12.10): Wow.exe's handler
    // 0x0072d130 (registered at 0x007429a4) runs 0x00807560(0) for the player — the repeat forgotten, no packet —
    // and for any unit clears +0xa38 bit 0x200 and resets the shot's animation (0x0072afe0); it never calls the
    // sheath setter 0x00736d30 (.runtime/re-2026-10-11/glue-1110/a505-3.txt). The CMSG_SET_SHEATHED this sent (the
    // bow put away, then drawn again by the next shot: the flicker on a stun, a Tab, the echo of a cancel) is gone.
    if (guid === client.state.selfGuid) client.stopAutoRepeat(false); // 5.05 (12.10): was (false, true)
    client.rangedRepeat.cancel(guid); // 5.05 (15.11, bow9): 0x0072d130 clears +0xa38 0x200 of the unit it names
    client.events.emit("STOP_AUTOREPEAT_SPELL", { guid });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SET_FLAT_SPELL_MODIFIER || packet.opcode === OPCODES.SMSG_SET_PCT_SPELL_MODIFIER) {
    const modifier = parseSpellModifier(packet.payload);
    const pct = packet.opcode === OPCODES.SMSG_SET_PCT_SPELL_MODIFIER;
    const key = `${modifier.effectIndex}:${modifier.op}:${pct ? "pct" : "flat"}`;
    if (modifier.value === 0) client.spellModifiers.delete(key);
    else client.spellModifiers.set(key, { ...modifier, pct });
    client.events.emit("SPELL_MODIFIERS_CHANGED", {});
    client.onCooldownsChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_TOTEM_CREATED) {
    const totem = parseTotemCreated(packet.payload);
    client.totems.set(totem.slot, { guid: totem.guid, duration: totem.duration, spellId: totem.spellId, startedAt: performance.now() });
    client.events.emit("TOTEM_CREATED", totem);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_MOUNT_RESULT) {
    // Always a refusal: `Spell::SendMountResult` (`Spell.cpp:4391-4406`) returns without writing
    // when the result is `MountResult::Ok`, which is 10 rather than 0 (`SharedDefines.h:3813-3826`).
    client.events.emit("MOUNT_RESULT", { result: parseMountResult(packet.payload) });
    return true;
  }
  return false;
}
