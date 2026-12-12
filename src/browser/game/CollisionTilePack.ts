import type { EnvironmentObject } from "../../gateway/VMapProtocol.js";

/**
 * 13.12 (12.11, ENV-18): a collision tile — the gateway's `/environment/<map>/<x>/<y>` answer — in
 * a form that crosses from a worker to the page without being read a second time.
 *
 * The answer is JSON, up to 1.7 MB and 4,870 placements for a tile of Stormwind or Elwynn, and the
 * page used to read it with `response.json()`: in Chrome one stall of 5–6 ms on the thread that
 * draws, of which about 4 ms is the body arriving there at all and 2 ms the reading. So a worker asks
 * for the tile itself. Sending the read objects back would not help — the page reads a structured
 * clone of them at about the price of the JSON. The worker lays the tile out flat instead: fourteen
 * doubles a placement, a byte of flags, and its name as an index into the names the tile uses (a
 * few hundred for thousands of placements). The buffers are transferred, and the page builds its
 * objects from them in one pass over typed arrays, with no text to scan: 0.3–0.4 ms.
 *
 * The objects are the ones `JSON.parse` gives, value for value: a double carries every number JSON
 * can spell. A tile with anything else in it — a record of another shape, a key this layout has no
 * place for — is not packed at all and crosses as it was read ({@link packCollisionTile} answers
 * `undefined`), so nothing is ever dropped or mended on the way.
 */

/** Doubles a placement: id, x, y, z, the three rotations, scale, then the six of its box. */
export const COLLISION_TILE_NUMBERS = 14;
/** The placement is a WMO; an M2 without it. */
export const COLLISION_TILE_WMO = 1;
/** The placement carries a box, in the six doubles after its scale. */
export const COLLISION_TILE_BOX = 2;

/** What the gateway's answer must be; anything else is the error it always was. */
export const INVALID_COLLISION_TILE = "VMAP tile gateway returned invalid objects";

export interface PackedCollisionTile {
  readonly count: number;
  /** `count` × {@link COLLISION_TILE_NUMBERS}. */
  readonly numbers: Float64Array;
  /** One byte a placement: {@link COLLISION_TILE_WMO}, {@link COLLISION_TILE_BOX}. */
  readonly flags: Uint8Array;
  /** One index into `names` a placement. */
  readonly nameIndex: Uint32Array;
  readonly names: string[];
}

export interface CollisionTileRequest {
  readonly id: number;
  /** The tile's whole address at the gateway, as the page would ask for it. */
  readonly url: string;
}

export type CollisionTileResponse =
  | { readonly id: number; readonly packed: PackedCollisionTile }
  // A tile the layout cannot carry exactly: the objects as they were read.
  | { readonly id: number; readonly objects: unknown[] }
  // 204 or 404: nothing stands on this tile.
  | { readonly id: number; readonly empty: true }
  // Anything else — a refusal, a transport failure, an answer that is not a tile. The page asks for
  // the tile again itself, so that the failure is seen and reported where it always was (the watch
  // on the page's own `fetch` among them, PatchChainChanged.ts).
  | { readonly id: number; readonly failed: string };

const decoder = new TextDecoder();

/** The answer as `response.json()` reads it, and the same error for one that is not a list. */
export function parseCollisionTile(data: ArrayBuffer): unknown[] {
  const value: unknown = JSON.parse(decoder.decode(data));
  if (!Array.isArray(value)) throw new Error(INVALID_COLLISION_TILE);
  return value;
}

/**
 * The tile laid out flat, or `undefined` when some record is not exactly a placement: then
 * unpacking would not give the objects back, and the tile must cross as it is.
 */
export function packCollisionTile(objects: readonly unknown[]): PackedCollisionTile | undefined {
  const count = objects.length;
  const numbers = new Float64Array(count * COLLISION_TILE_NUMBERS);
  const flags = new Uint8Array(count);
  const nameIndex = new Uint32Array(count);
  const names: string[] = [];
  const indexOf = new Map<string, number>();
  for (let index = 0; index < count; index++) {
    const value = objects[index];
    if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
    const { id, kind, name, x, y, z, rotationX, rotationY, rotationZ, scale, bounds } = value as Record<string, unknown>;
    if (typeof id !== "number" || typeof x !== "number" || typeof y !== "number" || typeof z !== "number"
      || typeof rotationX !== "number" || typeof rotationY !== "number" || typeof rotationZ !== "number"
      || typeof scale !== "number") return undefined;
    if ((kind !== "m2" && kind !== "wmo") || typeof name !== "string") return undefined;
    const at = index * COLLISION_TILE_NUMBERS;
    let keys = 10;
    let flag = kind === "wmo" ? COLLISION_TILE_WMO : 0;
    if (bounds !== undefined) {
      if (bounds === null || typeof bounds !== "object" || Array.isArray(bounds)) return undefined;
      const { minX, minY, minZ, maxX, maxY, maxZ } = bounds as Record<string, unknown>;
      if (typeof minX !== "number" || typeof minY !== "number" || typeof minZ !== "number"
        || typeof maxX !== "number" || typeof maxY !== "number" || typeof maxZ !== "number") return undefined;
      if (Object.keys(bounds).length !== 6) return undefined;
      numbers[at + 8] = minX;
      numbers[at + 9] = minY;
      numbers[at + 10] = minZ;
      numbers[at + 11] = maxX;
      numbers[at + 12] = maxY;
      numbers[at + 13] = maxZ;
      keys = 11;
      flag |= COLLISION_TILE_BOX;
    }
    // A key more than the ones read above has no place in the layout.
    if (Object.keys(value).length !== keys) return undefined;
    numbers[at] = id;
    numbers[at + 1] = x;
    numbers[at + 2] = y;
    numbers[at + 3] = z;
    numbers[at + 4] = rotationX;
    numbers[at + 5] = rotationY;
    numbers[at + 6] = rotationZ;
    numbers[at + 7] = scale;
    flags[index] = flag;
    let named = indexOf.get(name);
    if (named === undefined) {
      named = names.length;
      names.push(name);
      indexOf.set(name, named);
    }
    nameIndex[index] = named;
  }
  return { count, numbers, flags, nameIndex, names };
}

/** The placements of a packed tile, in its order, with the keys in the order the gateway writes them. */
export function unpackCollisionTile(packed: PackedCollisionTile): EnvironmentObject[] {
  const { count, numbers, flags, nameIndex, names } = packed;
  if (!Number.isInteger(count) || count < 0 || !(numbers instanceof Float64Array) || !(flags instanceof Uint8Array)
    || !(nameIndex instanceof Uint32Array) || !Array.isArray(names)
    || numbers.length !== count * COLLISION_TILE_NUMBERS || flags.length !== count || nameIndex.length !== count) {
    throw new Error("Collision tile worker returned an invalid tile");
  }
  const objects = new Array<EnvironmentObject>(count);
  for (let index = 0; index < count; index++) {
    const at = index * COLLISION_TILE_NUMBERS;
    const flag = flags[index]!;
    const name = names[nameIndex[index]!];
    if (typeof name !== "string") throw new Error("Collision tile worker returned an invalid tile");
    const kind = flag & COLLISION_TILE_WMO ? "wmo" : "m2";
    objects[index] = flag & COLLISION_TILE_BOX
      ? {
        id: numbers[at]!, kind, name,
        x: numbers[at + 1]!, y: numbers[at + 2]!, z: numbers[at + 3]!,
        rotationX: numbers[at + 4]!, rotationY: numbers[at + 5]!, rotationZ: numbers[at + 6]!,
        scale: numbers[at + 7]!,
        bounds: {
          minX: numbers[at + 8]!, minY: numbers[at + 9]!, minZ: numbers[at + 10]!,
          maxX: numbers[at + 11]!, maxY: numbers[at + 12]!, maxZ: numbers[at + 13]!,
        },
      }
      : {
        id: numbers[at]!, kind, name,
        x: numbers[at + 1]!, y: numbers[at + 2]!, z: numbers[at + 3]!,
        rotationX: numbers[at + 4]!, rotationY: numbers[at + 5]!, rotationZ: numbers[at + 6]!,
        scale: numbers[at + 7]!,
      };
  }
  return objects;
}

/**
 * The worker's answer to one request and the buffers that go with it rather than being copied.
 * `CollisionTile.worker.ts` posts it; the tests read it here.
 */
export async function answerCollisionTileRequest(
  request: CollisionTileRequest,
  doFetch: (url: string) => Promise<Response> = (url) => fetch(url),
): Promise<{ message: CollisionTileResponse; transfer: ArrayBuffer[] }> {
  const { id, url } = request;
  try {
    const response = await doFetch(url);
    if (response.status === 204 || response.status === 404) return { message: { id, empty: true }, transfer: [] };
    if (!response.ok) return { message: { id, failed: `VMAP tile gateway returned ${response.status}` }, transfer: [] };
    const objects = parseCollisionTile(await response.arrayBuffer());
    const packed = packCollisionTile(objects);
    if (!packed) return { message: { id, objects }, transfer: [] };
    return {
      message: { id, packed },
      transfer: [packed.numbers.buffer as ArrayBuffer, packed.flags.buffer as ArrayBuffer, packed.nameIndex.buffer as ArrayBuffer],
    };
  } catch (error) {
    return { message: { id, failed: error instanceof Error ? error.message : String(error) }, transfer: [] };
  }
}
