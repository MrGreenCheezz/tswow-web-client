import type { EnvironmentObject } from "../../gateway/VMapProtocol.js";
import {
  INVALID_COLLISION_TILE, unpackCollisionTile, type CollisionTileRequest, type CollisionTileResponse,
} from "./CollisionTilePack.js";

/** The worker as this file uses it; a test hands in its own. */
export interface CollisionTileWorker {
  onmessage: ((event: MessageEvent<CollisionTileResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
  postMessage(message: CollisionTileRequest): void;
  terminate(): void;
}

/** A tile's placements, or `null` for a tile nothing stands on. */
export type CollisionTile = EnvironmentObject[] | null;

interface LoadJob {
  readonly url: string;
  readonly cancelled: (() => boolean) | undefined;
  readonly resolve: (tile: CollisionTile | PromiseLike<CollisionTile>) => void;
  readonly reject: (reason: unknown) => void;
}

function createTileWorker(): CollisionTileWorker | undefined {
  if (typeof Worker === "undefined") return undefined;
  return new Worker(new URL("./CollisionTile.worker.ts", import.meta.url), {
    type: "module", name: "collision-tile",
  });
}

/**
 * The page's own way to a tile, as it was before there was a worker: `fetch` here, `response.json()`
 * here. `cancelled` is asked once the answer's head is in, so a tile nobody wants is not read.
 */
export async function loadCollisionTileHere(url: string, cancelled?: () => boolean): Promise<CollisionTile> {
  const response = await fetch(url);
  if (cancelled?.()) throw abortedLoad();
  // A tile with nothing in it: open ground, and the terrain is the whole of the answer there.
  if (response.status === 204 || response.status === 404) return null;
  if (!response.ok) throw new Error(`VMAP tile gateway returned ${response.status}`);
  const value: unknown = await response.json();
  if (!Array.isArray(value)) throw new Error(INVALID_COLLISION_TILE);
  return value as EnvironmentObject[];
}

/**
 * 13.12 (12.11, ENV-18): gets collision tiles through a worker that asks the gateway and reads the
 * answer itself (CollisionTilePack.ts says why and how), one worker for every tile in flight.
 *
 * Collision is not scenery: a tile that never lands leaves the player with nothing to stand on. So
 * the worker is only ever a faster way to the same objects, and it answers for nothing but a tile
 * that came and a tile that is authored empty. Everything else goes the page's own way
 * ({@link loadCollisionTileHere}): where there is no worker (a test, a tool, a page that may not
 * start one); a tile the worker could not get, whatever the reason, so the failure is met and
 * reported by the same code as before; and, once a worker has failed, every tile from then on —
 * those it had in flight first.
 */
export class CollisionTileLoader {
  readonly #createWorker: () => CollisionTileWorker | undefined;
  readonly #jobs = new Map<number, LoadJob>();
  #worker: CollisionTileWorker | undefined;
  /** No worker can be had, or one failed: every tile is loaded on the calling thread from now on. */
  #here: boolean;
  #nextId = 1;

  constructor(createWorker?: () => CollisionTileWorker | undefined) {
    this.#createWorker = createWorker ?? createTileWorker;
    this.#here = createWorker === undefined && typeof Worker === "undefined";
  }

  /** Whether tiles are loaded off the calling thread at present. */
  get offThread(): boolean {
    return !this.#here;
  }

  /**
   * The tile at `url`. `cancelled` says the tile is no longer wanted; it is asked on the page's own
   * way only, where it saves reading the answer — the caller checks again when this settles.
   */
  load(url: string, cancelled?: () => boolean): Promise<CollisionTile> {
    const worker = this.#ensureWorker();
    if (!worker) return loadCollisionTileHere(url, cancelled);
    return new Promise((resolve, reject) => {
      const id = this.#nextId++;
      this.#jobs.set(id, { url, cancelled, resolve, reject });
      try {
        worker.postMessage({ id, url });
      } catch {
        this.#jobs.delete(id);
        resolve(loadCollisionTileHere(url, cancelled));
      }
    });
  }

  /**
   * Leaving the world: the worker goes and the tiles in flight are refused. The loader itself stays
   * usable — the source it belongs to is entered again — and starts a worker when next asked.
   */
  dispose(): void {
    this.#dropWorker();
    const jobs = [...this.#jobs.values()];
    this.#jobs.clear();
    for (const job of jobs) job.reject(abortedLoad());
  }

  #ensureWorker(): CollisionTileWorker | undefined {
    if (this.#here) return undefined;
    if (this.#worker) return this.#worker;
    let worker: CollisionTileWorker | undefined;
    try { worker = this.#createWorker(); }
    catch { /* A page that may not start a worker still needs its collision. */ }
    if (!worker) {
      this.#here = true;
      return undefined;
    }
    this.#worker = worker;
    worker.onmessage = ({ data: message }) => this.#receive(message);
    worker.onerror = () => this.#failWorker();
    worker.onmessageerror = () => this.#failWorker();
    return worker;
  }

  #receive(message: CollisionTileResponse): void {
    const job = this.#jobs.get(message?.id);
    if (!job) return; // An answer for a tile refused meanwhile.
    let tile: CollisionTile;
    try {
      if ("packed" in message && message.packed) tile = unpackCollisionTile(message.packed);
      else if ("objects" in message && Array.isArray(message.objects)) tile = message.objects as EnvironmentObject[];
      else if ("empty" in message && message.empty === true) tile = null;
      else if ("failed" in message && typeof message.failed === "string") {
        // Not the worker's fault, and not its business to report: the page asks once more itself.
        this.#jobs.delete(message.id);
        job.resolve(loadCollisionTileHere(job.url, job.cancelled));
        return;
      } else throw new Error("Collision tile worker returned an invalid answer");
    } catch {
      // An answer that cannot be read would be the same next time.
      this.#failWorker();
      return;
    }
    this.#jobs.delete(message.id);
    job.resolve(tile);
  }

  /** The worker is done for: the tiles it had are loaded here, and so is every tile after them. */
  #failWorker(): void {
    this.#here = true;
    this.#dropWorker();
    const jobs = [...this.#jobs.values()];
    this.#jobs.clear();
    for (const job of jobs) job.resolve(loadCollisionTileHere(job.url, job.cancelled));
  }

  #dropWorker(): void {
    const worker = this.#worker;
    this.#worker = undefined;
    if (!worker) return;
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate();
  }
}

function abortedLoad(): Error {
  const error = new Error("Collision tile load was cancelled");
  error.name = "AbortError";
  return error;
}
