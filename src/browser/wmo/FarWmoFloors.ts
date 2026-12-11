/**
 * 3.13 (15.11): the WMO group under an object beyond the collision's reach, from the buildings the renderer holds.
 *
 * Wow.exe 3.3.5a 12340 (`.runtime/re-2026-11-15/go8/c.c`, `d.c`, `e.c`): 0x007C2F80 links an entity to WMO groups by
 * 0x007C2A70 → 0x007C28F0 — a vertical segment from 0.1 above the feet (0x009E3004) to 1000 below (0x009EA080) against
 * the map's loaded WMO geometry; a group hit counts only above the terrain under it (0x007C1660), and with neither a
 * terrain nor a group hit below, the segment is tried upwards (a roof over an object with no ground). It runs when the
 * entity is made or placed and while it holds no link, so every object in a loaded tile has its links.
 *
 * The minimap's membership (MinimapWmoMembership.ts) reads that from the collision near the player; past it (about
 * 120 yards) there was nothing. Here the renderer answers for farther objects from what it holds for the whole drawn
 * area: every placed static WMO (`PlacedWmo`: its groups' boxes in the scene, the model's group meshes). For each due
 * object the same segment is cast through the groups whose scene box stands over the object, triangle by triangle in
 * the model's space, and the nearest hit is published with its group's MOGP flags and the building's model name (the
 * collision's `canonicalModelName`, so a near and a far answer name one building alike). The terrain rule is the page's,
 * which has the height grid (`wmoFloorWins`).
 *
 * How exact against the original: the segment and its ends are the same; the triangles are the group's drawn ones
 * (MOVI), where Wow.exe tests its collision (the BSP over the same triangles less the ones flagged not to collide), so a
 * drawn-only triangle (a banner, a hanging lamp) under the object can be hit here where it is not there. A group whose
 * mesh has not arrived (a held-back room of a large building) cannot answer: the object stays unknown until it does.
 * Game-object WMOs (transports) are not walked, as 0x007C28F0 walks the map's static ones.
 *
 * Cost: objects between `FAR_WMO_NEAR` and `FAR_WMO_REACH` yards of the player only, each cast at most once a second
 * (the minimap's own cadence) and only after it moved half a yard, the buildings standing over it changed or it was
 * unknown; at most `FAR_WMO_CASTS_PER_PASS` casts and `FAR_WMO_PASS_BUDGET_MS` a pass. A cast tests the boxes of every
 * held building and, of the groups over the object, the triangles of one cell of a grid laid across the segment
 * (`MeshColumns`).
 *
 * 11.12 (12.26): measured on the stand with a server's real spawns in Dalaran (220 objects in the ring). A cast walked
 * every triangle of every group over the object, 112 thousand a cast and 1.4 ms; the list of held buildings changes
 * there about every second, each change made every object due again, and the casts ran at 130 a second in batches of
 * 40 to 49 ms five times a second, 18 % of the frame time. The grid makes a cast cost its own cell, and a change of the
 * held buildings recasts only the objects such a building stands over.
 */

import { canonicalCollisionModelName } from "../data/CollisionClient.js";

/** The published answer for one object (plain data: it crosses from the render worker). */
export interface FarWmoFloorRow {
  /** The map and the WoW position the segment was cast from. */
  map: number;
  x: number;
  y: number;
  z: number;
  /** The hit's height (WoW z); NaN when nothing was hit. */
  floorZ: number;
  /** The hit group's MOGP flags. */
  groupFlags: number;
  /** The building's model (`canonicalCollisionModelName`), "" when nothing was hit. */
  model: string;
  /** The hit came from the upward try. */
  up: boolean;
}

/** Nearer than this the collision answers (it is loaded 90 yards round the player plus a margin). */
export const FAR_WMO_NEAR = 60;
/** Farther than this no minimap shows an object (the outdoor minimap's widest zoom is well inside it). */
export const FAR_WMO_REACH = 300;
/** Wow.exe rebuilds the minimap's lists at most once a second (0x0057DCA0); nothing here is asked sooner. */
export const FAR_WMO_RECHECK_MS = 1000;
/** A move smaller than this (yards, each axis) does not cast again. */
export const FAR_WMO_STEP = 0.5;
/** The object table is walked at most this often (ms). */
export const FAR_WMO_SCAN_MS = 200;
/** Casts a single pass may make; the rest wait for the next pass. */
export const FAR_WMO_CASTS_PER_PASS = 32;
/** 11.12 (12.26): a pass stops casting once it has taken this long (ms); the rest wait for the next pass. */
export const FAR_WMO_PASS_BUDGET_MS = 2;
/** 11.12 (12.26): a group mesh with fewer triangles is walked as a list (`segmentHitFraction`). */
export const FAR_WMO_COLUMNS_MIN_TRIANGLES = 64;
/** 11.12 (12.26): the grids a mesh keeps, one for each way its building's copies are tilted. */
export const FAR_WMO_COLUMNS_PER_MESH = 3;
/** The segment: 0.1 above the feet to 1000 below (0x009E3004, 0x009EA080). */
const RISE = 0.1;
const DEPTH = 1000;

interface Box3Like {
  readonly min: { readonly x: number; readonly y: number; readonly z: number };
  readonly max: { readonly x: number; readonly y: number; readonly z: number };
}

/** The part of the renderer's `PlacedWmo` read here. */
export interface FarWmoPlacement {
  readonly name: string;
  readonly model: {
    readonly groups: readonly {
      readonly flags: number;
      readonly mesh?: { readonly positions: ArrayLike<number>; readonly indices: ArrayLike<number> } | undefined;
    }[];
  };
  /** Each group's box in the scene (WoW x, z, −y). */
  readonly boxes: readonly (Box3Like | undefined)[];
  readonly worldToModel: { readonly elements: ArrayLike<number> };
}

/** The renderer's environment placements (a Map of them): only the buildings among them are read. */
export interface FarWmoEnvironment {
  values(): Iterable<{ readonly wmo?: FarWmoPlacement | undefined }>;
}

export interface FarWmoObject {
  readonly guid: bigint;
  readonly typeId: number | undefined;
  readonly position?: { readonly x: number; readonly y: number; readonly z: number } | undefined;
}

interface Due {
  at: number;
  revision: number;
  x: number;
  y: number;
  z: number;
  map: number;
  known: boolean;
  seen: number;
  /** 11.12 (12.26): which held buildings stood over the object at its last cast (`FarWmoFloors.#over`). */
  over: number;
}

/** Scratch for one cast. */
const segment = new Float64Array(6);

function toModel(m: ArrayLike<number>, x: number, y: number, z: number, out: Float64Array, at: number): void {
  out[at] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
  out[at + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
  out[at + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
}

/**
 * The nearest crossing of the segment `s` (start xyz, end xyz) with a triangle list, as a fraction of the segment;
 * Infinity for none. Both faces count: a floor is hit from above whichever way its triangles wind.
 */
export function segmentHitFraction(s: ArrayLike<number>, positions: ArrayLike<number>, indices: ArrayLike<number>, best: number): number {
  const ox = s[0]!, oy = s[1]!, oz = s[2]!;
  const dx = s[3]! - ox, dy = s[4]! - oy, dz = s[5]! - oz;
  for (let at = 0; at + 2 < indices.length; at += 3) {
    const a = indices[at]! * 3, b = indices[at + 1]! * 3, c = indices[at + 2]! * 3;
    const ax = positions[a]!, ay = positions[a + 1]!, az = positions[a + 2]!;
    const e1x = positions[b]! - ax, e1y = positions[b + 1]! - ay, e1z = positions[b + 2]! - az;
    const e2x = positions[c]! - ax, e2y = positions[c + 1]! - ay, e2z = positions[c + 2]! - az;
    // Möller–Trumbore.
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (det > -1e-12 && det < 1e-12) continue;
    const inverse = 1 / det;
    const tx = ox - ax, ty = oy - ay, tz = oz - az;
    const u = (tx * px + ty * py + tz * pz) * inverse;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (dx * qx + dy * qy + dz * qz) * inverse;
    if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inverse;
    if (t >= 0 && t <= 1 && t < best) best = t;
  }
  return best;
}

/**
 * 11.12 (12.26): a mesh's triangles by the cell of a grid laid across one direction (unit, the mesh's space): a segment
 * along that direction can only cross the triangles listed in the cell its line passes through. Every cast of a
 * placement runs along the same direction (the scene's vertical in the model's space), and a model's upright copies
 * share it whichever way they face, so a group's mesh needs one grid, and one more for each way a copy of it is tilted.
 */
export interface MeshColumns {
  /** The direction the grid lies across. */
  readonly dx: number; readonly dy: number; readonly dz: number;
  /** The grid's two axes (unit, across the direction and each other). */
  readonly ux: number; readonly uy: number; readonly uz: number;
  readonly vx: number; readonly vy: number; readonly vz: number;
  readonly originU: number; readonly originV: number;
  /** Cells per unit of length along each axis. */
  readonly scaleU: number; readonly scaleV: number;
  readonly cellsU: number; readonly cellsV: number;
  /** Cell `v * cellsU + u` lists `triangles[offsets[cell] .. offsets[cell + 1])`. */
  readonly offsets: Uint32Array;
  /** Each entry is a triangle's place in the index list (its first index). */
  readonly triangles: Uint32Array;
}

/** The widest grid (cells a side). */
const COLUMNS_MAX_CELLS = 128;
/** A grid's lists hold at most this many entries a triangle (a coarser grid is tried until they do). */
const COLUMNS_ENTRIES_PER_TRIANGLE = 8;

/**
 * The grid of a triangle list across the unit direction (dx, dy, dz): about two triangles a cell, the cells near
 * square. Undefined for an empty list and for one whose corners are not numbers.
 */
export function buildMeshColumns(positions: ArrayLike<number>, indices: ArrayLike<number>, dx: number, dy: number, dz: number): MeshColumns | undefined {
  const triangleCount = Math.floor(indices.length / 3);
  if (triangleCount === 0) return undefined;
  // Two axes across the direction: u = a × d for the world axis `a` least along d, v = d × u.
  const ax = Math.abs(dx) > 0.9 ? 0 : 1;
  const ay = 1 - ax;
  let ux = ay * dz, uy = -ax * dz, uz = ax * dy - ay * dx;
  const length = Math.hypot(ux, uy, uz);
  ux /= length; uy /= length; uz /= length;
  const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
  const vertexCount = Math.floor(positions.length / 3);
  const pu = new Float64Array(vertexCount);
  const pv = new Float64Array(vertexCount);
  for (let i = 0, at = 0; i < vertexCount; i++, at += 3) {
    const x = positions[at]!, y = positions[at + 1]!, z = positions[at + 2]!;
    pu[i] = x * ux + y * uy + z * uz;
    pv[i] = x * vx + y * vy + z * vz;
  }
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (let at = 0; at < triangleCount * 3; at++) {
    const i = indices[at]!;
    const u = pu[i]!, v = pv[i]!;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  if (!(maxU >= minU) || !(maxV >= minV)) return undefined;
  // A margin wider than the rounding between a triangle's corners and a point inside it, and than the drift of a
  // segment that `meshHitFraction` takes as running along the direction (1e-8 of its 1000 yards).
  const pad = 1e-5 * Math.max(maxU - minU, maxV - minV, 10);
  const originU = minU - pad, originV = minV - pad;
  const extentU = maxU - minU + 2 * pad, extentV = maxV - minV + 2 * pad;
  const wanted = Math.max(1, Math.ceil(triangleCount / 2));
  const side = Math.sqrt(extentU * extentV / wanted);
  const most = Math.min(COLUMNS_MAX_CELLS, wanted);
  let cellsU = Math.min(most, Math.max(1, Math.ceil(extentU / side)));
  let cellsV = Math.min(most, Math.max(1, Math.ceil(extentV / side)));
  for (;; cellsU = Math.max(1, cellsU >> 1), cellsV = Math.max(1, cellsV >> 1)) {
    const scaleU = cellsU / extentU, scaleV = cellsV / extentV;
    const offsets = new Uint32Array(cellsU * cellsV + 1);
    let entries = 0;
    for (let at = 0; at < triangleCount * 3; at += 3) {
      const a = indices[at]!, b = indices[at + 1]!, c = indices[at + 2]!;
      const u0 = Math.max(0, Math.floor((Math.min(pu[a]!, pu[b]!, pu[c]!) - pad - originU) * scaleU));
      const u1 = Math.min(cellsU - 1, Math.floor((Math.max(pu[a]!, pu[b]!, pu[c]!) + pad - originU) * scaleU));
      const v0 = Math.max(0, Math.floor((Math.min(pv[a]!, pv[b]!, pv[c]!) - pad - originV) * scaleV));
      const v1 = Math.min(cellsV - 1, Math.floor((Math.max(pv[a]!, pv[b]!, pv[c]!) + pad - originV) * scaleV));
      for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) offsets[v * cellsU + u + 1]!++;
      entries += (u1 - u0 + 1) * (v1 - v0 + 1);
    }
    // Large triangles fill many cells: a coarser grid until the lists are in proportion to the mesh.
    if ((cellsU > 1 || cellsV > 1) && entries > triangleCount * COLUMNS_ENTRIES_PER_TRIANGLE) continue;
    for (let cell = 0; cell < cellsU * cellsV; cell++) offsets[cell + 1]! += offsets[cell]!;
    const triangles = new Uint32Array(entries);
    const fill = offsets.slice(0, cellsU * cellsV);
    for (let at = 0; at < triangleCount * 3; at += 3) {
      const a = indices[at]!, b = indices[at + 1]!, c = indices[at + 2]!;
      const u0 = Math.max(0, Math.floor((Math.min(pu[a]!, pu[b]!, pu[c]!) - pad - originU) * scaleU));
      const u1 = Math.min(cellsU - 1, Math.floor((Math.max(pu[a]!, pu[b]!, pu[c]!) + pad - originU) * scaleU));
      const v0 = Math.max(0, Math.floor((Math.min(pv[a]!, pv[b]!, pv[c]!) - pad - originV) * scaleV));
      const v1 = Math.min(cellsV - 1, Math.floor((Math.max(pv[a]!, pv[b]!, pv[c]!) + pad - originV) * scaleV));
      for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) triangles[fill[v * cellsU + u]!++] = at;
    }
    return { dx, dy, dz, ux, uy, uz, vx, vy, vz, originU, originV, scaleU, scaleV, cellsU, cellsV, offsets, triangles };
  }
}

/** `segmentHitFraction` over the one cell of `columns` the segment's line passes through. */
export function columnsHitFraction(columns: MeshColumns, s: ArrayLike<number>, positions: ArrayLike<number>,
  indices: ArrayLike<number>, best: number): number {
  const ox = s[0]!, oy = s[1]!, oz = s[2]!;
  const cu = Math.floor((ox * columns.ux + oy * columns.uy + oz * columns.uz - columns.originU) * columns.scaleU);
  const cv = Math.floor((ox * columns.vx + oy * columns.vy + oz * columns.vz - columns.originV) * columns.scaleV);
  if (!(cu >= 0 && cu < columns.cellsU && cv >= 0 && cv < columns.cellsV)) return best;
  const dx = s[3]! - ox, dy = s[4]! - oy, dz = s[5]! - oz;
  const cell = cv * columns.cellsU + cu;
  const list = columns.triangles;
  for (let entry = columns.offsets[cell]!, end = columns.offsets[cell + 1]!; entry < end; entry++) {
    const at = list[entry]!;
    const a = indices[at]! * 3, b = indices[at + 1]! * 3, c = indices[at + 2]! * 3;
    const ax = positions[a]!, ay = positions[a + 1]!, az = positions[a + 2]!;
    const e1x = positions[b]! - ax, e1y = positions[b + 1]! - ay, e1z = positions[b + 2]! - az;
    const e2x = positions[c]! - ax, e2y = positions[c + 1]! - ay, e2z = positions[c + 2]! - az;
    // Möller–Trumbore, as in `segmentHitFraction`.
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (det > -1e-12 && det < 1e-12) continue;
    const inverse = 1 / det;
    const tx = ox - ax, ty = oy - ay, tz = oz - az;
    const u = (tx * px + ty * py + tz * pz) * inverse;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (dx * qx + dy * qy + dz * qz) * inverse;
    if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inverse;
    if (t >= 0 && t <= 1 && t < best) best = t;
  }
  return best;
}

/** A mesh's grids, each made at the first cast along its direction and kept while the mesh lives. */
const meshColumns = new WeakMap<object, MeshColumns[]>();

/**
 * The nearest crossing of the segment `s` with a group's mesh: through the mesh's grid for the segment's direction
 * (every cast of a placement runs along one), triangle by triangle for a small mesh and for a mesh whose copies are
 * tilted more ways than `FAR_WMO_COLUMNS_PER_MESH`. `length` is the segment's.
 */
function meshHitFraction(mesh: { readonly positions: ArrayLike<number>; readonly indices: ArrayLike<number> },
  s: ArrayLike<number>, length: number, best: number): number {
  if (mesh.indices.length < FAR_WMO_COLUMNS_MIN_TRIANGLES * 3) return segmentHitFraction(s, mesh.positions, mesh.indices, best);
  const dx = (s[3]! - s[0]!) / length, dy = (s[4]! - s[1]!) / length, dz = (s[5]! - s[2]!) / length;
  let grids = meshColumns.get(mesh);
  if (grids === undefined) {
    grids = [];
    meshColumns.set(mesh, grids);
  }
  for (let at = 0; at < grids.length; at++) {
    const columns = grids[at]!;
    // Along the grid's direction either way (a cast goes down, then up): the cross product is zero.
    const cx = dy * columns.dz - dz * columns.dy, cy = dz * columns.dx - dx * columns.dz, cz = dx * columns.dy - dy * columns.dx;
    if (cx * cx + cy * cy + cz * cz < 1e-16) return columnsHitFraction(columns, s, mesh.positions, mesh.indices, best);
  }
  if (grids.length < FAR_WMO_COLUMNS_PER_MESH) {
    const columns = buildMeshColumns(mesh.positions, mesh.indices, dx, dy, dz);
    if (columns !== undefined) {
      grids.push(columns);
      return columnsHitFraction(columns, s, mesh.positions, mesh.indices, best);
    }
  }
  return segmentHitFraction(s, mesh.positions, mesh.indices, best);
}

/** The union of a building's group boxes (min x, y, z, max x, y, z), made once per boxes list. */
const wholeBoxes = new WeakMap<readonly (Box3Like | undefined)[], Float64Array>();
function wholeBox(boxes: readonly (Box3Like | undefined)[]): Float64Array {
  let whole = wholeBoxes.get(boxes);
  if (whole === undefined) {
    whole = new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
    for (const box of boxes) {
      if (box === undefined) continue;
      whole[0] = Math.min(whole[0]!, box.min.x);
      whole[1] = Math.min(whole[1]!, box.min.y);
      whole[2] = Math.min(whole[2]!, box.min.z);
      whole[3] = Math.max(whole[3]!, box.max.x);
      whole[4] = Math.max(whole[4]!, box.max.y);
      whole[5] = Math.max(whole[5]!, box.max.z);
    }
    wholeBoxes.set(boxes, whole);
  }
  return whole;
}

/** The collision's name of a building, made once per name: a cast allocates no strings. */
const canonicalNames = new Map<string, string>();
function canonicalName(name: string): string {
  let canonical = canonicalNames.get(name);
  if (canonical === undefined) {
    canonical = canonicalCollisionModelName(name);
    if (canonicalNames.size > 4096) canonicalNames.clear();
    canonicalNames.set(name, canonical);
  }
  return canonical;
}

/** One cast's answer: undefined when a group over the point has no mesh yet. */
interface CastAnswer {
  floorZ: number;
  flags: number;
  model: string;
  up: boolean;
}
const answer: CastAnswer = { floorZ: Number.NaN, flags: 0, model: "", up: false };

/** 0x007C28F0's segment through every held building, downwards and then (nothing hit) upwards. */
export function castFarWmoFloor(placements: readonly FarWmoPlacement[], x: number, y: number, z: number): CastAnswer | undefined {
  // The scene's axes: WoW x, z, −y.
  const sx = x;
  const sz = -y;
  for (let pass = 0; pass < 2; pass++) {
    const up = pass === 1;
    const fromY = up ? z : z + RISE;
    const toY = up ? z + DEPTH : z + RISE - DEPTH;
    const lowY = up ? fromY : toY;
    const highY = up ? toY : fromY;
    let best = Infinity;
    let bestFlags = 0;
    let bestName = "";
    for (let at = 0; at < placements.length; at++) {
      const placed = placements[at]!;
      const boxes = placed.boxes;
      // The building's whole box first: most buildings stand nowhere near the object.
      const whole = wholeBox(boxes);
      if (sx < whole[0]! || sx > whole[3]! || sz < whole[2]! || sz > whole[5]! || whole[4]! < lowY || whole[1]! > highY) continue;
      let transformed = false;
      let length = 0;
      for (let index = 0; index < boxes.length; index++) {
        const box = boxes[index];
        if (box === undefined || sx < box.min.x || sx > box.max.x || sz < box.min.z || sz > box.max.z) continue;
        if (box.max.y < lowY || box.min.y > highY) continue;
        const group = placed.model.groups[index];
        if (group === undefined) continue;
        const mesh = group.mesh;
        if (mesh === undefined) return undefined;
        if (!transformed) {
          const m = placed.worldToModel.elements;
          toModel(m, sx, fromY, sz, segment, 0);
          toModel(m, sx, toY, sz, segment, 3);
          length = Math.hypot(segment[3]! - segment[0]!, segment[4]! - segment[1]!, segment[5]! - segment[2]!);
          transformed = true;
        }
        const t = meshHitFraction(mesh, segment, length, best);
        if (t < best) {
          best = t;
          bestFlags = group.flags;
          bestName = placed.name;
        }
      }
    }
    if (best !== Infinity) {
      answer.floorZ = fromY + (toY - fromY) * best;
      answer.flags = bestFlags;
      answer.model = canonicalName(bestName);
      answer.up = up;
      return answer;
    }
  }
  answer.floorZ = Number.NaN;
  answer.flags = 0;
  answer.model = "";
  answer.up = false;
  return answer;
}

/** The renderer's side: which objects are due, the cast, and the rows it leaves in `RenderResults.farWmoFloors`. */
export class FarWmoFloors {
  readonly #due = new Map<bigint, Due>();
  #placements: FarWmoPlacement[] = [];
  #collectedAt = Number.NEGATIVE_INFINITY;
  #revision = 0;
  #pass = 0;
  #scannedAt = Number.NEGATIVE_INFINITY;
  #scannedMap: number | undefined;
  /** Casts made so far (tests and diagnostics). */
  casts = 0;
  /** 11.12 (12.26): a number per held building, for `#over`. */
  readonly #serials = new WeakMap<FarWmoPlacement, number>();
  #nextSerial = 1;
  readonly #clock: () => number;

  /** `clock`: the time a pass's budget is measured with (ms); a test hands its own. */
  constructor(clock: () => number = () => performance.now()) {
    this.#clock = clock;
  }

  /**
   * 11.12 (12.26): the held buildings whose box stands over the point, as one number that does not depend on their
   * order (a sum of each one's scrambled serial). A cast reads only those buildings, so while this number holds, a
   * change of the held buildings cannot change the object's answer.
   */
  #over(x: number, y: number): number {
    const sx = x;
    const sz = -y;
    let sum = 0;
    for (let at = 0; at < this.#placements.length; at++) {
      const placed = this.#placements[at]!;
      const whole = wholeBox(placed.boxes);
      if (sx < whole[0]! || sx > whole[3]! || sz < whole[2]! || sz > whole[5]!) continue;
      let serial = this.#serials.get(placed);
      if (serial === undefined) {
        serial = this.#nextSerial++;
        this.#serials.set(placed, serial);
      }
      let h = Math.imul(serial, 0x9E3779B1);
      h = Math.imul(h ^ (h >>> 15), 0x85EBCA6B);
      sum = (sum + (h ^ (h >>> 13))) | 0;
    }
    return sum;
  }

  /** Every static building the renderer holds, gathered at most once a second; a change bumps the revision. */
  #collect(environment: FarWmoEnvironment, now: number): void {
    if (now - this.#collectedAt < FAR_WMO_RECHECK_MS) return;
    this.#collectedAt = now;
    const previous = this.#placements;
    const next: FarWmoPlacement[] = [];
    let changed = false;
    for (const rendered of environment.values()) {
      const placed = rendered.wmo;
      if (placed === undefined) continue;
      if (previous[next.length] !== placed) changed = true;
      next.push(placed);
    }
    if (changed || next.length !== previous.length) {
      this.#placements = next;
      this.#revision++;
    }
  }

  /**
   * One pass: casts for the due objects between `FAR_WMO_NEAR` and `FAR_WMO_REACH` of the player and keeps `rows` to
   * the objects in that ring. `now` in milliseconds.
   */
  publish(
    rows: Map<bigint, FarWmoFloorRow>,
    objects: { values(): Iterable<FarWmoObject> } | undefined,
    player: { readonly x: number; readonly y: number } | undefined,
    map: number | undefined,
    environment: FarWmoEnvironment,
    now: number,
  ): void {
    if (objects === undefined || player === undefined || map === undefined) {
      if (rows.size > 0) rows.clear();
      this.#due.clear();
      this.#scannedAt = Number.NEGATIVE_INFINITY;
      return;
    }
    // Nothing is due sooner than a second after its last cast: the object table is walked five times a second at most.
    if (now - this.#scannedAt < FAR_WMO_SCAN_MS && this.#scannedMap === map) return;
    this.#scannedAt = now;
    this.#scannedMap = map;
    const pass = ++this.#pass;
    this.#collect(environment, now);
    const near = FAR_WMO_NEAR * FAR_WMO_NEAR;
    const reach = FAR_WMO_REACH * FAR_WMO_REACH;
    let casts = 0;
    let kept = 0;
    const startedAt = this.#clock();
    for (const object of objects.values()) {
      const typeId = object.typeId;
      if (typeId !== 3 && typeId !== 4 && typeId !== 5) continue;
      const position = object.position;
      if (position === undefined) continue;
      const dx = position.x - player.x;
      const dy = position.y - player.y;
      const distance = dx * dx + dy * dy;
      if (distance < near || distance > reach) continue;
      let due = this.#due.get(object.guid);
      if (due === undefined) {
        due = { at: Number.NEGATIVE_INFINITY, revision: -1, x: 0, y: 0, z: 0, map: -1, known: false, seen: pass, over: 0 };
        this.#due.set(object.guid, due);
      }
      due.seen = pass;
      let ripe = due.map !== map;
      if (!ripe && now - due.at >= FAR_WMO_RECHECK_MS) {
        if (!due.known || Math.abs(position.x - due.x) >= FAR_WMO_STEP || Math.abs(position.y - due.y) >= FAR_WMO_STEP
          || Math.abs(position.z - due.z) >= FAR_WMO_STEP) ripe = true;
        else if (due.revision !== this.#revision) {
          // 11.12 (12.26): the held buildings changed: only an object such a building stands over is cast again.
          if (this.#over(position.x, position.y) !== due.over) ripe = true;
          else due.revision = this.#revision;
        }
      }
      if (ripe && casts < FAR_WMO_CASTS_PER_PASS) {
        casts++;
        this.casts++;
        const hit = castFarWmoFloor(this.#placements, position.x, position.y, position.z);
        // 11.12 (12.26): a pass that has taken its time casts no more (a mesh's first cast also builds its grid).
        if (this.#clock() - startedAt >= FAR_WMO_PASS_BUDGET_MS) casts = FAR_WMO_CASTS_PER_PASS;
        due.at = now;
        due.map = map;
        due.revision = this.#revision;
        due.over = this.#over(position.x, position.y);
        due.x = position.x;
        due.y = position.y;
        due.z = position.z;
        due.known = hit !== undefined;
        if (hit === undefined) {
          rows.delete(object.guid);
        } else {
          let row = rows.get(object.guid);
          if (row === undefined) {
            row = { map, x: 0, y: 0, z: 0, floorZ: Number.NaN, groupFlags: 0, model: "", up: false };
            rows.set(object.guid, row);
          }
          row.map = map;
          row.x = position.x;
          row.y = position.y;
          row.z = position.z;
          row.floorZ = hit.floorZ;
          row.groupFlags = hit.flags;
          row.model = hit.model;
          row.up = hit.up;
        }
      }
      kept++;
    }
    if (this.#due.size !== kept) {
      for (const [guid, due] of this.#due) {
        if (due.seen === pass) continue;
        this.#due.delete(guid);
        rows.delete(guid);
      }
    }
  }
}
