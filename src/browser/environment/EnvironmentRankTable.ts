/**
 * 13.12 (12.11, ENV-3): the environment ranking over tables of numbers.
 *
 * Every four yards of walking, and whenever a tile lands or leaves, the renderer ranks the pool
 * its index answered with: some 26 000 placements, of which under 2 000 come out as residents. The
 * plain pass (`environmentRankInRange`) asks each placement for its distance and its leash through
 * the placement objects — 2.3 ms on the bench's route, most of it for placements whose leash is the
 * same number every time.
 *
 * Here each list an index was built over gets a table once: where each placement stands (its point
 * or its box), and its leash when nothing but the placement and the settings decides it. A pass
 * then reads the tables in pool order and touches a placement object only for a resident.
 *
 * The answer is the plain pass's, record for record:
 *
 * - the distance is `placementDistance`'s own arithmetic on the same doubles;
 * - a `fixed` leash is the number `environmentDrawRange` gives for that placement under those
 *   settings, whatever else changes; the tables are rebuilt when the settings differ;
 * - a `live` leash depends on what has been built since (a model's box, a room's doodads), so it is
 *   asked for each time; the table only holds a ceiling it never exceeds, to turn away the
 *   placements that are too far under any answer;
 * - an `interior` leash is one number for all while no room binds its doodads, and live otherwise;
 * - most of a pool is far past its leash, and for those the exact distance (two divisions and a
 *   root) is not taken: the squares are compared first, with a margin a million times wider than
 *   the two formulas can differ by, so only a placement that is certainly outside is turned away.
 *
 * Placements are immutable snapshots (a tile reload hands over new objects), which is what lets a
 * table outlive the pass that built it.
 */

import type { EnvironmentObject } from "../../gateway/VMapProtocol.js";
import type { RankedEnvironmentObject } from "../render/WorldRenderer3D.js";
import { hypot2 } from "../terrain/GroundCover.js";
import { ENVIRONMENT_RESIDENT_HYSTERESIS } from "../terrain/Terrain.js";
import type { EnvironmentPoolPart } from "./EnvironmentPoolParts.js";

/** The leash is read off the placement and the settings alone. */
export const ENVIRONMENT_LEASH_FIXED = 0;
/** A map object's own doodad: one leash for all, or the rooms' word while rooms bind their doodads. */
export const ENVIRONMENT_LEASH_INTERIOR = 1;
/** The leash follows what has been built since; it never exceeds the rule's ceiling. */
export const ENVIRONMENT_LEASH_LIVE = 2;
export type EnvironmentLeashClass =
  typeof ENVIRONMENT_LEASH_FIXED | typeof ENVIRONMENT_LEASH_INTERIOR | typeof ENVIRONMENT_LEASH_LIVE;

/** How the renderer leashes placements under its current settings. */
export interface EnvironmentLeashRule {
  readonly detail: number;
  readonly shellRange: number;
  readonly faithful: boolean;
  readonly viewSlack: boolean;
  /** Every `interior` placement's leash while nothing binds a room's doodads; undefined while something does. */
  readonly interiorLeash: number | undefined;
  classOf(object: EnvironmentObject): EnvironmentLeashClass;
  /** The placement's leash as of now, whatever its class. */
  leashOf(object: EnvironmentObject): number;
  /** For a `live` placement: a distance its leash never exceeds. */
  ceilingOf(object: EnvironmentObject): number;
  /** How far past its leash the placement stays a candidate. */
  slackOf(object: EnvironmentObject): number;
}

const BOUNDED = 1;

/**
 * What the squared distance of a resident never exceeds: the resident edge of `leash`, squared,
 * and a part in a thousand million more. `hypot2` and the plain sum of squares agree to a few
 * parts in 10^16, so a placement whose squares exceed this is outside by either formula; an
 * infinite or undefined edge gives a limit nothing exceeds, and the exact test decides.
 */
function residentLimit(leash: number): number {
  const edge = leash + ENVIRONMENT_RESIDENT_HYSTERESIS;
  return edge * edge * (1 + 1e-9);
}

interface RankTable {
  readonly detail: number;
  readonly shellRange: number;
  readonly faithful: boolean;
  readonly viewSlack: boolean;
  /** Four a placement: its point (x, y) or its box (minX, maxX, minY, maxY). */
  readonly place: Float64Array;
  /** The leash of a `fixed` placement, the ceiling of a `live` one. */
  readonly leash: Float64Array;
  /** {@link residentLimit} of that leash or ceiling. */
  readonly limit: Float64Array;
  readonly slack: Float64Array;
  /** Bit 0: the placement has a box; the bits above: its leash class. */
  readonly kinds: Uint8Array;
}

/** By the list an index holds: its table lives as long as that index does. */
const TABLES = new WeakMap<readonly EnvironmentObject[], RankTable>();

function tableOf(run: readonly EnvironmentObject[], rule: EnvironmentLeashRule): RankTable {
  const known = TABLES.get(run);
  if (known && Object.is(known.detail, rule.detail) && Object.is(known.shellRange, rule.shellRange)
    && known.faithful === rule.faithful && known.viewSlack === rule.viewSlack) return known;
  const count = run.length;
  const place = new Float64Array(count * 4);
  const leash = new Float64Array(count);
  const limit = new Float64Array(count);
  const slack = new Float64Array(count);
  const kinds = new Uint8Array(count);
  for (let index = 0; index < count; index++) {
    const object = run[index]!;
    const at = index * 4;
    const bounds = object.bounds;
    let kind = 0;
    if (!bounds) {
      place[at] = object.x;
      place[at + 1] = object.y;
    } else {
      kind = BOUNDED;
      place[at] = bounds.minX;
      place[at + 1] = bounds.maxX;
      place[at + 2] = bounds.minY;
      place[at + 3] = bounds.maxY;
    }
    const leashClass = rule.classOf(object);
    if (leashClass === ENVIRONMENT_LEASH_FIXED) leash[index] = rule.leashOf(object);
    else if (leashClass === ENVIRONMENT_LEASH_LIVE) leash[index] = rule.ceilingOf(object);
    limit[index] = residentLimit(leash[index]!);
    slack[index] = rule.slackOf(object);
    kinds[index] = kind | (leashClass << 1);
  }
  const table: RankTable = {
    detail: rule.detail, shellRange: rule.shellRange, faithful: rule.faithful, viewSlack: rule.viewSlack,
    place, leash, limit, slack, kinds,
  };
  TABLES.set(run, table);
  return table;
}

/**
 * `environmentRankInRange` over the parts of a pool: the same candidates and residents, the same
 * records in the same order.
 */
export function rankEnvironmentPoolParts(
  parts: readonly EnvironmentPoolPart[],
  player: { readonly x: number; readonly y: number },
  rule: EnvironmentLeashRule,
): { candidates: RankedEnvironmentObject[]; residents: RankedEnvironmentObject[] } {
  const candidates: RankedEnvironmentObject[] = [];
  const residents: RankedEnvironmentObject[] = [];
  const playerX = player.x;
  const playerY = player.y;
  const interiorLeash = rule.interiorLeash;
  const interiorLimit = interiorLeash === undefined ? Number.POSITIVE_INFINITY : residentLimit(interiorLeash);
  for (let partIndex = 0; partIndex < parts.length; partIndex++) {
    const { run, ordinals } = parts[partIndex]!;
    const { place, leash, limit, slack, kinds } = tableOf(run, rule);
    const count = ordinals ? ordinals.length : run.length;
    for (let step = 0; step < count; step++) {
      const index = ordinals ? ordinals[step]! : step;
      const at = index * 4;
      const kind = kinds[index]!;
      // `placementDistance`: to the point, or to the box.
      let offX: number;
      let offY: number;
      if ((kind & BOUNDED) === 0) {
        offX = place[at]! - playerX;
        offY = place[at + 1]! - playerY;
      } else {
        offX = Math.max(place[at]! - playerX, 0, playerX - place[at + 1]!);
        offY = Math.max(place[at + 2]! - playerY, 0, playerY - place[at + 3]!);
      }
      const leashClass = kind >> 1;
      if (offX * offX + offY * offY > (leashClass === ENVIRONMENT_LEASH_INTERIOR ? interiorLimit : limit[index]!)) continue;
      const distance = hypot2(offX, offY);
      let range: number;
      if (leashClass === ENVIRONMENT_LEASH_FIXED) range = leash[index]!;
      else if (leashClass === ENVIRONMENT_LEASH_INTERIOR && interiorLeash !== undefined) range = interiorLeash;
      else {
        // Too far under any answer the placement could give: not asked.
        if (leashClass === ENVIRONMENT_LEASH_LIVE && !(distance < leash[index]! + ENVIRONMENT_RESIDENT_HYSTERESIS)) continue;
        range = rule.leashOf(run[index]!);
      }
      if (distance < range + ENVIRONMENT_RESIDENT_HYSTERESIS) {
        const ranked: RankedEnvironmentObject = { object: run[index]!, distance, range };
        residents.push(ranked);
        if (distance < range + slack[index]!) candidates.push(ranked);
      }
    }
  }
  return { candidates, residents };
}
