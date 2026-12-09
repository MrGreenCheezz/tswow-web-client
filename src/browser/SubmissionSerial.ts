// 13.09 (09.12, lane admission2): moved unchanged out of `WorldRenderer3D#drawFrame`.

/**
 * Whether the lifetime world submission serial can no longer be advanced: it is not a safe integer, or the next one
 * would not be. The frame then throws rather than hand out a receipt whose serial repeats or rounds.
 */
export function submissionSerialExhausted(serial: number): boolean {
  return !Number.isSafeInteger(serial)
    || serial >= Number.MAX_SAFE_INTEGER;
}
