/**
 * Cooldowns of the player and of the pet: a cooldown sent by the server, the event that starts a held one, and a
 * cooldown cleared.
 *
 * One of `WorldClient`'s packet handlers, of those asked first (`#handleUtilityPacket` there): a handler answers
 * `true` when the packet is its own, and a packet taken here skips the end of `#dispatch`. The state it fills and the
 * commands that ask for these packets are in `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import { parseClearCooldown, parseCooldownEvent, parseSpellCooldown } from "./SpellProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleCooldowns(client: WorldClient, packet: WorldPacket): boolean {
  // The pet's cooldowns arrive on these same three opcodes, carrying the pet's guid rather than
  // the player's — `SpellHistory` writes `_owner->GetGUID()` and sends it to the owner's session.
  // Letting only the player's guid through, as this used to, discarded every one of them, and a
  // pet bar whose sweep never moves is the visible result.
  if (packet.opcode === OPCODES.SMSG_SPELL_COOLDOWN) {
    const update = parseSpellCooldown(packet.payload);
    const pet = isPetCooldown(client, update.guid);
    if (pet || client.state.selfGuid === undefined || update.guid === client.state.selfGuid) {
      const target = pet ? client.petCooldowns : client.cooldowns;
      for (const cooldown of update.cooldowns) {
        if (pet) {
          if (cooldown.duration > 0) target.set(cooldown.spellId, performance.now() + cooldown.duration);
          else target.delete(cooldown.spellId);
          continue;
        }
        // A duration-bearing packet is the server's complete answer. It also settles a pending
        // local request, so a rejected cast can never leave the book's speculative timer behind.
        client.markPendingCooldownAuthoritative(cooldown.spellId);
        // 3.39: no category part — Wow.exe 0x00806dd0 files one only for a duration of 0 (the row's).
        if (cooldown.duration > 0) client.applyCooldown(cooldown.spellId, cooldown.duration, "server", true);
        else client.clearCooldown(cooldown.spellId);
      }
      if (pet) client.events.emit("PET_COOLDOWNS_CHANGED", {});
      else client.onCooldownsChanged?.();
    }
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_COOLDOWN_EVENT) {
    const event = parseCooldownEvent(packet.payload);
    // This opcode *starts* a cooldown — the core's own comment above it says "send activate
    // cooldown timer" — so it is announced rather than applied: the duration is not on the wire
    // and comes from the spell's own DBC row, exactly as the player's branch below does it.
    if (isPetCooldown(client, event.guid)) {
      client.events.emit("PET_COOLDOWN_STARTED", { spellId: event.spellId });
    } else if (client.state.selfGuid === undefined || event.guid === client.state.selfGuid) {
      // The aura that held this cooldown is gone and the server is starting the real timer
      // (SpellHistory::SendCooldownEvent). Let go of the hold first: it is not a running timer,
      // so the duplicate check below must not see it. The buttons hear of it once: from the
      // timer below when one starts (`applyCooldown`), otherwise from here.
      const released = client.cooldownHolds.delete(event.spellId);
      // 3.39: the parts this client's GO held (Wow.exe 0x00802970: a held entry's recovery and category part
      // start at the event, with the numbers its GO filed — an item's own for an item cast).
      const held = client.holdParts.get(event.spellId);
      client.holdParts.delete(event.spellId);
      const endBefore = client.cooldowns.get(event.spellId);
      // A duplicate event can arrive after GO (or while the pending request is still waiting
      // for GO). Once an authoritative timer is live, do not move its end forward by packet
      // latency; CLEAR_COOLDOWN/SPELL_COOLDOWN are the explicit ways to replace that state.
      if ((endBefore ?? 0) > performance.now()) {
        client.locallyStartedCooldowns.delete(event.spellId);
        if (released) client.onCooldownsChanged?.();
        return true;
      }
      const pending = client.latestPendingCast(event.spellId);
      // If GO already armed the known local duration, this packet is its confirmation. Do not
      // restart the timer a few milliseconds later and make every cast last packet-latency longer.
      const locallyStarted = client.locallyStartedCooldowns.get(event.spellId);
      let shared = false; // 3.39
      if (locallyStarted !== undefined && locallyStarted > performance.now()) {
        client.locallyStartedCooldowns.delete(event.spellId);
      } else {
        // 3.39: the timer starts here, and with it the category part the realm files with it
        // (SendCooldownEvent → StartCooldown → AddCooldown, SpellHistory.cpp:390-406) — before the own
        // timer, so its notice already finds the category.
        const now = performance.now();
        const parts = held ?? client.cooldownParts(event.spellId);
        shared = parts !== undefined && client.startCategoryCooldown(event.spellId, parts, now);
        if (held !== undefined) {
          if (pending) pending.cooldownAuthoritative = true;
          client.applyCooldown(event.spellId, Math.max(held.recovery, held.categoryDuration), "server", false, now);
        } else if (pending?.cooldownDuration !== undefined) {
          pending.cooldownAuthoritative = true;
          client.applyCooldown(event.spellId, pending.cooldownDuration, "server");
        } else {
          // Keep the request pending for the exact START/GO, but prevent a later GO from
          // falling back to a speculative duration if the callback has no metadata.
          if (pending) pending.cooldownAuthoritative = true;
          client.handlingServerCooldownEvent = true;
          try {
            client.onCooldownEvent?.(event.spellId);
          } finally {
            client.handlingServerCooldownEvent = false;
          }
        }
      }
      if ((released || shared) && client.cooldowns.get(event.spellId) === endBefore) client.onCooldownsChanged?.();
    }
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CLEAR_COOLDOWN) {
    const cleared = parseClearCooldown(packet.payload);
    if (isPetCooldown(client, cleared.guid)) {
      client.petCooldowns.delete(cleared.spellId);
      client.events.emit("PET_COOLDOWNS_CHANGED", {});
    } else if (client.state.selfGuid === undefined || cleared.guid === client.state.selfGuid) {
      client.cooldownHolds.delete(cleared.spellId);
      client.holdParts.delete(cleared.spellId); // 3.39: 0x00802970 removes every entry of the spell, a held one too
      client.eraseCooldown(cleared.spellId); // 3.37(б)
      client.onCooldownsChanged?.();
    }
    return true;
  }
  return false;
}

/**
 * Whether a cooldown packet is about the pet rather than the player. Both arrive on the same
 * three opcodes and are told apart only by the guid inside, which is the pet's own — so a filter
 * that only lets the player's guid through drops every pet cooldown there is.
 */
function isPetCooldown(client: WorldClient, guid: bigint): boolean {
  return client.isOwnPet(guid);
}
