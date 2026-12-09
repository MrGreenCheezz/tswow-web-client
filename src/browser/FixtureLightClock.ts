/**
 * 13.09 (09.12): the clock a fixture's light tracks are sampled on, in milliseconds. 15.11 (7.50): an environment
 * doodad's light runs on the frame clock its shared batch materials are drawn on (`#updateBatchColours(now)`), not its
 * mixer's (which runs only while posed), so the light follows the glow card on screen and an unbuilt placement's
 * stand-in samples the same moment (LightTemplateMotion.ts); a posed game object keeps its mixer's.
 * Tested in tests/prelit-lights.
 */
export function fixtureLightClockMs(
  skinned: { readonly mixer: { readonly time: number } } | undefined,
  environmentDoodad: boolean,
  now: number,
): number {
  return skinned && !environmentDoodad ? skinned.mixer.time * 1000 : now;
}
