/**
 * 22.10 (7.46): distant lamps glow. Owner, 22.10: running through a town the lamps seemed to switch
 * on only near the character — the light selection (`LOCAL_LIGHT_RANGE`) and the halos
 * (`LIGHT_HALO_FADE`) both end at 64 yards, so past that a lamp showed only its own glass, if any.
 *
 * The expensive per-pixel pool stays with the nearest selected lights (`LocalLightSelection`). Every
 * outdoor fixture source out to `FAR_LIGHT_RANGE` instead wears a cheap glow: the halo's own quad
 * and shader (`LightHalos.ts`), as one instanced draw of at most `FAR_LIGHT_LIMIT`, nearest first.
 *
 * - Continuity: the far glow fades in over exactly the band the near halo fades out over, with the
 *   same radius and strength there, so a lamp crossing 64 yards does not step.
 * - Size: the radius grows as distance^`FAR_LIGHT_GROWTH` past 64 yards and the brightness rises to
 *   `FAR_LIGHT_BOOST` — a lamp shrinks on screen more slowly than its model does, and still reads
 *   as lit at a few hundred yards.
 * - The far end: a smooth fade over the last `FAR_LIGHT_FADE_OUT` of the range, which is also cut
 *   by the zone's fog and, when the cap binds, by the nearest source left out.
 * - Night weighting as the halo's: `LIGHT_HALO_DAY_SHARE` by day.
 *
 * Sources come from what the renderer already keeps: the doodad lamps `modelFixtureLights` finds
 * (M2 lights, glow cards, flames, lamp glass) and a WMO's own outdoor lamps (`WmoFixtureLights.ts`),
 * admitted by the same `fixtureLightSource` test as the near lights (no room-lit or interior
 * doodads, so nothing glows through a building's walls; the quad is depth-tested as the halo is).
 * 23.10 (7.46): and a city's lamp posts that are its WMO's own geometry, with the doodads only its
 * open-air groups name (`WmoOpenAirLamps.ts`).
 * Each placement's sources are sampled once, at their bind pose, and cached (15.11, 7.50: an animated
 * lamp at its average over one period, `sampleFixtureFarLight`); the flat list is
 * rebuilt only after the placement set changed (at most every `FAR_LIGHT_REBUILD_FRAMES`), and the nearest set is
 * re-picked only after the camera moved `FAR_LIGHT_REPICK` yards. A frame only re-weights the
 * picked few hundred, with no allocation.
 */
import * as THREE from "three";
import { fixtureLightSource } from "./FixtureLightSources.js";
import {
  LIGHT_HALO_DAY_SHARE, LIGHT_HALO_FADE, LIGHT_HALO_RADIUS, LIGHT_HALO_STRENGTH, LightHalos,
} from "./LightHalos.js";
import { modelFixtureLights, type LocalLightSample } from "./LocalLighting.js";
import { sampleFixtureFarLight } from "./LightTemplateMotion.js"; // 15.11 (7.50)
import { sampleWmoLight, wmoOutdoorLightPositions, wmoOutdoorLights } from "../wmo/WmoFixtureLights.js";
import type { WmoModel } from "../wmo/WmoModel.js";
import {
  sampleWmoLantern, wmoLanternGeneration, wmoLanterns, wmoLanternWorldPositions,
} from "../wmo/WmoOpenAirLamps.js"; // 23.10 (7.46)
import type { WvmModel } from "../models/Wvm.js";

/** Camera distance, yards, past which no far glow is drawn. */
export const FAR_LIGHT_RANGE = 280;
/** Most far glows drawn in one frame (nearest first). */
export const FAR_LIGHT_LIMIT = 384;
/** Share of the range over which the glow fades out at its far end. */
export const FAR_LIGHT_FADE_OUT = 0.25;
/** Past the near halo's end, the glow's radius grows as (distance / 64)^this. */
export const FAR_LIGHT_GROWTH = 0.75;
/**
 * The glow's brightness past the near halo's end: one at 64 yards (no step), rising smoothly to
 * this by `FAR_LIGHT_BOOST_AT`. At the halo's own strength a lamp 100 yards off read as a faint
 * smudge two pixels across; a lit lamp seen from afar is its brightest point.
 */
export const FAR_LIGHT_BOOST = 2.5;
export const FAR_LIGHT_BOOST_AT = 160;
/** Yards the camera moves before the nearest set is picked again. */
export const FAR_LIGHT_REPICK = 4;
/** A WMO lamp record's glow against a doodad lamp's: its place is only roughly the lamp's. */
export const FAR_LIGHT_WMO_SHARE = 0.75;
/**
 * Frames between rebuilds of the source list while placements stream in or out. Frames, not the
 * world clock: the clock may stand still (a paused or fixed-time scene) while placements arrive.
 */
export const FAR_LIGHT_REBUILD_FRAMES = 30;
/**
 * Floats per source: x, y, z, then red, green, blue already times strength; 24.10 (7.50) then the
 * light's pool reach (negative: a model's own M2 light, lit with the client's falloff) and its share
 * (`FAR_LIGHT_WMO_SHARE` for a WMO lamp record, else 1) — what the screen-space pools read
 * (`LightPools.ts`).
 */
export const FAR_LIGHT_STRIDE = 8;
const STRIDE = FAR_LIGHT_STRIDE;

const smooth = (t: number): number => t * t * (3 - 2 * t);
const clamp01 = (t: number): number => Math.max(0, Math.min(1, t));

/**
 * The far glow's weight, before colour and strength, for a lamp `distance` yards from the camera:
 * the halo's night weight, faded in over the band the near halo fades out over
 * (`lightHaloWeight` + this = the night weight there), brightened past it (`FAR_LIGHT_BOOST`) and
 * faded out over the range's last stretch.
 */
export function farLightGlowWeight(daylight: number, distance: number, range = FAR_LIGHT_RANGE): number {
  if (!Number.isFinite(distance) || distance < 0 || !(range > 0)) return 0;
  const day = clamp01(Number.isFinite(daylight) ? daylight : 1);
  const night = LIGHT_HALO_DAY_SHARE + (1 - LIGHT_HALO_DAY_SHARE) * (1 - day);
  const [near, far] = LIGHT_HALO_FADE;
  const fadeIn = smooth(clamp01((distance - near) / (far - near)));
  const band = range * FAR_LIGHT_FADE_OUT;
  const fadeOut = 1 - smooth(clamp01((distance - (range - band)) / band));
  const boost = 1 + (FAR_LIGHT_BOOST - 1) * smooth(clamp01((distance - far) / (FAR_LIGHT_BOOST_AT - far)));
  return night * fadeIn * fadeOut * boost;
}

/** The far glow's world radius at `distance` yards: the halo's up to 64, then slowly growing. */
export function farLightGlowRadius(distance: number): number {
  const far = LIGHT_HALO_FADE[1];
  return LIGHT_HALO_RADIUS * Math.pow(Math.max(1, Number.isFinite(distance) ? distance / far : 1), FAR_LIGHT_GROWTH);
}

/** What the renderer keeps per placement that the far glows read. */
export interface FarLightPlacement {
  readonly source: {
    readonly id: number;
    readonly name: string;
    readonly interior?: boolean | undefined;
    readonly localLight?: unknown;
  };
  readonly node: THREE.Object3D;
  readonly visual?: THREE.Object3D | undefined;
  readonly wvm?: WvmModel | undefined;
  readonly instanceMatrix?: THREE.Matrix4 | undefined;
  readonly wmo?: { readonly model: WmoModel; readonly modelToWorld: THREE.Matrix4 } | undefined;
}

const NONE = new Float32Array(0);
/** 23.10 (7.46): with the lantern generation of a WMO placement's model they were built at. */
const PLACEMENT_SOURCES = new WeakMap<object, { readonly sources: Float32Array; readonly lanterns: number }>();
const sample: LocalLightSample = { position: new THREE.Vector3(), colour: new THREE.Vector3(), radius: 0, intensity: 0 };

function push(out: number[], value: LocalLightSample, share: number): void {
  const strength = LIGHT_HALO_STRENGTH * Math.max(0, value.intensity) * share;
  out.push(value.position.x, value.position.y, value.position.z,
    value.colour.x * strength, value.colour.y * strength, value.colour.z * strength,
    value.client === true ? -value.radius : value.radius, share); // 24.10 (7.50)
}

/**
 * 23.10 (7.46): which interior doodads stand in the open (`wmoDoodadOpenAir`), as the renderer
 * answers it; without one every interior doodad stays out, as before.
 */
export type FarLightOpenAir = (source: FarLightPlacement["source"]) => boolean;

/**
 * One placement's glow sources, sampled once at their bind pose and cached on the placement.
 * 23.10 (7.46): a building's again once more of its lanterns arrived with its groups.
 */
export function farLightSources(placement: FarLightPlacement, openAir?: FarLightOpenAir): Float32Array {
  const wmo = placement.wmo;
  const lanterns = wmo ? wmoLanterns(wmo.model) : undefined;
  const known = PLACEMENT_SOURCES.get(placement);
  if (known && known.lanterns === (lanterns?.generation ?? 0)) return known.sources;
  const out: number[] = [];
  if (wmo) {
    const lights = wmoOutdoorLights(wmo.model);
    if (lights.length > 0) {
      const positions = wmoOutdoorLightPositions(wmo, lights, wmo.modelToWorld);
      for (let index = 0; index < lights.length; index++) {
        if (sampleWmoLight(lights[index]!, positions[index * 3]!, positions[index * 3 + 1]!, positions[index * 3 + 2]!, sample)) {
          push(out, sample, FAR_LIGHT_WMO_SHARE);
        }
      }
    }
    // 23.10 (7.46): its lamp posts (WmoOpenAirLamps.ts) glow as a doodad lamp's glass does.
    if (lanterns && lanterns.positions.length > 0) {
      const positions = wmoLanternWorldPositions(wmo, lanterns, wmo.modelToWorld);
      for (let at = 0; at + 2 < positions.length; at += 3) {
        if (sampleWmoLantern(positions[at]!, positions[at + 1]!, positions[at + 2]!, undefined, sample)) push(out, sample, 1);
      }
    }
  }
  const model = placement.wvm;
  if (model && fixtureLightSource(placement.source, true, openAir)) {
    const fixtures = modelFixtureLights(model, placement.source.name, true);
    const root = placement.visual;
    if (fixtures.length > 0 && (placement.instanceMatrix || root)) {
      if (!placement.instanceMatrix) root!.updateWorldMatrix(true, false);
      const matrix = placement.instanceMatrix ?? root!.matrixWorld;
      for (const fixture of fixtures) {
        // 15.11 (7.50): an animated lamp at its average over one period (LightTemplateMotion.ts).
        if (sampleFixtureFarLight(fixture, model, matrix, sample)) push(out, sample, 1);
      }
    }
  }
  const sources = out.length > 0 ? new Float32Array(out) : NONE;
  // 23.10 (7.46): an interior doodad left out may be let in once its building has landed.
  if (sources.length > 0 || placement.source.interior !== true || !openAir) {
    PLACEMENT_SOURCES.set(placement, { sources, lanterns: lanterns?.generation ?? 0 });
  }
  return sources;
}

/**
 * 24.10 (7.50): the glows of the placements not built yet (`PrelitLights.ts`): every streamed lamp
 * whose model's lights are known (`LightTemplateCatalog.ts`), placed as the built lamp's glow would
 * be. Supersedes 23.10's per-session templates, learned from the first built placement of a model.
 */
export interface FarLightExtra {
  /** Grows when the list changed. */
  readonly generation: number;
  /** Appends `FAR_LIGHT_STRIDE` floats per source: x, y, z, r, g, b (the colour already times strength), reach, share. */
  appendFarSources(out: number[]): void;
}

export class FarLightGlows {
  readonly #halos = new LightHalos(FAR_LIGHT_LIMIT, "farLightGlows");
  #sources = new Float32Array(STRIDE * 1024);
  #sourceCount = 0;
  #distances = new Float32Array(1024);
  #order = new Uint32Array(1024);
  readonly #picked = new Uint32Array(FAR_LIGHT_LIMIT);
  #pickedCount = 0;
  /** The range the picked set is good for: the far range, the fog, or the first source left out. */
  #pickedRange = FAR_LIGHT_RANGE;
  readonly #pickedAt = new THREE.Vector3(Number.POSITIVE_INFINITY, 0, 0);
  #dirty = true;
  #extraGeneration = -1; // 24.10 (7.50)
  #lanternGeneration = 0; // 23.10 (7.46)
  #framesSinceRebuild = FAR_LIGHT_REBUILD_FRAMES;
  #sourceGeneration = 0; // 24.10 (7.50)
  readonly #byDistance = (a: number, b: number): number => this.#distances[a]! - this.#distances[b]!;

  get mesh(): THREE.InstancedMesh {
    return this.#halos.mesh;
  }

  /** The number of glow sources gathered from the loaded placements. */
  get sourceCount(): number {
    return this.#sourceCount;
  }

  /**
   * 24.10 (7.50): the gathered sources, `FAR_LIGHT_STRIDE` floats each (`sourceCount` of them), for
   * the screen-space pools (`LightPools.ts`); `sourceGeneration` grows with every rebuild.
   */
  get sources(): Float32Array {
    return this.#sources;
  }

  get sourceGeneration(): number {
    return this.#sourceGeneration;
  }

  /** The placement set changed: rebuild the source list at the next chance. */
  invalidate(): void {
    this.#dirty = true;
  }

  /** 24.10 (7.50): the next update rebuilds at once if anything changed (the loading curtain is about to lift). */
  flush(): void {
    this.#framesSinceRebuild = FAR_LIGHT_REBUILD_FRAMES;
  }

  /** Draws nothing this frame (the faithful profiles). */
  clear(): void {
    this.#halos.begin();
  }

  /**
   * One frame: rebuilds the source list if the placements changed (throttled), re-picks the
   * nearest set when the camera has moved, and re-weights the picked glows.
   */
  update(placements: ReadonlyMap<unknown, FarLightPlacement>, camera: THREE.Vector3,
    daylight: number, fogFar = Number.POSITIVE_INFINITY, extra?: FarLightExtra, openAir?: FarLightOpenAir): void {
    let repick = false;
    // 24.10 (7.50): a changed list of unbuilt placements' lights also rebuilds.
    // 23.10 (7.46): and so do a building's newly found lanterns.
    const extraGeneration = extra?.generation ?? -1;
    if (extraGeneration !== this.#extraGeneration || this.#lanternGeneration !== wmoLanternGeneration()) {
      this.#extraGeneration = extraGeneration;
      this.#lanternGeneration = wmoLanternGeneration();
      this.#dirty = true;
    }
    if (this.#framesSinceRebuild < FAR_LIGHT_REBUILD_FRAMES) this.#framesSinceRebuild++;
    if (this.#dirty && this.#framesSinceRebuild >= FAR_LIGHT_REBUILD_FRAMES) {
      this.#rebuild(placements, extra, openAir);
      this.#framesSinceRebuild = 0;
      repick = true;
    }
    const range = Math.max(0, Math.min(FAR_LIGHT_RANGE, Number.isFinite(fogFar) && fogFar > 0 ? fogFar : FAR_LIGHT_RANGE));
    if (repick || this.#pickedAt.distanceToSquared(camera) > FAR_LIGHT_REPICK * FAR_LIGHT_REPICK) {
      this.#pick(camera, range);
    }
    const halos = this.#halos;
    halos.begin();
    const sources = this.#sources;
    const picked = this.#picked;
    const pickedRange = Math.min(range, this.#pickedRange);
    for (let index = 0; index < this.#pickedCount; index++) {
      const at = picked[index]! * STRIDE;
      const x = sources[at]!, y = sources[at + 1]!, z = sources[at + 2]!;
      const dx = x - camera.x, dy = y - camera.y, dz = z - camera.z;
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const weight = farLightGlowWeight(daylight, distance, pickedRange);
      if (!(weight > 0)) continue;
      const red = sources[at + 3]! * weight, green = sources[at + 4]! * weight, blue = sources[at + 5]! * weight;
      if (Math.max(red, green, blue) < 0.002) continue;
      halos.addGlow(x, y, z, farLightGlowRadius(distance), red, green, blue);
    }
    halos.end();
  }

  #rebuild(placements: ReadonlyMap<unknown, FarLightPlacement>, extra?: FarLightExtra,
    openAir?: FarLightOpenAir): void {
    this.#dirty = false;
    let count = 0;
    const lists: Iterable<Float32Array> = (function* () {
      for (const placement of placements.values()) yield farLightSources(placement, openAir);
      // 24.10 (7.50): and the placements not built yet (PrelitLights.ts).
      if (extra) {
        const unbuilt: number[] = [];
        extra.appendFarSources(unbuilt);
        if (unbuilt.length > 0) yield new Float32Array(unbuilt);
      }
    })();
    for (const own of lists) {
      if (own.length === 0) continue;
      const need = (count + own.length / STRIDE) * STRIDE;
      if (need > this.#sources.length) {
        const grown = new Float32Array(Math.max(need, this.#sources.length * 2));
        grown.set(this.#sources.subarray(0, count * STRIDE));
        this.#sources = grown;
      }
      this.#sources.set(own, count * STRIDE);
      count += own.length / STRIDE;
    }
    this.#sourceCount = count;
    this.#sourceGeneration++; // 24.10 (7.50)
    if (this.#distances.length < count) {
      this.#distances = new Float32Array(Math.max(count, this.#distances.length * 2));
      this.#order = new Uint32Array(this.#distances.length);
    }
  }

  #pick(camera: THREE.Vector3, range: number): void {
    this.#pickedAt.copy(camera);
    // Within the near halo's band the glow weighs nothing; keep the cap for the ones that show.
    const inner = Math.max(0, LIGHT_HALO_FADE[0] - FAR_LIGHT_REPICK);
    const outer = range + FAR_LIGHT_REPICK;
    const sources = this.#sources;
    const distances = this.#distances;
    const order = this.#order;
    let count = 0;
    for (let index = 0; index < this.#sourceCount; index++) {
      const at = index * STRIDE;
      const dx = sources[at]! - camera.x, dy = sources[at + 1]! - camera.y, dz = sources[at + 2]! - camera.z;
      const squared = dx * dx + dy * dy + dz * dz;
      if (squared < inner * inner || squared > outer * outer) continue;
      distances[index] = squared;
      order[count++] = index;
    }
    this.#pickedRange = FAR_LIGHT_RANGE;
    if (count > FAR_LIGHT_LIMIT) {
      order.subarray(0, count).sort(this.#byDistance);
      // The first source left out marks the end: everything picked fades out before it, and the
      // camera can move `FAR_LIGHT_REPICK` yards before the set is picked again.
      this.#pickedRange = Math.max(0, Math.sqrt(distances[order[FAR_LIGHT_LIMIT]!]!) - FAR_LIGHT_REPICK);
      count = FAR_LIGHT_LIMIT;
    }
    this.#picked.set(order.subarray(0, count));
    this.#pickedCount = count;
  }

  /** 24.10 (7.50): the glows drawn after the screen-space pools (`LightHalos.drawLate`). */
  drawLate(renderer: THREE.WebGLRenderer, camera: THREE.Camera, depth: THREE.Texture | null, width: number, height: number): void {
    this.#halos.drawLate(renderer, camera, depth, width, height);
  }

  dispose(): void {
    this.#halos.dispose();
  }
}
