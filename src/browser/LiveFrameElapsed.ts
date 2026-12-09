// 13.09 (09.12, lane residency): moved out of WorldRenderer3D.ts `#drawFrame` unchanged.

/**
 * A live frame's step in seconds, from the wall clock `now` and the last frame's `last` (both ms). Animation mixers
 * advance by real time, clamped so a backgrounded tab does not jump; a clock that went back steps by nothing.
 * A supplied (replay) frame time does not come here: its step is taken as given.
 */
export function liveFrameElapsed(now: number, last: number): number {
  return Math.min(0.1, Math.max(0, (now - last) / 1000));
}
