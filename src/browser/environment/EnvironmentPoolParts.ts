/**
 * 13.12 (12.11, ENV-3): what an index's pool is made of.
 *
 * An environment index answers a query with a pool: an array of placements in list order. The
 * ranking that reads the pool (`EnvironmentRankTable.ts`) keeps a table of numbers per list the
 * index was built over, so it needs to know which entries of which list the pool holds. The index
 * says so here, by the pool's own array — its answer keeps the shape the reference index gives.
 */

import type { EnvironmentObject } from "../../gateway/VMapProtocol.js";

/** One list's share of a pool, in pool order: `run[ordinals[k]]`, or the whole of `run` without `ordinals`. */
export interface EnvironmentPoolPart {
  /** The list an index was built over: the same array for as long as that index lives. */
  readonly run: readonly EnvironmentObject[];
  /** Ascending positions in `run`; undefined when the pool holds all of it. */
  readonly ordinals: Int32Array | undefined;
}

const PARTS = new WeakMap<readonly EnvironmentObject[], readonly EnvironmentPoolPart[]>();

/** The parts of a pool an index answered with, in pool order; undefined for any other array. */
export function environmentPoolParts(pool: readonly EnvironmentObject[]): readonly EnvironmentPoolPart[] | undefined {
  return PARTS.get(pool);
}

/** An index's own word about a pool it is handing out. */
export function noteEnvironmentPoolParts(pool: readonly EnvironmentObject[], parts: readonly EnvironmentPoolPart[]): void {
  PARTS.set(pool, parts);
}
