/**
 * 13.12 (12.11, ENV-1): the placements of a footprint's tiles as one list, kept up to date tile by
 * tile.
 *
 * The rule is {@link mergePlacementsFromScratch}: tiles in footprint order, an id stands where it is
 * first listed and carries what the last tile listing it says, unless the list before held an equal
 * placement under that id — then that object stays (22.10, 7.34). The footprint holds 23–27 tiles
 * and about 30 000 placements on the bench route, of which some 30 are listed by more than one tile.
 * Merging all of them again for every tile that came or went was 3 ms of that frame.
 *
 * This class gives the list the rule gives, object for object and in the same order, and spends on a
 * change what the tiles that came or went hold. A tile's placements that no other tile lists are a
 * run of the list as they are; only ids listed by several tiles are settled by the rule. The list is
 * the runs in footprint order, and {@link environmentListSegments} hands them to the renderer's
 * index, which keeps a part per run (`EnvironmentSegmentIndex.ts`).
 */

import type { EnvironmentObject } from "../../gateway/VMapProtocol.js";
import { sameEnvironmentPlacement } from "./EnvironmentPlacementIdentity.js";

type Tile = readonly EnvironmentObject[];

/** An id that more than one tile of the footprint lists. */
class Shared {
  /** The update in which the id entered the list already shared: the list before did not hold it. */
  enteredIn = 0;
  constructor(readonly tiles: Tile[]) {}
}

const SEGMENTS = new WeakMap<readonly EnvironmentObject[], readonly Tile[]>();

/**
 * The runs a merged list is made of, in order and without the empty ones — when the list came from
 * {@link EnvironmentPlacementMerge} tile by tile. A run is never edited: the same array is the same
 * placements.
 */
export function environmentListSegments(list: readonly EnvironmentObject[]): readonly Tile[] | undefined {
  return SEGMENTS.get(list);
}

/** The rule, over every placement of every tile. `previous` is the result for the list before. */
export function mergePlacementsFromScratch(
  sources: readonly Tile[], previous: ReadonlyMap<number, EnvironmentObject> | undefined,
): Map<number, EnvironmentObject> {
  const objects = new Map<number, EnvironmentObject>();
  for (const tile of sources) for (const object of tile) objects.set(object.id, object);
  // 22.10 (7.34): a placement spanning tiles is listed in each under one id with equal fields —
  // Stormwind's city WMO in 16. The last footprint tile used to win, so one landing or leaving
  // handed the renderer another, equal copy; the renderer rebuilds a placement whose object
  // changed, and the whole city vanished for a moment at a fixed line. Keep the object it had.
  if (previous) {
    for (const [id, object] of objects) {
      const before = previous.get(id);
      if (before !== undefined && before !== object && sameEnvironmentPlacement(before, object)) objects.set(id, before);
    }
  }
  return objects;
}

/** The same items in the same order: tile lists of two merges, or the placements of two runs. */
function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return false;
  return true;
}

export class EnvironmentPlacementMerge {
  /** The tile lists the list was last merged from, in footprint order. */
  #sources: readonly Tile[] = [];
  /** The placement the list holds under each id. */
  #placements = new Map<number, EnvironmentObject>();
  /** Which of `#sources` list each id: the one tile, or several. Same keys as `#placements`. */
  #listers = new Map<number, Tile | Shared>();
  /** Each tile's run: the placements it is the first to list, as the list holds them. */
  #segments = new Map<Tile, Tile>();
  #merged: EnvironmentObject[] = [];
  /** A tile that lists an id twice. While one is among the sources the rule is run as it is. */
  readonly #irregular = new WeakMap<Tile, boolean>();
  #irregularHeld = false;
  #fromScratch = 0;
  #byTile = 0;
  #serial = 0;

  /** How many times the list was merged by the rule and how many tile by tile (for tests and probes). */
  get counts(): { fromScratch: number; byTile: number } {
    return { fromScratch: this.#fromScratch, byTile: this.#byTile };
  }

  /** Forget the list: the next one owes nothing to it (another map, or the world left). */
  reset(): void {
    this.#sources = [];
    this.#placements = new Map();
    this.#listers = new Map();
    this.#segments = new Map();
    this.#merged = [];
    this.#irregularHeld = false;
  }

  /**
   * The list for these tile lists, given in footprint order (tiles without placements left out).
   * The same lists in the same order are the same array: a tile that entered the footprint and has
   * not landed, one that landed empty or absent, and an eviction outside the footprint change
   * nothing, and the renderer rebuilds its index and reselects only on a new array.
   */
  update(sources: readonly Tile[]): EnvironmentObject[] {
    const before = this.#sources;
    if (sameItems(sources, before)) return this.#merged;
    const removed = new Set(before);
    const added: Tile[] = [];
    for (const tile of sources) if (!removed.delete(tile)) added.push(tile);
    const kept = sources.length - added.length;
    // Tile by tile pays when most of the list stays; and it needs every id to be listed once a tile.
    if (this.#irregularHeld || added.length + removed.size > kept || added.some((tile) => this.#isIrregular(tile))) {
      return this.#mergeFromScratch(sources);
    }
    this.#byTile++;
    const serial = ++this.#serial;
    const placements = this.#placements;
    const listers = this.#listers;
    const segments = this.#segments;
    /** Ids whose set of listing tiles changed and still has a tile: the rule settles them below. */
    const unsettled = new Set<number>();
    // Arrivals before departures: an id that only moves from a leaving tile to a landing one keeps
    // its entry, and with it the object the list before held.
    for (const tile of added) {
      let shared = 0;
      for (const object of tile) {
        const id = object.id;
        const lister = listers.get(id);
        if (lister === undefined) {
          listers.set(id, tile);
          placements.set(id, object);
          continue;
        }
        shared++;
        if (lister instanceof Shared) lister.tiles.push(tile);
        else {
          const several = new Shared([lister, tile]);
          // Its other tile landed in this very update: what `placements` holds for the id is that
          // tile's copy, not an object of the list before, and has no claim to stay.
          if (added.includes(lister)) several.enteredIn = serial;
          listers.set(id, several);
        }
        unsettled.add(id);
      }
      if (shared === 0) segments.set(tile, tile);
    }
    for (const tile of removed) {
      segments.delete(tile);
      for (const object of tile) {
        const id = object.id;
        const lister = listers.get(id);
        if (lister === tile) {
          listers.delete(id);
          placements.delete(id);
          unsettled.delete(id);
        } else if (lister instanceof Shared) {
          const at = lister.tiles.indexOf(tile);
          if (at >= 0) lister.tiles.splice(at, 1);
          if (lister.tiles.length === 1) listers.set(id, lister.tiles[0]!);
          unsettled.add(id);
        }
      }
    }
    const order = new Map<Tile, number>();
    for (let index = 0; index < sources.length; index++) order.set(sources[index]!, index);
    if (unsettled.size > 0) {
      const touched = new Set<Tile>();
      // A few ids are found by walking their tile; many (tiles that repeat each other) by a table a tile.
      const tables = unsettled.size > 32 ? new Map<Tile, Map<number, EnvironmentObject>>() : undefined;
      const copyIn = (tile: Tile, id: number): EnvironmentObject => {
        if (!tables) return tile.find((object) => object.id === id)!;
        let table = tables.get(tile);
        if (!table) {
          table = new Map();
          for (const object of tile) table.set(object.id, object);
          tables.set(tile, table);
        }
        return table.get(id)!;
      };
      for (const id of unsettled) {
        const lister = listers.get(id);
        if (lister === undefined) continue;
        let last: Tile;
        if (lister instanceof Shared) {
          last = lister.tiles[0]!;
          for (const tile of lister.tiles) {
            touched.add(tile);
            if (order.get(tile)! > order.get(last)!) last = tile;
          }
        } else {
          last = lister;
          touched.add(lister);
        }
        const copy = copyIn(last, id);
        const held = lister instanceof Shared && lister.enteredIn === serial ? undefined : placements.get(id);
        placements.set(id, held !== undefined && held !== copy && sameEnvironmentPlacement(held, copy) ? held : copy);
      }
      // A tile that lists such an id may gain or lose it as a first lister, or hold another object
      // for it. Most do neither — the building's first tile is still its first — and keep the array
      // their run was: the renderer's index knows a run by its array.
      for (const tile of touched) {
        const run = this.#segmentOf(tile, order);
        const was = segments.get(tile);
        if (was === undefined || !sameItems(was, run)) segments.set(tile, run);
      }
    }
    return this.#publish(sources, order);
  }

  #mergeFromScratch(sources: readonly Tile[]): EnvironmentObject[] {
    this.#fromScratch++;
    this.#placements = mergePlacementsFromScratch(sources, this.#placements);
    const listers = new Map<number, Tile | Shared>();
    let irregular = false;
    for (const tile of sources) {
      if (this.#isIrregular(tile)) irregular = true;
      for (const object of tile) {
        const lister = listers.get(object.id);
        if (lister === undefined) listers.set(object.id, tile);
        else if (lister instanceof Shared) {
          if (!lister.tiles.includes(tile)) lister.tiles.push(tile);
        } else if (lister !== tile) listers.set(object.id, new Shared([lister, tile]));
      }
    }
    this.#listers = listers;
    this.#segments = new Map();
    this.#irregularHeld = irregular;
    if (irregular) {
      // No runs to speak of: the list is the rule's, and the renderer indexes it whole.
      this.#sources = sources.slice();
      this.#merged = [...this.#placements.values()];
      return this.#merged;
    }
    const order = new Map<Tile, number>();
    for (let index = 0; index < sources.length; index++) order.set(sources[index]!, index);
    return this.#publish(sources, order);
  }

  /** The runs of `sources` in order as one new array, registered with its runs. */
  #publish(sources: readonly Tile[], order: ReadonlyMap<Tile, number>): EnvironmentObject[] {
    const segments = this.#segments;
    const runs: Tile[] = [];
    // `push`, not a sized array: the list stays a packed array, as the spread of a Map's values was.
    const merged: EnvironmentObject[] = [];
    for (const tile of sources) {
      let run = segments.get(tile);
      if (run === undefined) {
        run = this.#segmentOf(tile, order);
        segments.set(tile, run);
      }
      if (run.length === 0) continue;
      runs.push(run);
      for (let index = 0; index < run.length; index++) merged.push(run[index]!);
    }
    this.#sources = sources.slice();
    this.#merged = merged;
    SEGMENTS.set(merged, runs);
    return merged;
  }

  /**
   * The tile's run: the placements it is the first tile to list, as the list holds them. The tile's
   * own array when that is every placement of it, unchanged.
   */
  #segmentOf(tile: Tile, order: ReadonlyMap<Tile, number>): Tile {
    const placements = this.#placements;
    const listers = this.#listers;
    const position = order.get(tile)!;
    let run: EnvironmentObject[] | undefined;
    for (let index = 0; index < tile.length; index++) {
      const object = tile[index]!;
      const lister = listers.get(object.id);
      let first = lister === tile;
      if (!first && lister instanceof Shared) {
        first = true;
        for (const other of lister.tiles) {
          if (order.get(other)! < position) {
            first = false;
            break;
          }
        }
      }
      const held = first ? placements.get(object.id) : undefined;
      if (held === object && run === undefined) continue;
      run ??= tile.slice(0, index);
      if (held !== undefined) run.push(held);
    }
    return run ?? tile;
  }

  #isIrregular(tile: Tile): boolean {
    let irregular = this.#irregular.get(tile);
    if (irregular === undefined) {
      irregular = false;
      const seen = new Set<number>();
      for (const object of tile) {
        if (seen.has(object.id)) {
          irregular = true;
          break;
        }
        seen.add(object.id);
      }
      this.#irregular.set(tile, irregular);
    }
    return irregular;
  }
}
