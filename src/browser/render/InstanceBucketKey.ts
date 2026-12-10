/**
 * 13.09 (09.12): the instancing bucket of a placement. A local-light shader has deliberately unwrapped the outdoor
 * world-light hook, so a room-lit placement must never share an InstancedMesh (or its material array) with an
 * outdoor placement of the same model: the light mode is part of the key. Asked once per placement (the renderer
 * caches the answer on the record). Tested in tests/wmo-doodad-tint.
 */
export function instanceBucketKey(instanceKey: string | undefined, localLight: unknown): string {
  return `${instanceKey}\0${localLight ? "local" : "world"}`;
}
