/**
 * 13.12 (12.11, ENV-1): the renderer's environment index over a list that came in runs.
 *
 * `EnvironmentClient.objectsAround` hands over one list of some 30 000 placements, and a new one
 * whenever a tile lands or leaves the footprint. {@link EnvironmentGridIndex} over the whole list
 * was built anew each time: 3 ms of that frame, and its first query 2 ms more. The list is a
 * concatenation of runs, one a tile (`EnvironmentPlacementMerge.ts`), and all but the tile that
 * came or went are the arrays they were. So this index keeps a grid index a run, remembered by the
 * run's array, and builds only the ones it has not met.
 *
 * The answers are those of one grid index over the whole list — the same pool in the same order,
 * the same visit counts, the same frozen result while the query's cell rectangle holds:
 *
 * - a placement's cells and whether it sits in the fallback list depend on the placement alone,
 *   except for the cap on entries, which counts along the list. {@link EnvironmentSegmentIndex.over}
 *   answers only while the parts together stay a whole placement's cells under that cap; then
 *   neither they nor the whole index can have reached it;
 * - the pool is every placement of the rectangle's cells and the fallback list in list order, which
 *   is each part's pool in its own order, part after part;
 * - the cells visited are the rectangle's, and the entries visited add up over the parts.
 */

import type { EnvironmentObject } from "../../gateway/VMapProtocol.js";
import { EnvironmentGridIndex, environmentQueryCells } from "./EnvironmentGridIndex.js";
import { environmentPoolParts, noteEnvironmentPoolParts, type EnvironmentPoolPart } from "./EnvironmentPoolParts.js";
import {
  ENVIRONMENT_SPATIAL_CELL_SIZE, ENVIRONMENT_SPATIAL_MAX_CELLS_PER_OBJECT, ENVIRONMENT_SPATIAL_MAX_INDEX_ENTRIES,
  type CachedEnvironmentSpatialQuery, type CellCoverage,
} from "./EnvironmentSpatialIndex.js";

/** What the renderer asks of its environment index. */
export interface EnvironmentPoolIndex {
  queryCached(x: number, y: number, range: number): CachedEnvironmentSpatialQuery;
}

/** The grid index of each run a renderer has met, for as long as the run's array lives. */
export type EnvironmentSegmentParts = WeakMap<readonly EnvironmentObject[], EnvironmentGridIndex>;

export class EnvironmentSegmentIndex implements EnvironmentPoolIndex {
  readonly #parts: readonly EnvironmentGridIndex[];
  #lastQuery: { cells: CellCoverage; result: CachedEnvironmentSpatialQuery } | undefined;

  private constructor(parts: readonly EnvironmentGridIndex[]) {
    this.#parts = parts;
  }

  /**
   * The index over `segments` in order, taking each run's part from `parts` and adding the ones
   * that are new. Undefined when the runs hold so many cell entries that one index over the whole
   * list could reach its cap: the caller builds that index.
   */
  static over(
    segments: readonly (readonly EnvironmentObject[])[], parts: EnvironmentSegmentParts,
  ): EnvironmentSegmentIndex | undefined {
    const list: EnvironmentGridIndex[] = [];
    let entries = 0;
    for (const segment of segments) {
      let part = parts.get(segment);
      if (!part) {
        part = new EnvironmentGridIndex(segment);
        parts.set(segment, part);
      }
      entries += part.indexedEntryCount;
      list.push(part);
    }
    if (entries > ENVIRONMENT_SPATIAL_MAX_INDEX_ENTRIES - ENVIRONMENT_SPATIAL_MAX_CELLS_PER_OBJECT) return undefined;
    return new EnvironmentSegmentIndex(list);
  }

  queryCached(x: number, y: number, range: number): CachedEnvironmentSpatialQuery {
    const cells = environmentQueryCells(x, y, range, ENVIRONMENT_SPATIAL_CELL_SIZE);
    const previous = this.#lastQuery;
    if (cells && previous && cells.minX === previous.cells.minX && cells.maxX === previous.cells.maxX
      && cells.minY === previous.cells.minY && cells.maxY === previous.cells.maxY) {
      return previous.result;
    }
    // Each part keeps its own answer while the rectangle holds, so a new index over mostly the same
    // runs walks only the cells of the runs that are new.
    const objects: EnvironmentObject[] = [];
    // 13.12 (12.11, ENV-3): the pool is the parts' pools one after another, and so are its parts.
    let shares: EnvironmentPoolPart[] | undefined = [];
    let visitedEntries = 0;
    for (const part of this.#parts) {
      const answer = part.queryCached(x, y, range);
      visitedEntries += answer.visitedEntries;
      const pool = answer.objects;
      for (let index = 0; index < pool.length; index++) objects.push(pool[index]!);
      const share = environmentPoolParts(pool);
      if (share && shares) for (const one of share) shares.push(one);
      else shares = undefined;
    }
    if (shares) noteEnvironmentPoolParts(objects, shares);
    const result = Object.freeze({ objects: Object.freeze(objects), visitedCells: cells ? cells.count : 0, visitedEntries });
    this.#lastQuery = cells ? { cells, result } : undefined;
    return result;
  }
}
