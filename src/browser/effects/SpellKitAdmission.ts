// 13.09 (09.12, lane admission): the renderer's rule for one member of a composite spell kit (cast, missile, impact),
// moved out of `#updateEffects` unchanged so a test can ask it. A phase that the root/range admission rejected shows
// nothing; a phase with emitters shows only when the effect budget selected it; a mesh-only phase needs no slot.

/**
 * Whether a phase of a spell kit is admitted this frame: not rejected by root/range admission, and — when any of its
 * members has emitters — selected by the effect budget. Every member of the phase (hammer mesh and particles alike)
 * takes this one answer, so a kit is never drawn by halves. The lookups are the renderer's own, in its order and with
 * its short-circuits: `rejected` always, `selected` only for an unrejected phase with emitters.
 */
export function spellKitPhaseAdmitted(
  groupKey: string,
  hasEmitters: boolean,
  selected: ReadonlySet<string>,
  rejected: ReadonlySet<string>,
): boolean {
  return !rejected.has(groupKey) && (!hasEmitters || selected.has(groupKey));
}
