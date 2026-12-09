// 13.09 (09.12, lane admission): two cadences of the renderer's environment pass, moved out of `WorldRenderer3D.ts`
// unchanged so a test can ask them: how often the hidden warm residents are capped, and how often the warm sweep
// scans the resident band for models to prefetch. Both count submitted frames (`#submissionSerial`).

/**
 * Warm-cap enforcement cadence, in submitted frames (~0.5 s at 60 fps). Eviction is invisible
 * (warm residents are hidden), so it does not need to run on the frame the overflow appears.
 */
export const WARM_PRUNE_INTERVAL_FRAMES = 30;

/** Whether the warm cap is enforced this frame: at most once every {@link WARM_PRUNE_INTERVAL_FRAMES}. */
export function warmPruneDue(serial: number, prunedAt: number): boolean {
  return serial - prunedAt >= WARM_PRUNE_INTERVAL_FRAMES;
}

/** Whether the warm prefetch sweep scans this frame: every fourth submitted frame (its cursor persists). */
export function prefetchScanDue(serial: number): boolean {
  return (serial & 3) === 0;
}
