// 13.09 (09.12, lane admission2): moved unchanged out of `WorldRenderer3D#poseDoodads`.

/**
 * P2-02b: whether any of the first `count` posed placements (the rigs actually posed this frame, not every retained
 * one) casts into the cached cascade: a far shadow that moves keeps that cascade on its frame interval. Stops at the
 * first hit, as the loop it came from did.
 */
export function anyPosedFar(
  posed: ReadonlyArray<{ readonly rendered: object }>,
  count: number,
  farAnimated: WeakSet<object>,
): boolean {
  let farPosed = false;
  for (let index = 0; index < count && !farPosed; index++) {
    if (farAnimated.has(posed[index]!.rendered)) farPosed = true;
  }
  return farPosed;
}
