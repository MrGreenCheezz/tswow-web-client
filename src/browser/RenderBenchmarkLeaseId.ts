/**
 * 09.12 (13.09): whether the formal render benchmark's next lease id can no longer be handed out — not a safe
 * integer, or at the largest one, past which `++` stops counting. Moved out of RenderBenchmarkExclusiveLease.ts
 * unchanged, so tests/render-benchmark-exclusive-lease.test.mjs checks the rule on values instead of its text.
 */
export function formalRenderBenchmarkLeaseIdExhausted(next: number): boolean {
  return !Number.isSafeInteger(next)
    || next >= Number.MAX_SAFE_INTEGER;
}
