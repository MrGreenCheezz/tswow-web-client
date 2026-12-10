/**
 * `EndBoundTradeable(kind)` — the stock END_BOUND_TRADEABLE popup's accept (StaticPopup.lua:2396-2402)
 * — and the pending-spell events (plan items 2.05 and 3.22, lane L1; game/BoundTradeable.ts has the
 * question's rule).
 *
 * Wow.exe 12340 `EndBoundTradeable` (0x005233d0): the kind is compared without case and in full
 * (0x0076e780 → `_strnicmp`) with "itemenchant" — 0x005210d0 again for the item the question named,
 * answered, as `BindEnchant` does — then "gem" (0x00a02ba4) — 0x005c4ff0, AcceptSockets — then
 * "spellenchant" — 0x0080da40 with the spell 0x0080c790 stored, when one is stored. 05.10-2.05: the
 * SPELL_ATTR0_TARGET_MAINHAND_ITEM weapon pick (game/MainHandEnchant.ts) stores it and raises the
 * question; with nothing stored that answer does nothing, as in the client.
 */

import type { FrameXmlWorldSeam } from "../runtime/FrameXmlWorldSeam.js";
import { END_BOUND_TRADEABLE_GEM, END_BOUND_TRADEABLE_ITEM_ENCHANT, END_BOUND_TRADEABLE_SPELL_ENCHANT } from "../../game/BoundTradeable.js";
import { answerSpellEnchant } from "../../game/MainHandEnchant.js"; // 05.10-2.05

/** The kind as 0x005233d0 reads it: a Lua string or number, lower-cased for the case-blind compare. */
function kindOf(value: unknown): string | undefined {
  if (typeof value === "string") return value.toLowerCase();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

/** `EndBoundTradeable(kind)`. */
export function frameXmlEndBoundTradeable(
  seam: Pick<FrameXmlWorldSeam, "bindEnchant" | "socket">, value: unknown,
): void {
  const kind = kindOf(value);
  if (kind === END_BOUND_TRADEABLE_ITEM_ENCHANT) seam.bindEnchant?.();
  else if (kind === END_BOUND_TRADEABLE_GEM) seam.socket?.accept();
  else if (kind === END_BOUND_TRADEABLE_SPELL_ENCHANT) answerSpellEnchant(); // 05.10-2.05
}

/** What 0x0053b480 raises, in its order: 0x005a7cb0's ACTIONBAR_UPDATE_STATE, then CURRENT_SPELL_CAST_CHANGED. */
export const FRAMEXML_PENDING_SPELL_EVENTS = Object.freeze(["ACTIONBAR_UPDATE_STATE", "CURRENT_SPELL_CAST_CHANGED"] as const);

interface PendingSpellPump {
  fire(event: string, ...args: readonly unknown[]): number;
}

/** A cursor that can say when it goes up (true) and down; returns the unsubscribe. */
export type FrameXmlPendingSpellSource = (observer: (armed: boolean) => void) => () => void;

/**
 * Wow.exe raises 0x0053b480 whenever the one pending spell (`DAT_00d3f4e4`) changes: armed for a target
 * (0x0080cce0), sent with the target filled (0x0080ac90 → 0x00805330) and dropped (SpellStopTargeting
 * 0x00809e30 → 0x00806200 → 0x008054f0). Stock UIParent hides BIND_ENCHANT, REPLACE_ENCHANT,
 * TRADE_REPLACE_ENCHANT, END_REFUND and END_BOUND_TRADEABLE on it (UIParent.lua:773-779), SpellBookFrame
 * repaints its selection (SpellBookFrame.lua:299). Each source is one of this client's pending-spell
 * cursors (the item-target cursor, the stock TradeSkillFrame enchant); every edge raises the pair once.
 */
export function frameXmlObservePendingSpells(
  pump: () => PendingSpellPump | undefined, sources: readonly FrameXmlPendingSpellSource[],
): () => void {
  const stops = sources.map((source) => source((armed) => {
    // 2.05 (13.10): a drop that is the send's own (the request raised the pair this turn) raises nothing more.
    if (!armed && !frameXmlPendingSpellEdge("drop")) return;
    const target = pump();
    if (!target) return;
    for (const event of FRAMEXML_PENDING_SPELL_EVENTS) target.fire(event);
  }));
  return () => { for (const stop of stops) stop(); };
}

/**
 * 2.05 (13.10): Wow.exe's request builder 0x0080ac90 clears the pending spell (`DAT_00d3f4e4 = 0`, no event) and
 * raises one 0x0053b480 (→ 0x00805330) for the send. Here a cursor's drop and the request (SPELL_CAST_SENT,
 * FrameXmlOwnCastChanges.ts) are two edges, in either order — the item cursor sends and then goes down, the reticle
 * goes down and then sends — so within one synchronous turn the second of the two raises nothing. Answers whether
 * this edge raises the pair.
 */
let dropThisTurn = false;
let sentThisTurn = false;
let resetQueued = false;

export function frameXmlPendingSpellEdge(kind: "drop" | "sent"): boolean {
  if (!resetQueued) {
    resetQueued = true;
    queueMicrotask(() => { dropThisTurn = false; sentThisTurn = false; resetQueued = false; });
  }
  if (kind === "drop") {
    if (sentThisTurn) { sentThisTurn = false; return false; }
    dropThisTurn = true;
    return true;
  }
  if (dropThisTurn) { dropThisTurn = false; return false; }
  sentThisTurn = true;
  return true;
}
