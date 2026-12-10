import { lightingClassicLook } from "../lighting/LightingQuality.js";

/**
 * 13.09 (09.12): the cinematic profile the renderer applies. Lighting quality 0 is the faithful 3.3.5a frame and
 * the comparison level (3) the same classic frame with shadows, so both override every cinematic leaf the account
 * asked for; the request itself is kept and comes back with quality 1 or 2. Tested in tests/cinematic-post.
 */
export function cinematicProfileFor<T>(quality: number, requested: T | undefined): T | undefined {
  return lightingClassicLook(quality) ? undefined : requested;
}
