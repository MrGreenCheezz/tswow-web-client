import * as THREE from "three";
import type { TerrainGrid } from "./Terrain.js";
import type { RetainedResourceVisitor } from "../render/ResourceAccounting.js";
import { withGeneration } from "../data/GatewayGeneration.js";
import { RetryLadder } from "../data/RetryLadder.js"; // 05.10-A7b-0 1.24
import { renderSwitches } from "../render/RenderSwitches.js"; // 05.10-A7b-7D
import { lightingClassicLook } from "../lighting/LightingQuality.js"; // 05.10-7.20
import { terrainReliefWanted } from "../relief/TerrainReliefShader.js"; // 22.10 (7.47)
import { terrainReliefSourceRevision } from "../relief/TerrainReliefNeural.js"; // 25.10 (7.47)
import { terrainReliefArray, terrainReliefLayer, type TerrainReliefLayerRecord } from "../relief/TerrainReliefLayers.js"; // 22.10 (7.47)
import { isHdTextureContainer, parseHdTexture, type HdCompressedTexture } from "../data/HdTextureContainer.js"; // 23.10 (7.48)
import { compressedLayerArray, hdWorldTexturesActive, withHdWorldTexture } from "../data/HdWorldTextures.js"; // 23.10 (7.48)
import {
  injectTerrainEnvironmentVertex, loadTerrainCube, terrainEnvironmentFragmentBody, terrainEnvironmentFragmentHead,
  terrainEnvironmentPlan, terrainEnvironmentUniforms, type TerrainSplatEnvironment,
} from "./TerrainEnvironment.js"; // 15.11 (7.16)
import { TERRAIN_SUN_TERM, injectTerrainChannelSaturation } from "./TerrainLightSaturation.js"; // 15.11 (7.07)

/** Ground textures are republished at this size so one array can hold all of a tile's layers. */
const LAYER_SIZE = 256;
const MAX_LAYERS = 32;
/**
 * 05.10-A7b-7 (7.16): the sides a `terrain-splat-v2` tile may give its layer array in `splat.json`'s
 * `layerSize` (512 only when one of its ground textures has at least 512² pixels; none of the 336
 * sampled in this client does). Anything else — an older gateway names none — is the 256 it always was.
 */
const LAYER_SIZES: ReadonlySet<number> = new Set([256, 512]);
/**
 * 05.10-A7b-7 (M-A7b-1): the splat generation this client reads, as `?v=` on the two files whose
 * bytes changed (`splat.json`, `alpha.png`). The route matches the path only, so an older gateway
 * answers the same request with its own files: RGB alpha (no baked shadow: alpha 255 reads as lit)
 * and no `layerSize` (256) — the ground it drew before.
 * 15.11 (7.16): 3 — `splat.json` may name cube maps and reflecting chunks (TerrainEnvironment.ts); a new
 * query so a cached v2 answer is not taken for one.
 */
export const TERRAIN_SPLAT_CLIENT_VERSION = 3;

/** 05.10-A7b-7 (7.16): the layer array side a splat.json asks for; 256 unless it names 256 or 512. */
export function terrainSplatLayerSize(value: unknown): number {
  const size = (value as { layerSize?: unknown } | null)?.layerSize;
  return typeof size === "number" && LAYER_SIZES.has(size) ? size : LAYER_SIZE;
}

/**
 * 05.10-A7b-7 (7.06): how strongly the baked `MCSH` shadow darkens the ground, shared by every
 * terrain program (one uniform object, set on a lighting-quality change, never per frame).
 */
const TERRAIN_BAKED_SHADOW = { value: 1 };

/**
 * 05.10-A7b-7 (7.06): the classic path (lighting quality 0, no shadow pass) draws the client's baked
 * shadow at full strength; the enhanced and cinematic presets keep the owner's look — their own
 * cascaded sun shadow, no baked term on top (the client takes `min(baked, dynamic)`, never the
 * product, and the presets were tuned without it). Calibrated against the original in 14.25.
 * 05.10-7.20: the comparison level (3) is classic too, and it also runs the shadow pass.
 * 05.10 review 7.20: there the cascades' term folds into the baked one as the client's does —
 * `min(baked, dynamic)` on the albedo, the sun unshadowed (`injectTerrainShadowFold`).
 */
export function terrainBakedShadowStrength(lightingQuality: number): number {
  return lightingClassicLook(lightingQuality) ? 1 : 0; // 05.10-7.20: and the comparison level
}

/** 05.10-A7b-7 (7.06): sets the shared strength (0..1) every terrain program reads. */
export function setTerrainBakedShadowStrength(strength: number): void {
  TERRAIN_BAKED_SHADOW.value = Number.isFinite(strength) ? Math.min(1, Math.max(0, strength)) : 1;
}

/** 05.10-A7b-7: the current shared strength (tests and diagnostics). */
export function terrainBakedShadowStrengthValue(): number {
  return TERRAIN_BAKED_SHADOW.value;
}

/**
 * 05.10-A7b-7D (7.16 D): how much of the ground's specular term is drawn, shared by every terrain
 * program that has one (only tiles loaded with the `terrainSpecular` render switch on). The client
 * draws it when the `specular` CVar is set and pixel shaders are available (0x0078DE60 sets bit
 * 0x08000000 of 0x00CD774C; 0x007BD8A0 turns it into the per-frame terrain flag) — the classic path
 * here; the enhanced and cinematic presets keep their look.
 */
const TERRAIN_SPECULAR = { value: 1 };
/**
 * 05.10-A7b-7D: the exponent — benilla's reading of 1.12 (`terrain.wgsl`). 05.10 review 7.16 B/D:
 * Wow.exe's `c[27].w` is the same 20.0 (the float at 0x00A3FFF0, stored at 0x007CFE5C); `c[27].rgb`
 * is the scene light's accumulated specular colour (0x008355D0, from the source light's +0x48 in
 * 0x00834F60), zero without a light.
 * 13.10 7.16: and the world light's specular is Light band 9 — 0x007816F0, every frame, writes the
 * world light (`*0x00CE04A8`) from the sky state at 0x00D38B00 (0x007ECEF0): ambient +0x88 from
 * +0x1AC (band 1), diffuse +0x94 from +0x1A8 (band 0), specular +0xA0 from +0xF8 = 0x00D38BF8, the
 * sampled block's band 9 (the bodies' colour), each byte × 1/255; the terrain constants (0x007CFBE0)
 * accumulate that light (sub-object +0x58: specular at its +0x48 = +0xA0) into c[27].
 */
export const TERRAIN_SPECULAR_EXPONENT = 20;

/** 13.10 7.16: `c[27].rgb`, display space 0–1, shared by every terrain program with the glint. */
const TERRAIN_SPECULAR_COLOUR = { value: new THREE.Color(1, 1, 1) };

/**
 * 13.10 7.16: sets `c[27].rgb` from the light sample's band 9 (packed 0xRRGGBB); without the v5
 * channels (an older gateway) the sun's diffuse band stands in, as before. Numbers, not a colour to
 * decode: the program adds them in display space, as the client's framebuffer does.
 */
export function setTerrainSpecularColour(band9: number | undefined, fallback: { r: number; g: number; b: number }): void {
  const colour = TERRAIN_SPECULAR_COLOUR.value;
  if (band9 !== undefined && Number.isFinite(band9)) {
    const value = band9 & 0xffffff;
    colour.r = ((value >> 16) & 0xff) / 255;
    colour.g = ((value >> 8) & 0xff) / 255;
    colour.b = (value & 0xff) / 255;
    return;
  }
  colour.r = Number.isFinite(fallback.r) ? fallback.r : 0;
  colour.g = Number.isFinite(fallback.g) ? fallback.g : 0;
  colour.b = Number.isFinite(fallback.b) ? fallback.b : 0;
}

/** 13.10 7.16: the current `c[27].rgb` (tests and diagnostics). */
export function terrainSpecularColourValue(): readonly [number, number, number] {
  const colour = TERRAIN_SPECULAR_COLOUR.value;
  return [colour.r, colour.g, colour.b];
}

/** 05.10-A7b-7D: full on the classic path, none on the presets. */
export function terrainSpecularStrength(lightingQuality: number): number {
  return lightingClassicLook(lightingQuality) ? 1 : 0; // 05.10-7.20: and the comparison level
}

/** 05.10-A7b-7D: sets the shared strength (0..1); a broken value turns the term off. */
export function setTerrainSpecularStrength(strength: number): void {
  TERRAIN_SPECULAR.value = Number.isFinite(strength) ? Math.min(1, Math.max(0, strength)) : 0;
}

/** 05.10-A7b-7D: the current shared strength (tests and diagnostics). */
export function terrainSpecularStrengthValue(): number {
  return TERRAIN_SPECULAR.value;
}

/** 23.10 (7.48): whether a newly loaded tile would draw the ground's specular glint (the switch on, a strength above 0). */
export function terrainGlintDrawn(): boolean {
  return renderSwitches.terrainSpecular && TERRAIN_SPECULAR.value > 0;
}

/**
 * 05.10-A7b-7D: the specular masks a `terrain-splat-v2` splat.json names — one 40-hex id or null per
 * layer, at least one id — or undefined (an older gateway, a tile without `_s` textures, a bad list).
 */
export function terrainSplatSpecularMasks(value: unknown, layerCount: number): (string | null)[] | undefined {
  const list = (value as { specular?: unknown } | null)?.specular;
  if (!Array.isArray(list) || list.length !== layerCount) return undefined;
  if (!list.every((id) => id === null || (typeof id === "string" && /^[0-9a-f]{40}$/.test(id)))) return undefined;
  return list.some((id) => id !== null) ? list as (string | null)[] : undefined;
}
/**
 * How often a ground texture repeats across a whole tile. A tile is 16 chunks wide, so this is
 * eight repeats per chunk — roughly one texture every four metres, the density the original
 * client draws at. Raising it makes the ground busier, lowering it makes it smoother.
 */
export const SPLAT_REPEAT = 16 * 8;

export interface TerrainSplat {
  /**
   * 23.10 (7.48): compressed (BC7, 512² a layer) when the tile was loaded with "Sharp world textures" («Чёткие текстуры
   * мира»).
   */
  layers: THREE.DataArrayTexture | THREE.CompressedArrayTexture;
  alpha: THREE.Texture;
  index: THREE.Texture;
  /**
   * `MCCV`, the colour the artist painted on the ground, on the tile's own vertex grid.
   *
   * Absent on 3,550 of the world's 5,744 tiles — everything outside WotLK — and that absence is
   * the neutral answer, not black.
   */
  colours?: THREE.Texture;
  /**
   * 05.10-A7b-7D (7.16 D): the layers' alpha holds their `_s.blp` specular masks (255 where a layer
   * has none). Only when the `terrainSpecular` render switch was on as the tile loaded.
   */
  specular?: boolean;
  /**
   * 22.10 (7.47): the layers' relief maps (TerrainReliefDerive.ts: RG normal, B height), one per
   * layer slot at half the side — present while "Ground volume" («Объём земли») is wanted (terrainReliefWanted).
   * Set as the tile loads, or later on a `get` when the leaf is turned on; removed when it is off.
   */
  relief?: THREE.DataArrayTexture;
  /** 15.11 (7.16): the environment cube maps and the chunks that reflect them (Wow.exe's `_env` programs). */
  environment?: TerrainSplatEnvironment;
}

export interface TerrainSplatStats {
  readonly resident: number;
  readonly failed: number;
  readonly active: number;
  /** Bytes in successfully decoded, shared RGBA layer pixel arrays only. */
  readonly decodedLayerBytes: number;
  /** Number of unique layer ids retained in the request/result promise cache. */
  readonly layerRequestEntries: number;
}

interface LayerRecord extends TerrainReliefLayerRecord { // 22.10 (7.47): and its relief map
  readonly id: string;
  readonly promise: Promise<Uint8ClampedArray>;
  pixels?: Uint8ClampedArray;
  leases: number;
}

/** 23.10 (7.48): one ground texture's compressed HD copy, shared by id; undefined when the gateway has none. */
interface HdLayerRecord {
  readonly id: string;
  readonly promise: Promise<HdCompressedTexture | undefined>;
  texture?: HdCompressedTexture;
  leases: number;
}

/** 23.10 (7.48): the side and level count of an HD ground layer (the gateway's 256 × 2, a full chain). */
const HD_LAYER_SIZE = LAYER_SIZE * 2;

interface TerrainSplatTileRecord {
  readonly splat: TerrainSplat;
  /** 23.10 (7.48): mutable — an HD tile leases its original layers only when a relief map needs them. */
  readonly layers: Map<string, LayerRecord>;
  /** 23.10 (7.48): the compressed HD layers an HD tile was built from (empty otherwise). */
  readonly hdLayers: ReadonlyMap<string, HdLayerRecord>;
  /** Every loader handle is owned even if a non-standard loader resolves with a different object. */
  readonly textures: Set<THREE.Texture>;
  /** 22.10 (7.47): what a relief map attached after the load needs: the layers and masks in slot order. */
  readonly layerIds: readonly string[];
  readonly maskIds: readonly (string | null)[] | undefined;
  readonly layerSize: number;
  /** 22.10 (7.47): a relief derivation for this tile is running, or failed (not retried while resident). */
  relief?: "pending" | "failed";
  /** 25.10 (7.47): the relief source revision `splat.relief` (or the running derivation) was made under. */
  reliefSource?: number;
}

interface TerrainSplatRequest {
  readonly key: string;
  readonly epoch: number;
  readonly layers: Map<string, LayerRecord>;
  readonly hdLayers: Map<string, HdLayerRecord>; // 23.10 (7.48)
  readonly textures: Set<THREE.Texture>;
  cancelled: boolean;
}

/**
 * The ingredients the terrain shader blends per tile: every ground texture the tile uses stacked
 * into one array, the alpha maps that fade between them, and the per-chunk list naming which four
 * of the array's layers a chunk draws with.
 */
export class TerrainSplatClient {
  onStatus: ((message: string, error: boolean) => void) | undefined;
  readonly #baseUrl: string;
  readonly #tiles = new Map<string, TerrainSplatTileRecord | null>();
  readonly #requests = new Map<string, TerrainSplatRequest>();
  /** Present after the first production active-set update; absent preserves direct-get compatibility. */
  #activeKeys: Set<string> | undefined;
  /** Neighbouring tiles share one decoded record while at least one tile/request leases it. */
  readonly #layers = new Map<string, LayerRecord>();
  /** 23.10 (7.48): the compressed HD ground layers, shared like {@link #layers}. */
  readonly #hdLayers = new Map<string, HdLayerRecord>();
  /** Texture.dispose dispatches an event repeatedly, so ownership needs its own exact-once guard. */
  readonly #disposedTextures = new WeakSet<THREE.Texture>();
  #decodedLayerBytes = 0;
  #reliefBytes = 0; // 22.10 (7.47)
  #epoch = 0;
  #disposed = false;
  /**
   * 05.10-A7b-0 1.24: a tile whose request failed (anything but the 404 of 7.23) is asked again
   * after 2 s, 8 s and 30 s instead of keeping bare ground until it leaves the active set.
   */
  readonly #failures: RetryLadder<string>;

  /** `now` (05.10-A7b-0 1.24) is the retry ladder's clock; tests inject their own. */
  constructor(gatewayWebSocketUrl: string, now?: () => number) {
    const url = new URL(gatewayWebSocketUrl);
    url.protocol = url.protocol === "wss:" || url.protocol === "https:" ? "https:" : "http:";
    this.#baseUrl = url.origin;
    this.#failures = new RetryLadder<string>(undefined, now);
  }

  /** 05.10-A7b-9 (7.18): tiles drawn without their splat until a retry lands (1.24). */
  get retrying(): number {
    return this.#failures.retryingCount();
  }

  get stats(): TerrainSplatStats {
    let resident = 0;
    let failed = 0;
    for (const tile of this.#tiles.values()) {
      if (tile === null) failed++;
      else resident++;
    }
    return Object.freeze({
      resident,
      failed: failed + this.#failures.size, // 05.10-A7b-0 1.24: waiting for a retry or out of them
      active: this.#requests.size,
      decodedLayerBytes: this.#decodedLayerBytes,
      layerRequestEntries: this.#layers.size,
    });
  }

  /** Counts decoded shared pixels, per-tile copies, and each retained logical texture allocation. */
  visitRetainedResources(visitor: RetainedResourceVisitor): void {
    for (const [id, layer] of this.#layers) {
      if (layer.pixels) visitor.referenceCpu(`terrain-splat-layer:${id}`, layer.pixels);
      if (layer.reliefBytes) visitor.referenceCpu(`terrain-relief-layer:${id}`, layer.reliefBytes); // 22.10 (7.47)
    }
    for (const [id, layer] of this.#hdLayers) { // 23.10 (7.48)
      if (layer.texture) for (const level of layer.texture.levels) visitor.referenceCpu(`terrain-hd-layer:${id}`, level.data);
    }
    for (const tile of this.#tiles.values()) {
      if (!tile) continue;
      const layers = tile.splat.layers;
      if (layers instanceof THREE.CompressedArrayTexture) { // 23.10 (7.48): the joined levels are the CPU copy
        for (const level of layers.mipmaps) visitor.referenceCpu(tile, level.data);
      } else if (layers.image.data) {
        visitor.referenceCpu(tile, layers.image.data);
      }
      const relief = tile.splat.relief; // 22.10 (7.47)
      if (relief?.image.data) visitor.referenceCpu(relief, relief.image.data);
      for (const texture of tile.textures) visitor.referenceGpuTexture(tile, texture);
    }
    for (const request of this.#requests.values()) {
      for (const texture of request.textures) {
        if (!this.#disposedTextures.has(texture)) visitor.referenceGpuTexture(request, texture);
      }
    }
  }

  /** Makes the tile cache exactly the renderer's retained footprint (visible, prepared and recent). */
  setActiveTiles(map: number | undefined, grids: Iterable<TerrainGrid>): void {
    if (this.#disposed) return;
    const active = new Set<string>();
    if (map !== undefined) {
      for (const grid of grids) active.add(`${map}/${grid.x}/${grid.y}`);
    }
    this.#activeKeys = active;
    this.#failures.retain(active); // 05.10-A7b-0 1.24: a tile that comes back starts a new ladder
    for (const [key, request] of this.#requests) {
      if (!active.has(key)) this.#cancelRequest(request);
    }
    for (const key of this.#tiles.keys()) {
      if (!active.has(key)) this.#evict(key);
    }
  }

  /** Returns the tile's splat once it has loaded, and starts the download the first time. */
  get(map: number, grid: TerrainGrid): TerrainSplat | undefined {
    const key = `${map}/${grid.x}/${grid.y}`;
    const tile = this.#tiles.get(key);
    if (tile) {
      this.#syncRelief(key, tile); // 22.10 (7.47)
      return tile.splat;
    }
    if (this.#disposed || tile === null || this.#requests.has(key)) return undefined;
    if (this.#activeKeys !== undefined && !this.#activeKeys.has(key)) return undefined;
    if (!this.#failures.ready(key)) return undefined; // 05.10-A7b-0 1.24: waiting for its retry
    const request: TerrainSplatRequest = {
      key,
      epoch: this.#epoch,
      layers: new Map(),
      hdLayers: new Map(), // 23.10 (7.48)
      textures: new Set(),
      cancelled: false,
    };
    this.#requests.set(key, request);
    void this.#load(map, grid, request);
    return undefined;
  }

  /** Cancels every logical request and releases all resident CPU/GPU ownership. */
  dispose(): void {
    this.#epoch++;
    this.#disposed = true;
    this.#activeKeys = new Set();
    this.#failures.reset(); // 05.10-A7b-0 1.24
    for (const request of [...this.#requests.values()]) this.#cancelRequest(request);
    for (const key of [...this.#tiles.keys()]) this.#evict(key);
    this.onStatus = undefined;
  }

  #isCurrent(request: TerrainSplatRequest): boolean {
    return !this.#disposed
      && !request.cancelled
      && request.epoch === this.#epoch
      && this.#requests.get(request.key) === request
      && (this.#activeKeys === undefined || this.#activeKeys.has(request.key));
  }

  #cancelRequest(request: TerrainSplatRequest): void {
    if (request.cancelled) return;
    request.cancelled = true;
    if (this.#requests.get(request.key) === request) this.#requests.delete(request.key);
    this.#disposeRequestTextures(request);
    this.#releaseRequestLayers(request);
  }

  #evict(key: string): void {
    const tile = this.#tiles.get(key);
    if (tile === undefined) return;
    this.#tiles.delete(key);
    if (!tile) return;
    for (const texture of tile.textures) this.#disposeTexture(texture);
    for (const layer of tile.layers.values()) this.#releaseLayer(layer);
    for (const layer of tile.hdLayers.values()) this.#releaseHdLayer(layer); // 23.10 (7.48)
  }

  #disposeTexture(texture: THREE.Texture): void {
    if (this.#disposedTextures.has(texture)) return;
    this.#disposedTextures.add(texture);
    try { texture.dispose(); } catch { /* best-effort release must continue through every sibling */ }
  }

  #trackTexture(request: TerrainSplatRequest, texture: THREE.Texture): void {
    if (!this.#isCurrent(request)) {
      this.#disposeTexture(texture);
      return;
    }
    request.textures.add(texture);
  }

  #disposeRequestTextures(request: TerrainSplatRequest): void {
    for (const texture of request.textures) this.#disposeTexture(texture);
    request.textures.clear();
  }

  #releaseRequestLayers(request: TerrainSplatRequest): void {
    for (const layer of request.layers.values()) this.#releaseLayer(layer);
    request.layers.clear();
    for (const layer of request.hdLayers.values()) this.#releaseHdLayer(layer); // 23.10 (7.48)
    request.hdLayers.clear();
  }

  /** 23.10 (7.48): one lease of an HD ground layer; the last one forgets it. */
  #releaseHdLayer(layer: HdLayerRecord): void {
    layer.leases--;
    if (layer.leases !== 0 || this.#hdLayers.get(layer.id) !== layer) return;
    this.#hdLayers.delete(layer.id);
    delete layer.texture;
  }

  /**
   * 23.10 (7.48): the compressed HD copy of one ground layer, shared by id. The answer is the gateway's `WHT1`
   * container (512², a full BC7 chain) or, when it holds no copy, the original PNG — then undefined, and the tile
   * takes the original path. A malformed container is undefined too (the original is never worse than a guess).
   */
  #acquireHdLayer(id: string): HdLayerRecord {
    let layer = this.#hdLayers.get(id);
    if (!layer) {
      const url = withHdWorldTexture(withGeneration(`${this.#baseUrl}/terrain-layer/${id}.png`));
      const promise = (async () => {
        const response = await fetch(url);
        if (!response.ok) return undefined;
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (!isHdTextureContainer(bytes)) return undefined;
        const texture = parseHdTexture(bytes);
        return texture && texture.width === HD_LAYER_SIZE && texture.height === HD_LAYER_SIZE ? texture : undefined;
      })().catch(() => undefined);
      const record: HdLayerRecord = { id, promise, leases: 0 };
      layer = record;
      this.#hdLayers.set(id, record);
      void promise.then((texture) => {
        if (texture && this.#hdLayers.get(id) === record) record.texture = texture;
      });
    }
    layer.leases++;
    return layer;
  }

  /**
   * 23.10 (7.48): a tile's ground as compressed HD layers, or undefined when any layer has no HD copy (the whole
   * tile then takes the original path: one array holds one format).
   */
  async #hdLayerArray(layers: readonly string[], request: TerrainSplatRequest): Promise<THREE.CompressedArrayTexture | undefined> {
    for (const id of new Set(layers)) request.hdLayers.set(id, this.#acquireHdLayer(id));
    const textures = await Promise.all(layers.map((id) => request.hdLayers.get(id)!.promise));
    const missing = layers.filter((_, slot) => textures[slot] === undefined);
    const array = missing.length === 0 ? compressedLayerArray(textures as HdCompressedTexture[]) : undefined;
    // Diagnostics: which tiles took the HD array, and which layer sent a tile back to its originals.
    if (array) this.#hdTiles.hd++;
    else {
      this.#hdTiles.fallback++;
      for (const id of missing) this.#hdTiles.missingLayers.add(id);
    }
    return array;
  }

  /** 23.10 (7.48): tiles built from compressed HD layers, tiles that fell back, and the layer ids that lacked a copy. */
  readonly #hdTiles = { hd: 0, fallback: 0, missingLayers: new Set<string>() };

  /** 23.10 (7.48): {@link #hdTiles}, for the bench and diagnostics. */
  get hdTileStats(): { hd: number; fallback: number; missingLayers: string[] } {
    return { hd: this.#hdTiles.hd, fallback: this.#hdTiles.fallback, missingLayers: [...this.#hdTiles.missingLayers] };
  }

  /**
   * 23.10 (7.48): "Sharp world textures" («Чёткие текстуры мира») changed — every resident tile is dropped and loads
   * again the other way. The renderer calls this after it has detached every terrain material (`clearTerrain`), so
   * nothing draws a released array.
   */
  reloadTiles(): void {
    if (this.#disposed) return;
    this.#epoch++;
    for (const request of [...this.#requests.values()]) this.#cancelRequest(request);
    for (const key of [...this.#tiles.keys()]) this.#evict(key);
    this.#failures.reset();
  }

  #releaseLayer(layer: LayerRecord): void {
    layer.leases--;
    if (layer.leases !== 0 || this.#layers.get(layer.id) !== layer) return;
    this.#layers.delete(layer.id);
    if (layer.pixels) {
      this.#decodedLayerBytes -= layer.pixels.byteLength;
      delete layer.pixels;
    }
    // 22.10 (7.47): a late relief answer finds the record released and keeps nothing.
    if (layer.reliefBytes) this.#reliefBytes -= layer.reliefBytes.byteLength;
    delete layer.reliefBytes;
    delete layer.relief;
  }

  /** The tile's own RGBA layer array out of the shared decoded layers (and its specular masks), mipmapped by the GPU. */
  #originalLayerArray(
    request: TerrainSplatRequest, pixels: readonly Uint8ClampedArray[], masked: readonly (Uint8ClampedArray | undefined)[] | undefined,
    layerSize: number, count: number,
  ): THREE.DataArrayTexture {
    const data = new Uint8Array(layerSize * layerSize * 4 * count);
    for (let layer = 0; layer < pixels.length; layer++) data.set(pixels[layer]!, layer * layerSize * layerSize * 4);
    // 05.10-A7b-7D: each mask's grey into its layer's alpha, in this tile's own copy (the decoded
    // layers are shared between tiles); a layer without one stays opaque — full mask, as the
    // client's textures without alpha read. No new memory: the array was RGBA already.
    if (masked) {
      const texels = layerSize * layerSize;
      for (let layer = 0; layer < masked.length; layer++) {
        const mask = masked[layer];
        const offset = layer * texels * 4 + 3;
        if (mask) for (let texel = 0; texel < texels; texel++) data[offset + texel * 4] = mask[texel * 4]!;
        else for (let texel = 0; texel < texels; texel++) data[offset + texel * 4] = 255;
      }
    }
    const array = new THREE.DataArrayTexture(data, layerSize, layerSize, count);
    this.#trackTexture(request, array);
    array.format = THREE.RGBAFormat;
    array.type = THREE.UnsignedByteType;
    array.colorSpace = THREE.SRGBColorSpace;
    array.wrapS = THREE.RepeatWrapping;
    array.wrapT = THREE.RepeatWrapping;
    array.minFilter = THREE.LinearMipmapLinearFilter;
    array.magFilter = THREE.LinearFilter;
    array.generateMipmaps = true;
    array.needsUpdate = true;
    return array;
  }

  async #load(map: number, grid: TerrainGrid, request: TerrainSplatRequest): Promise<void> {
    let installed = false;
    try {
      const base = `${this.#baseUrl}/terrain-splat/${map}/${grid.x}/${grid.y}`;
      const response = await fetch(withGeneration(`${base}?v=${TERRAIN_SPLAT_CLIENT_VERSION}`)); // 05.10-A7b-7
      // 7.23: 404 is the gateway saying this tile has nothing to paint (a stub under a dungeon, a
      // map with no ADT) — final and not an error, so it is remembered like one but not reported.
      if (response.status === 404) {
        if (this.#isCurrent(request)) {
          this.#failures.clear(request.key); // 05.10-A7b-0 1.24
          this.#tiles.set(request.key, null);
        }
        return;
      }
      if (!response.ok) throw new Error(`Terrain splat gateway returned ${response.status}`);
      const value: unknown = await response.json();
      if (!this.#isCurrent(request)) return;
      const layers = (value as { layers?: unknown }).layers;
      if (!Array.isArray(layers) || layers.length === 0 || layers.length > MAX_LAYERS
        || !layers.every((id) => typeof id === "string" && /^[0-9a-f]{40}$/.test(id))) {
        throw new Error("Terrain splat gateway returned an invalid layer list");
      }

      const painted = (value as { mccv?: unknown }).mccv === true;
      const layerSize = terrainSplatLayerSize(value); // 05.10-A7b-7 (7.16)
      // 23.10 (7.48): "Sharp world textures" («Чёткие текстуры мира») — the ground from the world set's compressed ×2
      // layers when every one of them has a copy (a 256 array only), and only where the specular glint is not drawn
      // (the presets: strength 0): the HD layers are opaque, the glint reads the `_s` masks from the original layers'
      // alpha (with the mask in BC7's alpha the colour lost 1.7 % sharpness). The originals are still leased when a
      // relief map wants them: it derives from them, at their scale.
      const tryHd = hdWorldTexturesActive() && layerSize === LAYER_SIZE && !terrainGlintDrawn();
      const hdArray = tryHd ? this.#hdLayerArray(layers as string[], request).catch(() => undefined) : undefined;
      const originalPixels = (): Promise<Uint8ClampedArray[]> => {
        for (const id of new Set(layers)) if (!request.layers.has(id)) request.layers.set(id, this.#acquireLayer(id, layerSize));
        return Promise.all(layers.map((id) => request.layers.get(id)!.promise));
      };
      if (!tryHd || terrainReliefWanted()) for (const id of new Set(layers)) request.layers.set(id, this.#acquireLayer(id, layerSize));
      // 05.10-A7b-7D (7.16 D): masks only while the switch is on — off, nothing more is fetched.
      const masks = renderSwitches.terrainSpecular ? terrainSplatSpecularMasks(value, layers.length) : undefined;
      if (masks) {
        for (const id of masks) if (id !== null && !request.layers.has(id)) request.layers.set(id, this.#acquireLayer(id, layerSize));
      }
      // A mask that will not load costs the tile its glint, never its ground.
      const maskPixels = masks
        ? Promise.all(masks.map((id) => (id === null ? undefined : request.layers.get(id)!.promise))).catch(() => undefined)
        : Promise.resolve(undefined);
      // 15.11 (7.16): the environment cube maps; one that will not load costs the tile its reflection,
      // never its ground (the chunk then draws its flat layer 0, as before).
      const environmentPlan = terrainEnvironmentPlan(value, layers.length);
      const environment: Promise<TerrainSplatEnvironment | undefined> = environmentPlan
        ? Promise.all(environmentPlan.cubes.map(async ({ id }) => {
          const cube = await loadTerrainCube(withGeneration(`${this.#baseUrl}/terrain-layer/${id}.png`));
          this.#trackTexture(request, cube);
          return cube;
        })).then((cubes) => ({
          cubes, cubeLayers: environmentPlan.cubes.map(({ layer }) => layer), chunkRows: environmentPlan.chunkRows,
        }), () => undefined)
        : Promise.resolve(undefined);
      const results = await Promise.allSettled([
        hdArray === undefined ? originalPixels() : (async (): Promise<Uint8ClampedArray[] | THREE.CompressedArrayTexture> => {
          // 23.10 (7.48): the HD array, or — some layer has no copy — the originals after all.
          const hd = await hdArray;
          if (hd) {
            this.#trackTexture(request, hd);
            return hd;
          }
          for (const layer of request.hdLayers.values()) this.#releaseHdLayer(layer);
          request.hdLayers.clear();
          return originalPixels();
        })(),
        // 05.10-A7b-7 (7.06): RGBA since v2 — its alpha is the baked shadow (see #loadBitmapTexture).
        this.#loadTexture(request, withGeneration(`${base}/alpha.png?v=${TERRAIN_SPLAT_CLIENT_VERSION}`)),
        this.#loadTexture(request, withGeneration(`${base}/index.png`)),
        painted ? this.#loadTexture(request, withGeneration(`${base}/mccv.png`)) : Promise.resolve(undefined),
        maskPixels, // 05.10-A7b-7D
        environment, // 15.11 (7.16)
      ]);
      const failure = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
      if (failure) throw failure.reason;
      if (!this.#isCurrent(request)) return;
      const ground = (results[0] as PromiseFulfilledResult<Uint8ClampedArray[] | THREE.CompressedArrayTexture>).value;
      const alpha = (results[1] as PromiseFulfilledResult<THREE.Texture>).value;
      const index = (results[2] as PromiseFulfilledResult<THREE.Texture>).value;
      const colours = (results[3] as PromiseFulfilledResult<THREE.Texture | undefined>).value;
      const masked = (results[4] as PromiseFulfilledResult<(Uint8ClampedArray | undefined)[] | undefined>).value;
      const reflection = (results[5] as PromiseFulfilledResult<TerrainSplatEnvironment | undefined>).value; // 15.11 (7.16)
      const array = ground instanceof THREE.CompressedArrayTexture ? ground // 23.10 (7.48): set up by compressedLayerArray
        : this.#originalLayerArray(request, ground, masked, layerSize, layers.length);

      // The alpha maps carry no mipmaps on purpose: at a coarse level a chunk shrinks to a single
      // texel and starts bleeding its blend into the chunk next door.
      alpha.minFilter = THREE.LinearFilter;
      alpha.magFilter = THREE.LinearFilter;
      alpha.generateMipmaps = false;
      alpha.wrapS = THREE.ClampToEdgeWrapping;
      alpha.wrapT = THREE.ClampToEdgeWrapping;
      alpha.needsUpdate = true;

      // The layer list must be read exactly, never interpolated between neighbouring chunks.
      index.minFilter = THREE.NearestFilter;
      index.magFilter = THREE.NearestFilter;
      index.generateMipmaps = false;
      index.wrapS = THREE.ClampToEdgeWrapping;
      index.wrapT = THREE.ClampToEdgeWrapping;
      index.needsUpdate = true;

      if (colours) {
        // One texel per vertex of the mesh, read as data rather than as colour: the shader has to
        // do its own conversion, because this is a multiplier that reaches 2.0 and the sRGB decode
        // is only defined up to 1.
        colours.minFilter = THREE.LinearFilter;
        colours.magFilter = THREE.LinearFilter;
        colours.generateMipmaps = false;
        colours.wrapS = THREE.ClampToEdgeWrapping;
        colours.wrapT = THREE.ClampToEdgeWrapping;
        colours.colorSpace = THREE.NoColorSpace;
        colours.needsUpdate = true;
      }

      // 22.10 (7.47): "Ground volume" («Объём земли») — the relief maps join the tile before it is handed out, so its
      // first program already has them (no recompile once it is drawn). A map that fails costs the
      // tile its relief, never its ground.
      const maskIds = masks && masked ? masks : undefined;
      const reliefSource = terrainReliefSourceRevision(); // 25.10 (7.47)
      const relief = terrainReliefWanted() && this.#isCurrent(request)
        ? await this.#buildRelief(layers as string[], maskIds, layerSize).catch(() => undefined)
        : undefined;
      if (relief) this.#trackTexture(request, relief);
      if (!this.#isCurrent(request)) return;
      const splat: TerrainSplat = {
        layers: array, alpha, index, ...(colours ? { colours } : {}),
        ...(masked && !(array instanceof THREE.CompressedArrayTexture) ? { specular: true } : {}), // 05.10-A7b-7D; 23.10 (7.48)
        ...(relief ? { relief } : {}), // 22.10 (7.47)
        ...(reflection ? { environment: reflection } : {}), // 15.11 (7.16)
      };
      const tile: TerrainSplatTileRecord = {
        splat,
        layers: new Map(request.layers),
        hdLayers: new Map(request.hdLayers), // 23.10 (7.48)
        textures: new Set(request.textures),
        layerIds: layers as string[], maskIds, layerSize, // 22.10 (7.47)
        reliefSource, // 25.10 (7.47)
      };
      request.layers.clear();
      request.hdLayers.clear(); // 23.10 (7.48)
      request.textures.clear();
      this.#failures.clear(request.key); // 05.10-A7b-0 1.24
      this.#tiles.set(request.key, tile);
      installed = true;
      this.#reportStatus(`Terrain splat: ${[...this.#tiles.values()].filter(Boolean).length} тайлов`, false);
    } catch (error) {
      if (this.#isCurrent(request)) {
        // 05.10-A7b-0 1.24: no `null` (that was final until the tile left the active set); the
        // ladder holds `get` off for 2 s / 8 s / 30 s and gives up after the fourth failure.
        this.#failures.failed(request.key);
        this.#reportStatus(error instanceof Error ? error.message : String(error), true);
      }
    } finally {
      if (!installed) {
        this.#disposeRequestTextures(request);
        this.#releaseRequestLayers(request);
      }
      if (this.#requests.get(request.key) === request) this.#requests.delete(request.key);
    }
  }

  /**
   * 22.10 (7.47): one tile's relief array from the shared per-layer maps (derived once per layer id
   * in the relief worker, with the layer's `_s` mask where the tile has one). Undefined if a layer
   * it needs is no longer held.
   */
  async #buildRelief(
    layerIds: readonly string[], maskIds: readonly (string | null)[] | undefined, layerSize: number,
  ): Promise<THREE.DataArrayTexture | undefined> {
    const recordKey = (id: string) => (layerSize === LAYER_SIZE ? id : `${id}@${layerSize}`);
    const maps = await Promise.all(layerIds.map(async (id, slot) => {
      const layer = this.#layers.get(recordKey(id));
      if (!layer) return undefined;
      const maskId = maskIds?.[slot];
      const mask = maskId ? this.#layers.get(recordKey(maskId)) : undefined;
      return terrainReliefLayer(layer, layerSize, mask?.promise, (bytes) => {
        if (this.#layers.get(layer.id) !== layer || layer.leases <= 0) return false;
        this.#reliefBytes += bytes;
        return true;
      }, { baseUrl: this.#baseUrl, layerId: id }, (bytes) => { this.#reliefBytes -= bytes; }); // 25.10 (7.47): neural maps
    }));
    if (maps.some((map) => map === undefined)) return undefined;
    return terrainReliefArray(maps as Uint8Array[], layerSize);
  }

  /**
   * 22.10 (7.47): a resident tile follows the leaf — gets its relief when wanted (once; a failure is
   * not retried while it stays resident), releases it when not. The renderer unbinds the materials
   * before it turns the leaf off, so a released array is never drawn.
   */
  #syncRelief(key: string, tile: TerrainSplatTileRecord): void {
    if (!terrainReliefWanted()) {
      const relief = tile.splat.relief;
      if (relief) {
        delete tile.splat.relief;
        tile.textures.delete(relief);
        this.#disposeTexture(relief);
      }
      if (tile.relief === "failed") delete tile.relief;
      return;
    }
    // 25.10 (7.47): the source changed ("Neural volume", «Нейросетевой объём»): the map goes, the renderer has already
    // unbound it.
    const source = terrainReliefSourceRevision();
    if (tile.reliefSource !== source && tile.relief !== "pending") {
      const relief = tile.splat.relief;
      if (relief) {
        delete tile.splat.relief;
        tile.textures.delete(relief);
        this.#disposeTexture(relief);
      }
      delete tile.relief;
    }
    if (tile.splat.relief || tile.relief !== undefined) return;
    tile.relief = "pending";
    tile.reliefSource = source;
    // 23.10 (7.48): an HD tile loaded without relief holds no original layers; the relief derives from them (its
    // scale in world units is the original's), so the tile leases them now and releases them with itself.
    for (const id of tile.layerIds) {
      if (!tile.layers.has(id)) tile.layers.set(id, this.#acquireLayer(id, tile.layerSize));
    }
    const epoch = this.#epoch;
    const settle = (relief: THREE.DataArrayTexture | undefined) => {
      const current = this.#tiles.get(key) === tile && epoch === this.#epoch && !this.#disposed;
      if (relief && current && terrainReliefWanted() && !tile.splat.relief) {
        delete tile.relief;
        tile.textures.add(relief);
        tile.splat.relief = relief;
        return;
      }
      if (relief) this.#disposeTexture(relief);
      if (current) {
        if (relief || !terrainReliefWanted()) delete tile.relief;
        else tile.relief = "failed";
      }
    };
    void this.#buildRelief(tile.layerIds, tile.maskIds, tile.layerSize).then(settle, () => settle(undefined));
  }

  /** 22.10 (7.47): bytes of derived per-layer relief maps currently cached (diagnostics, the 7.47 report). */
  get reliefBytes(): number {
    return this.#reliefBytes;
  }

  #reportStatus(message: string, error: boolean): void {
    try { this.onStatus?.(message, error); } catch { /* observers do not participate in ownership */ }
  }

  #acquireLayer(name: string, size = LAYER_SIZE): LayerRecord {
    // 05.10-A7b-7 (7.16): one decoded copy per id *and* array side — two neighbouring tiles with
    // different `layerSize` share the download through the HTTP cache, not the scaled pixels.
    const id = size === LAYER_SIZE ? name : `${name}@${size}`;
    let layer = this.#layers.get(id);
    if (!layer) {
      const promise = decodeImagePixels(withGeneration(`${this.#baseUrl}/terrain-layer/${name}.png`), size);
      layer = { id, promise, leases: 0 };
      this.#layers.set(id, layer);
      const exact = layer;
      void promise.then((pixels) => {
        if (this.#layers.get(id) !== exact) return;
        exact.pixels = pixels;
        this.#decodedLayerBytes += pixels.byteLength;
      }, () => undefined);
    }
    layer.leases++;
    return layer;
  }

  #loadTexture(request: TerrainSplatRequest, url: string): Promise<THREE.Texture> {
    // An <img> handed to WebGL is decoded again on the main thread inside its first upload,
    // because WebGL wants the pixels unpremultiplied and unmanaged: 6-9 ms for a 1024x1024 alpha
    // map, on the frame the tile is prepared. The bitmap path decodes off the main thread.
    if (typeof createImageBitmap === "function" && typeof ImageBitmap === "function"
      && typeof fetch === "function") {
      return this.#loadBitmapTexture(request, url);
    }
    return this.#loadImageTexture(request, url);
  }

  /**
   * The same pixels WebGL's own image upload produces for these textures: `flipY` (the Texture
   * default) is applied by the decoder, and the colour is neither premultiplied nor colour-managed,
   * exactly what `UNPACK_PREMULTIPLY_ALPHA = false` and a `NoColorSpace` texture ask of an <img>.
   *
   * 05.10-A7b-7 (7.06): `premultiplyAlpha: "none"` is load-bearing since `alpha.png` carries the
   * baked shadow in its alpha — a premultiplied decode would zero the three blend weights wherever
   * the ground is in shadow. The <img> fallback below is used only where `createImageBitmap` is
   * missing (no supported browser); WebGL uploads an <img> unpremultiplied when asked to.
   */
  async #loadBitmapTexture(request: TerrainSplatRequest, url: string): Promise<THREE.Texture> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to load ${url}`);
    const bitmap = await createImageBitmap(await response.blob(), {
      imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none",
    });
    const texture = new THREE.Texture(bitmap);
    // Already flipped; WebGL ignores the unpack flip for a bitmap in any case.
    texture.flipY = false;
    // Kept open for as long as the texture lives, so a restored context can upload it again.
    texture.addEventListener("dispose", () => bitmap.close());
    this.#trackTexture(request, texture);
    return texture;
  }

  #loadImageTexture(request: TerrainSplatRequest, url: string): Promise<THREE.Texture> {
    return new Promise((resolve, reject) => {
      let handle: THREE.Texture | undefined;
      let failed = false;
      let settled = false;
      try {
        handle = new THREE.TextureLoader().load(
          url,
          (texture) => {
            this.#trackTexture(request, texture);
            if (settled) return;
            settled = true;
            resolve(texture);
          },
          undefined,
          () => {
            if (settled) return;
            settled = true;
            failed = true;
            if (handle) this.#disposeTexture(handle);
            reject(new Error(`Failed to load ${url}`));
          },
        );
        this.#trackTexture(request, handle);
        if (failed || !this.#isCurrent(request)) this.#disposeTexture(handle);
      } catch (error) {
        if (!settled) {
          settled = true;
          reject(error);
        }
      }
    });
  }
}

/** Reads one PNG back to raw bytes, which is the only way to stack them into a texture array. */
async function decodeImagePixels(url: string, size: number): Promise<Uint8ClampedArray> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Terrain layer gateway returned ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob());
  try {
    const canvas = new OffscreenCanvas(size, size);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Canvas 2D is unavailable for terrain layers");
    context.drawImage(bitmap, 0, 0, size, size);
    return context.getImageData(0, 0, size, size).data;
  } finally {
    bitmap.close();
  }
}

/**
 * Turns a plain diffuse material into the terrain splat material. Lighting, fog and tone mapping
 * stay exactly as three.js built them; only the surface colour is replaced. Terrain deliberately
 * uses Lambert rather than Standard: a ground albedo is not a metal/specular mask, and even the
 * Standard material's small default dielectric highlight reads as a plastic sheen on the dense
 * splat pattern.
 */
export function applyTerrainSplat(
  material: THREE.MeshLambertMaterial,
  splat: TerrainSplat,
): void {
  const painted = splat.colours !== undefined;
  const specular = splat.specular === true; // 05.10-A7b-7D
  const environment = splat.environment; // 15.11 (7.16)
  const cubeCount = environment?.cubes.length ?? 0;
  const previousCompile = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer);
    shader.uniforms.splatLayers = { value: splat.layers };
    shader.uniforms.splatAlpha = { value: splat.alpha };
    shader.uniforms.splatIndex = { value: splat.index };
    shader.uniforms.splatRepeat = { value: SPLAT_REPEAT };
    shader.uniforms.splatBakedShadow = TERRAIN_BAKED_SHADOW; // 05.10-A7b-7: shared, not per tile
    if (splat.colours) shader.uniforms.splatColours = { value: splat.colours };
    // 05.10-A7b-7D: the term needs the world light's sun (it ran first, as the outer hook).
    const glint = specular && terrainSpecularTargetsPresent(shader);
    if (glint) {
      shader.uniforms.splatSpecularStrength = TERRAIN_SPECULAR;
      shader.uniforms.splatSpecularColour = TERRAIN_SPECULAR_COLOUR; // 13.10 7.16: c[27].rgb
    }
    shader.vertexShader = `varying vec2 vSplatUv;\n${shader.vertexShader}`
      .replace("#include <begin_vertex>", "vSplatUv = uv;\n#include <begin_vertex>");
    // 15.11 (7.16): the reflection's uniforms in every compile of this material (three reuses a program
    // by key and keeps the uniforms of its last compile).
    if (environment) {
      Object.assign(shader.uniforms, terrainEnvironmentUniforms(environment));
      shader.vertexShader = injectTerrainEnvironmentVertex(shader.vertexShader);
    }
    shader.fragmentShader = `
      precision highp sampler2DArray;
      uniform sampler2DArray splatLayers;
      uniform sampler2D splatAlpha;
      uniform sampler2D splatIndex;
      uniform float splatRepeat;
      uniform float splatBakedShadow;
      varying vec2 vSplatUv;
      ${painted ? "uniform sampler2D splatColours;" : ""}${glint ? "\n      uniform float splatSpecularStrength;\n      uniform vec3 splatSpecularColour;\n      varying float vSplatSpecular;" : "" /* 05.10-A7b-7D; 13.10 7.16 */}${environment ? `\n      ${terrainEnvironmentFragmentHead(cubeCount)}` : "" /* 15.11 (7.16) */}

      vec3 splatLayer(float slot, vec2 detail, vec3 fallback) {
        return slot < 0.0 ? fallback : texture(splatLayers, vec3(detail, slot)).rgb;
      }
    ${shader.fragmentShader}`.replace("#include <map_fragment>", `
      vec4 splatSlots = texture2D(splatIndex, vSplatUv) * 255.0 - 1.0;
      // 05.10-A7b-7 (7.16): the alpha map is read inside the chunk that owns the fragment. The index
      // is per chunk (nearest), so a bilinear tap half a texel across the border would blend this
      // chunk's slot with the neighbour's weights for a different texture; the client draws each
      // chunk from its own 64x64 map. 16 chunks a side, 64 texels a chunk.
      vec2 splatChunk = vSplatUv * 16.0;
      vec2 splatCell = min( floor( splatChunk ), vec2( 15.0 ) );
      vec2 splatAlphaUv = ( splatCell + clamp( splatChunk - splatCell, vec2( 0.5 / 64.0 ), vec2( 63.5 / 64.0 ) ) ) / 16.0;
      vec4 splatAlphaTexel = texture2D(splatAlpha, splatAlphaUv);
      vec3 splatBlend = splatAlphaTexel.rgb;
      vec2 splatDetail = vSplatUv * splatRepeat;
      vec3 splatColour = splatLayer(splatSlots.r, splatDetail, vec3(0.30, 0.38, 0.26));${environment ? `
      ${terrainEnvironmentFragmentBody(cubeCount)}` : "" /* 15.11 (7.16): layer 0 from the cube in a reflecting chunk */}
      if (splatSlots.g >= 0.0) splatColour = mix(splatColour, texture(splatLayers, vec3(splatDetail, splatSlots.g)).rgb, splatBlend.r);
      if (splatSlots.b >= 0.0) splatColour = mix(splatColour, texture(splatLayers, vec3(splatDetail, splatSlots.b)).rgb, splatBlend.g);
      if (splatSlots.a >= 0.0) splatColour = mix(splatColour, texture(splatLayers, vec3(splatDetail, splatSlots.a)).rgb, splatBlend.b);
      diffuseColor.rgb *= splatColour;${glint ? `\n      ${environment ? TERRAIN_SPECULAR_MASK_ENV : TERRAIN_SPECULAR_MASK}` : "" /* 05.10-A7b-7D; 15.11 (7.16) */}
      // 05.10-A7b-7 (7.06): MCSH as the client's Shaders/Pixel/arbfp1/terrain2.bls applies it —
      // albedo × (0.3 · lit + 0.7), lit = the alpha map's .w (c[12] = {0.2, 0.3, 0.7, 2}).
      // An older gateway's RGB alpha reads 1 (lit); the presets above the classic path set 0.
      float splatBakedLit = mix( 1.0, splatAlphaTexel.a, splatBakedShadow );
      diffuseColor.rgb *= 0.7 + 0.3 * splatBakedLit;
      ${painted ? `
      // MCCV, applied the way an uncorrected client applies it. 127 is neutral, so the painted
      // value is a display-space multiplier between 0 and 2; raising it to 2.2 is what makes the
      // product come out as the artist's colour times the artist's texture once three has encoded
      // the frame back to sRGB. The half texel is because there are 129 texels across 128 cells,
      // one per vertex, and the sampler wants their centres.
      vec2 mccvUv = vSplatUv * ${(128 / 129).toFixed(8)} + ${(0.5 / 129).toFixed(8)};
      diffuseColor.rgb *= pow(texture2D(splatColours, mccvUv).rgb * 2.007874, vec3(2.2));
      ` : ""}
    `);
    if (glint) injectTerrainSpecular(shader); // 05.10-A7b-7D
    injectTerrainShadowFold(shader); // 05.10 review 7.20
    shader.fragmentShader = injectTerrainChannelSaturation(shader.fragmentShader); // 15.11 (7.07)
  };
  // Without this every terrain material would share one compiled program and its uniforms.
  // Two programs, not one: a tile with painted ground compiles a different shader from one
  // without, and sharing the key would hand the second the first's missing sampler.
  const splatKey = painted ? "terrain-splat-mccv-v2" : "terrain-splat-v2"; // 05.10-A7b-7
  const specularKey = specular ? "|terrain-splat-spec-v1" : ""; // 05.10-A7b-7D
  const environmentKey = environment ? `|terrain-splat-env-v1-${cubeCount}` : ""; // 15.11 (7.16): only tiles that reflect
  material.customProgramCacheKey = () => `${previousKey}|${splatKey}${specularKey}${environmentKey}`;
  material.color.setHex(0xffffff);
  material.needsUpdate = true;
}

/**
 * 05.10-A7b-7D (7.16 D): the specular mask, blended across the chunk's layers with the colour's own
 * weights (benilla `terrain.wgsl`; the client's fragment programs read the layer texture's `.w`).
 * A slot without a texture contributes no mask.
 */
const TERRAIN_SPECULAR_MASK = `float splatSpecMask = splatSlots.r < 0.0 ? 0.0 : texture(splatLayers, vec3(splatDetail, splatSlots.r)).a;
      if (splatSlots.g >= 0.0) splatSpecMask = mix( splatSpecMask, texture(splatLayers, vec3(splatDetail, splatSlots.g)).a, splatBlend.r );
      if (splatSlots.b >= 0.0) splatSpecMask = mix( splatSpecMask, texture(splatLayers, vec3(splatDetail, splatSlots.b)).a, splatBlend.g );
      if (splatSlots.a >= 0.0) splatSpecMask = mix( splatSpecMask, texture(splatLayers, vec3(splatDetail, splatSlots.a)).a, splatBlend.b );`;

/** 15.11 (7.16): in a reflecting chunk layer 0's mask is the cube's alpha, as the client's `_env` programs read it. */
const TERRAIN_SPECULAR_MASK_ENV = TERRAIN_SPECULAR_MASK.replace(
  "float splatSpecMask = splatSlots.r < 0.0 ? 0.0 : texture(splatLayers, vec3(splatDetail, splatSlots.r)).a;",
  "float splatSpecMask = splatSlots.r < 0.0 ? 0.0 : ( splatEnvOn ? splatEnvTexel.a : texture(splatLayers, vec3(splatDetail, splatSlots.r)).a );",
);

const TERRAIN_SPECULAR_VERTEX_MARKER = "#include <fog_vertex>";
const TERRAIN_SPECULAR_FRAGMENT_MARKER = "reflectedLight.directSpecular = vec3( 0.0 );";

/** 05.10-A7b-7D: whether the program has the world light's terrain body and the vertex hook point. */
function terrainSpecularTargetsPresent(shader: TerrainShaderSource): boolean {
  return shader.fragmentShader.includes("#define WOW_LIGHT_TERRAIN")
    && shader.fragmentShader.split(TERRAIN_SPECULAR_FRAGMENT_MARKER).length === 2
    && shader.vertexShader.split(TERRAIN_SPECULAR_VERTEX_MARKER).length === 2;
}

/**
 * 05.10-A7b-7D (7.16 D): the client's terrain specular. `Shaders/Vertex/arbvp1/terrain.bls` in its
 * specular permutations computes, per vertex, `pow(max(N·H, 0), c[27].w) · c[27].rgb` with H the
 * half vector of the light and the eye; the fragment programs add it times the layer's alpha and
 * the baked shadow after the diffuse modulate. Here: per vertex as there, the exponent 20 (benilla;
 * Wow.exe agrees, 05.10 review 7.16 B/D), the colour `c[27].rgb` = Light band 9 (13.10 7.16,
 * `setTerrainSpecularColour`), added in display space (the client's framebuffer), scaled by the
 * shared classic-path strength.
 */
function injectTerrainSpecular(shader: TerrainShaderSource): void {
  shader.vertexShader = `uniform vec3 wowSunDirection;\nvarying float vSplatSpecular;\n${shader.vertexShader}`
    .replace(TERRAIN_SPECULAR_VERTEX_MARKER, `
      vec3 splatSpecN = normalize( transformedNormal );
      vec3 splatSpecL = normalize( ( viewMatrix * vec4( wowSunDirection, 0.0 ) ).xyz );
      vec3 splatSpecH = normalize( splatSpecL + normalize( -mvPosition.xyz ) );
      vSplatSpecular = pow( max( dot( splatSpecN, splatSpecH ), 0.0 ), ${TERRAIN_SPECULAR_EXPONENT.toFixed(1)} );
      ${TERRAIN_SPECULAR_VERTEX_MARKER}`);
  shader.fragmentShader = shader.fragmentShader.replace(TERRAIN_SPECULAR_FRAGMENT_MARKER, `${TERRAIN_SPECULAR_FRAGMENT_MARKER}
float splatSpecWeight = vSplatSpecular * splatSpecMask * splatBakedLit * wowShadow * splatSpecularStrength;
if ( splatSpecWeight > 0.0 ) {
  reflectedLight.directDiffuse = pow( pow( reflectedLight.directDiffuse, vec3( 1.0 / 2.2 ) ) + splatSpecularColour * splatSpecWeight, vec3( 2.2 ) );
}`);
}

/** 05.10 review 7.20: the world light's terrain sun term, the line the fold has to precede. */
const TERRAIN_SHADOW_FOLD_MARKER = TERRAIN_SUN_TERM;

/**
 * 05.10 review 7.20: the client's terrain fragment programs (`Shaders/Pixel/arbfp1/terrain2.bls` and
 * `terrain2_pcf.bls`, every permutation) fold the dynamic shadow into the baked one: five shadow-map
 * taps averaged, faded out towards the map's edge, then `lit = min(MCSH, that)`, applied as
 * `albedo × (0.3 · lit + 0.7)` and to the specular — the vertex-lit sun itself is never shadowed.
 * Wherever the baked term is drawn (the classic look; with a shadow pass that is level 3
 * "comparison" («сравнение»)) the terrain does the same: the cascades' term at full strength (the client's PCF has
 * no intensity) joins `splatBakedLit` and the sun term reads no shadow. The presets drop the baked
 * term (strength 0) and keep their own sun shadow untouched. No shadow map, no fold: quality 0's
 * program is unchanged. The slope fade the cascades carry (acne at grazing sun) stays in the term.
 */
function injectTerrainShadowFold(shader: TerrainShaderSource): void {
  if (!shader.fragmentShader.includes("#define WOW_LIGHT_TERRAIN")) return;
  if (shader.fragmentShader.split(TERRAIN_SHADOW_FOLD_MARKER).length !== 2) return;
  shader.fragmentShader = shader.fragmentShader.replace(TERRAIN_SHADOW_FOLD_MARKER, `#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
if ( splatBakedShadow > 0.0 ) {
  float splatDynamicLit = clamp( 1.0 - ( 1.0 - wowShadow ) / max( directionalLightShadows[ 0 ].shadowIntensity, 0.0001 ), 0.0, 1.0 );
  float splatShadowLit = min( splatBakedLit, splatDynamicLit );
  diffuseColor.rgb *= ( 0.7 + 0.3 * splatShadowLit ) / ( 0.7 + 0.3 * splatBakedLit );
  splatBakedLit = splatShadowLit;
  wowShadow = 1.0;
}
#endif
${TERRAIN_SHADOW_FOLD_MARKER}`);
}

export const TERRAIN_MICRO_NORMAL_PROFILE_VERSION = 1;

type TerrainShaderSource = Parameters<THREE.Material["onBeforeCompile"]>[0];
type TerrainShaderRenderer = Parameters<THREE.Material["onBeforeCompile"]>[1];

interface TerrainMicroNormalBinding {
  readonly previousCompile: (shader: TerrainShaderSource, renderer: TerrainShaderRenderer) => void;
  readonly previousKey: string;
  enabled: boolean;
}

const TERRAIN_MICRO_NORMAL_BINDINGS = new WeakMap<THREE.MeshLambertMaterial, TerrainMicroNormalBinding>();
const TERRAIN_NORMAL_MARKER = "#include <normal_fragment_maps>";

/**
 * Gives splatted terrain a small albedo-derived normal before the authored world-light block.
 * The profile is shader-only: no texture, geometry, draw-call or render-pass ownership is added.
 * Its zero path preserves the exact source and cache key captured from the splat/world-light chain.
 */
export function setTerrainSplatMicroNormals(
  material: THREE.MeshLambertMaterial,
  enabled: boolean,
): void {
  const existing = TERRAIN_MICRO_NORMAL_BINDINGS.get(material);
  if (existing) {
    if (existing.enabled !== enabled) {
      existing.enabled = enabled;
      material.needsUpdate = true;
    }
    return;
  }

  const previousCompile = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey();
  const binding: TerrainMicroNormalBinding = { previousCompile, previousKey, enabled };
  TERRAIN_MICRO_NORMAL_BINDINGS.set(material, binding);
  material.onBeforeCompile = (shader, renderer) => {
    binding.previousCompile.call(material, shader, renderer);
    if (!binding.enabled) return;
    injectTerrainMicroNormals(shader);
  };
  material.customProgramCacheKey = () => binding.enabled
    ? `${binding.previousKey}|terrain-micro-normal-v${TERRAIN_MICRO_NORMAL_PROFILE_VERSION}`
    : binding.previousKey;
  if (enabled) material.needsUpdate = true;
}

function injectTerrainMicroNormals(shader: TerrainShaderSource): void {
  if (shader.fragmentShader.includes("terrain-micro-normal-v1")) return;
  const normalMarkers = shader.fragmentShader.split(TERRAIN_NORMAL_MARKER).length - 1;
  if (normalMarkers !== 1) {
    throw new Error(`terrain micro-normal expected one normal marker, found ${normalMarkers}`);
  }
  const splatColours = shader.fragmentShader.split("vec3 splatColour =").length - 1;
  if (splatColours !== 1) {
    throw new Error(`terrain micro-normal expected one splat colour, found ${splatColours}`);
  }
  shader.fragmentShader = shader.fragmentShader.replace(TERRAIN_NORMAL_MARKER, `${TERRAIN_NORMAL_MARKER}
      /* terrain-micro-normal-v1 */
      float terrainMicroHeight = dot(splatColour, vec3(0.2126, 0.7152, 0.0722));
      vec2 terrainMicroGradient = vec2(
        dFdx(terrainMicroHeight),
        dFdy(terrainMicroHeight)
      );
      // Layer indices may change abruptly at an authored chunk edge. Suppress only an implausibly
      // large derivative there. Any UV-edge mask — periodic or once per tile — makes its own
      // straight zero-normal strip visible even where the blended colour itself is continuous.
      // Fragment derivatives still have helper invocations at a primitive edge; the texture's
      // clamp/repeat policy and this outlier gate are the conservative boundary handling.
      float terrainMicroGradientLength = length(terrainMicroGradient);
      float terrainMicroOutlierFade = 1.0 - smoothstep(0.16, 0.42, terrainMicroGradientLength);
      float terrainDistanceFade = 1.0 - smoothstep(50.0, 125.0, length(vViewPosition));
      terrainMicroGradient *= 0.08 * terrainMicroOutlierFade * terrainDistanceFade;

      // These vectors and the normal are all view-space. This is the bounded form of Three's own
      // derivative bump basis, fed by the already blended albedo instead of another texture.
      vec3 terrainSigmaXRaw = dFdx(-vViewPosition);
      vec3 terrainSigmaYRaw = dFdy(-vViewPosition);
      vec3 terrainSigmaX = terrainSigmaXRaw
        * inversesqrt(max(dot(terrainSigmaXRaw, terrainSigmaXRaw), 1e-8));
      vec3 terrainSigmaY = terrainSigmaYRaw
        * inversesqrt(max(dot(terrainSigmaYRaw, terrainSigmaYRaw), 1e-8));
      vec3 terrainR1 = cross(terrainSigmaY, normal);
      vec3 terrainR2 = cross(normal, terrainSigmaX);
      float terrainDet = dot(terrainSigmaX, terrainR1) * faceDirection;
      vec3 terrainSurfaceGradient = sign(terrainDet)
        * (terrainMicroGradient.x * terrainR1 + terrainMicroGradient.y * terrainR2);
      normal = normalize(max(abs(terrainDet), 1e-4) * normal - terrainSurfaceGradient);
  `);
}
