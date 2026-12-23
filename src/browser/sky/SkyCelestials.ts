// 05.10-A7b-6 (7.04 slices 1–4): the sun, the two moons, the stars and the day-night clouds of the
// procedural sky, and the LightSkybox flags that decide whether they show and how a sky clip runs.
//
// Everything numeric here was read out of the 3.3.5a client (Wow.exe 12340) — its own key tables and
// constants, cited by address; no code is copied, the behaviour is described in our own words.
// Notes and raw outputs: `.runtime/re-2026-10-05/A7b-6/` (b1…b6).
//
//   * 0x7f2790 sets the sky up: `Textures\sunCenter.blp` at base scale 1, `Textures\moon.blp` at 1.75
//     (0xa1ea74), `Textures\moon02.blp` at 1 with a 1.7-day cycle (0xa241a0), and
//     `Environments\Stars\stars.mdl` (0x9abb00; the archives hold it as `Stars.m2`).
//   * 0x7eecc0, every frame: each body's direction is spherical (polar angle from the zenith,
//     azimuth in the world's X/Y plane) from two piecewise-linear key tables over the fraction of the
//     day, at distance 12 (0xa1047c) from the camera, and its size is a third table times the base.
//   * 0x7ed3b0 is the key interpolator: time clamped to [0, 1], linear between keys, wrapping from
//     the last key to the first across midnight; a pair closer than 0.001 holds the earlier value.
//   * 0x7f3230: the bodies' colour is Light int band 9 (the sampled block's tenth colour), its alpha
//     replaced by 1 − storm when the storm light is blended in.
//   * 0x7edbe0/0x7edee0: each body is a quad of side `scale` facing the camera; the part under the
//     camera's horizon is clipped away and the vertices within 0.4 units of it fade to transparent.
//   * 0x7f09b0: stars, sun, moon, second moon and clouds are drawn only while no loaded LightSkybox
//     model covers the sky — weight above 0.99 and `LightSkybox.Flags & 2` clear.
//   * 0x7ee0d0: the stars model sits on the camera with alpha = key table 0xaf4c20 × 254 + 1 (/255),
//     drawn when that byte exceeds 1.
//   * 0x7efd00/0x7efae0: the day-night clouds are a CPU noise texture (`DNClouds0/1`), covered where
//     the noise exceeds 1 − Light float band 3 (low byte, as the client keeps it), coloured
//     band 12 + band 11 × density shade + band 10 × lighting, lit from the sun from 04:50 to 22:10
//     and from the moon outside it, the lit term scaled down by 0.75 × storm. 23.10 (7.43): now
//     built exactly that way on the CPU — `SkyClouds.ts`.
//   * 0x7ecf20: a LightSkybox model with `Flags & 1` has its clip laid over the game day (time =
//     minute / 1440 × duration, played at one clip per day); without it the clip runs on the wall
//     clock like any model.
//
// What is NOT from the client (calibrations, recorded in WORK_PLAN 7.04 and the line): the day
// number the second moon's cycle counts from, and the session's `srand` seed behind the clouds'
// lattice values (23.10, 7.43: the noise, its drift and its alpha ramp are the client's now).
// 13.10 7.04: the glare sprites are drawn (`SkyGlare.ts`: update 0x7ef6e0, draw 0x9ac400).
// 13.10 7.04, the second moon's colour: the body objects keep their colour at +0xc (0x007edbe0 copies
// it into every vertex) — the sun's 0x00d38e34 and the moon's 0x00d38e54 are rewritten each frame from
// band 9 by 0x007f3230, but the second moon's 0x00d38e74 only by the static initializer 0x009d0760
// (`mov [0x00d38e74], eax` with eax = 0) and its alpha byte 0x00d38e77 only while a storm blends in
// (0x007f3800: round((1 − storm) × 255)). So it is black and transparent until the first storm of a
// session, and a black disc of that last alpha after it. 0x007edee0 replaces (does not scale) the
// alpha of every vertex within 0.4 units above the horizon with the fade, for all three bodies.

import * as THREE from "three";

import {
  CLOUD_FRAGMENT_SHADER, CLOUD_LIGHT_HEIGHT, CLOUD_STORM_DIMMING, CLOUD_STORM_LIGHT_HEIGHT, CLOUD_TEXTURE_SIZE,
  CLOUD_VERTEX_SHADER, DayNightCloudTexture, buildCloudDomeGeometry, cloudDensityByte, cloudDomeUv,
  cloudTextureUv, createCloudDataTexture, createCloudShading, setCloudBands, type CloudShading,
} from "./SkyClouds.js"; // 23.10 (7.43)
import {
  MOON_GLARE, SUN_GLARE, glareAlpha, glareDimming, glareFacing, glareSize, glareStep, glareTarget,
  moonGlareCloudTerm, occludedGlareTarget, sunGlareCloudTerm, type GlareSpec,
} from "./SkyGlare.js"; // 13.10 7.04; 15.11 (sky8): occlusion and dimming
import { glareOnScreen } from "./SkyGlareOcclusion.js"; // 15.11 (sky8, 7.04)
import type { ModelTextureStatus } from "../data/TextureLoad.js";
import { textureUrl } from "../models/Wvm.js";

/** Half-minutes in a game day (the Light.dbc clock), as `LightClient.DAY_HALF_MINUTES`. */
const DAY_HALF_MINUTES = 2880;

/** 0xa1047c: the bodies sit 12 units from the camera; their quads are `scale` units across. */
export const SKY_CELESTIAL_DISTANCE = 12;
/** 0x7edee0 (0x9f98d8, ×2.5 at 0x9edce8): vertices within 0.4 units above the horizon fade out. */
export const SKY_HORIZON_FADE = 0.4;
/** 0xa241a0 → 0xd38e84: the second moon's cycle, in game days. */
export const MOON2_PERIOD_DAYS = 1.7;
/** 0x7f2790: base scales (sun 1.0, moon 1.75 at 0xa1ea74, second moon 1.0). */
export const SUN_BASE_SCALE = 1;
export const MOON_BASE_SCALE = 1.75;
export const MOON2_BASE_SCALE = 1;
/** 0x7efae0 (0xa41ca4, 0xa41ca0): the clouds take the sun's light in [0.2014, 0.9236) of the day. */
export const CLOUD_SUN_FROM = 0.2013888955116272;
export const CLOUD_SUN_UNTIL = 0.9236111044883728;

export const SKY_SUN_TEXTURE = "Textures\\sunCenter.blp";
export const SKY_MOON_TEXTURE = "Textures\\moon.blp";
export const SKY_MOON2_TEXTURE = "Textures\\moon02.blp";
export const SKY_STARS_MODEL = "Environments\\Stars\\Stars.m2";

/** Flat `[time0, value0, time1, value1, …]` keys over the fraction of the day. */
export type SkyKeys = readonly number[];

// The tables 0x7eecc0 fills once (guard bits at 0xd39208), as (fraction of day, radians / scale).
/** 0xd391e0: the sun's polar angle — 100° (under the horizon) at 05:30 and 21:30, 5° at noon. */
export const SUN_POLAR: SkyKeys = [
  0.2291666716337204, 1.7453292608261108, 0.4965277910232544, 0.0872664675116539,
  0.5, 0.0872664675116539, 0.5034722089767456, 0.0872664675116539, 0.8958333134651184, 1.7453292608261108,
];
/** 0xd391c8: the sun's azimuth — a constant 45°: it rises and sets on one bearing. */
export const SUN_AZIMUTH: SkyKeys = [
  0.2291666716337204, 0.7853981852531433, 0.5, 0.7853981852531433, 0.8958333134651184, 0.7853981852531433,
];
/** 0xd39128: the sun's size — twice its noon size near the horizon. */
export const SUN_SCALE: SkyKeys = [0.25, 2, 0.28125, 1, 0.84375, 1, 0.875, 2];
/** 0xd391a0 (and 0xd39160 for the second moon): 35° from the zenith around midnight, set 04:00–22:00. */
export const MOON_POLAR: SkyKeys = [
  0, 0.6108652353286743, 0.0034722222480922937, 0.6108652353286743, 0.1666666716337204, 1.7453292608261108,
  0.9166666865348816, 1.7453292608261108, 0.9965277910232544, 0.6108652353286743,
];
/** 0xd39188: the moon's azimuth, 45° like the sun's. */
export const MOON_AZIMUTH: SkyKeys = [
  0, 0.7853981852531433, 0.1666666716337204, 0.7853981852531433, 0.9166666865348816, 0.7853981852531433,
];
/** 0xd39148: the second moon's azimuth drifts 135° → 150° → 165° over its own cycle. */
export const MOON2_AZIMUTH: SkyKeys = [
  0, 2.356194496154785, 0.1666666716337204, 2.6179938316345215, 0.9166666865348816, 2.879793405532837,
];
/** 0xd39108: both moons' size — 1 around midnight, 1.5 while set. */
export const MOON_SCALE: SkyKeys = [
  0.0416666716337204, 1, 0.1666666716337204, 1.5, 0.9166666865348816, 1.5, 0.9993056058883667, 1,
];
/** 0xaf4c20: star visibility — full 00:00–03:00, gone 04:30–22:30. */
export const STAR_ALPHA: SkyKeys = [0.125, 1, 0.1875, 0, 0.9375, 0, 1, 1];

/** The client's key interpolator (0x7ed3b0). Empty tables answer 0. */
export function skyKeyCurve(keys: SkyKeys, time: number): number {
  const count = keys.length >> 1;
  if (count === 0) return 0;
  const t = Number.isFinite(time) ? Math.max(0, Math.min(1, time)) : 0;
  let next = 0;
  while (next < count && !(t <= keys[next * 2]!)) next++;
  let previous: number;
  if (next === count) {
    next = 0;
    previous = count - 1;
  } else {
    previous = next === 0 ? count - 1 : next - 1;
  }
  const from = keys[previous * 2]!;
  const fromValue = keys[previous * 2 + 1]!;
  let span = keys[next * 2]! - from;
  if (Math.abs(span) < 0.001) return fromValue;
  if (span < 0) span += 1;
  let into = t - from;
  if (into < 0) into += 1;
  return fromValue + (keys[next * 2 + 1]! - fromValue) * (into / span);
}

/** Fraction of the game day for a Light.dbc time in half-minutes. */
export function skyDayFraction(time: number): number {
  const safe = Number.isFinite(time) ? time : 0;
  return (((safe % DAY_HALF_MINUTES) + DAY_HALF_MINUTES) % DAY_HALF_MINUTES) / DAY_HALF_MINUTES;
}

/** The second moon's clock: where it is in its 1.7-day cycle (0x7eecc0, 16.16 fixed point there). */
export function moon2Fraction(day: number, fraction: number): number {
  const total = (Number.isFinite(day) ? day : 0) + (Number.isFinite(fraction) ? fraction : 0);
  const cycles = total / MOON2_PERIOD_DAYS;
  const value = cycles - Math.floor(cycles);
  return value >= 1 ? 0 : value;
}

export interface SkyVector { x: number; y: number; z: number }

/**
 * A body's unit direction in scene space from the client's polar angle and azimuth.
 *
 * The client places it at (cos az · sin polar, sin az · sin polar, cos polar) in world axes — X north,
 * Y west, Z up — and the scene draws world (x, y, z) as (x, z, −y).
 */
export function celestialDirection<T extends SkyVector>(polar: number, azimuth: number, target: T): T {
  const ring = Math.sin(polar);
  target.x = Math.cos(azimuth) * ring;
  target.y = Math.cos(polar);
  target.z = -Math.sin(azimuth) * ring;
  return target;
}

/** One body of the sky at one moment: direction (scene, unit) and quad size in client units. */
export interface CelestialBody extends SkyVector { scale: number }

export interface CelestialFrame {
  sun: CelestialBody;
  moon: CelestialBody;
  moon2: CelestialBody;
  /** 0..1, the stars model's alpha (the byte the client keeps, over 255). */
  stars: number;
}

export function createCelestialFrame(): CelestialFrame {
  return {
    sun: { x: 0, y: 1, z: 0, scale: 1 },
    moon: { x: 0, y: 1, z: 0, scale: 1 },
    moon2: { x: 0, y: 1, z: 0, scale: 1 },
    stars: 0,
  };
}

/** Fills `out` for a fraction of the day and a day number; no allocation. */
export function computeCelestialFrame(fraction: number, day: number, out: CelestialFrame): CelestialFrame {
  const t = Number.isFinite(fraction) ? fraction : 0;
  celestialDirection(skyKeyCurve(SUN_POLAR, t), skyKeyCurve(SUN_AZIMUTH, t), out.sun);
  out.sun.scale = skyKeyCurve(SUN_SCALE, t) * SUN_BASE_SCALE;
  celestialDirection(skyKeyCurve(MOON_POLAR, t), skyKeyCurve(MOON_AZIMUTH, t), out.moon);
  out.moon.scale = skyKeyCurve(MOON_SCALE, t) * MOON_BASE_SCALE;
  const second = moon2Fraction(day, t);
  celestialDirection(skyKeyCurve(MOON_POLAR, second), skyKeyCurve(MOON2_AZIMUTH, second), out.moon2);
  out.moon2.scale = skyKeyCurve(MOON_SCALE, second) * MOON2_BASE_SCALE;
  out.stars = starAlpha(t);
  return out;
}

/** 0x7ee0d0: the stars' alpha byte (curve × 254 + 1, rounded) over 255; drawn above 1/255. */
export function starAlpha(fraction: number): number {
  return Math.round(skyKeyCurve(STAR_ALPHA, fraction) * 254 + 1) / 255;
}

/** Whether the stars model is drawn at all for this alpha (the client tests the byte for > 1). */
export function starsDrawn(alpha: number): boolean {
  return Math.round(alpha * 255) > 1;
}

/**
 * Whether a loaded LightSkybox model hides the procedural sky's bodies, stars and clouds
 * (0x7f09b0): a model that is actually loaded, and `Flags & 2` clear. A flag-2 model is an overlay
 * (auroras, Dalaran's «Scarlet» sky) and the bodies show under it.
 */
export function skyboxCoversSky(skyboxLoaded: boolean, flags: number): boolean {
  return skyboxLoaded && ((Number.isFinite(flags) ? flags : 0) & 2) === 0;
}

/**
 * The time a LightSkybox clip is posed at (0x7ecf20). `Flags & 1`: laid over the game day — what
 * the renderer has always done. Otherwise the clip loops on the wall clock. A body without the v5
 * channels (an old gateway) carries no flags, so it keeps the day-synced behaviour exactly.
 */
export function skyboxClipTimeMs(
  lightTime: number,
  durationMs: number,
  wallMs: number,
  flags: number,
  skyChannels: boolean,
): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 0;
  if (!skyChannels || ((Number.isFinite(flags) ? flags : 0) & 1) !== 0) {
    return skyDayFraction(lightTime) * durationMs;
  }
  const wall = Number.isFinite(wallMs) ? wallMs : 0;
  return ((wall % durationMs) + durationMs) % durationMs;
}

/**
 * The noise level clouds start at (0x7efd00): the client keeps `round((1 − band3) × 255)` as an
 * unsigned value and compares its low byte, so a band above 1 wraps rather than clamping.
 */
export function cloudCoverThreshold(density: number): number {
  const safe = Number.isFinite(density) ? density : 0;
  const byte = ((Math.round((1 - safe) * 255) % 256) + 256) % 256;
  return byte / 255;
}

/**
 * 05.10: review A7b-6. Whether another pass draws a sun at the renderer's own sun direction, so the
 * client-placed sun quad must give way («one sun»). The classic radial shafts draw their source at
 * `godRaySunDirection` while their slider is up. 22.10 (7.30): under the cinematic chain no pass
 * draws a disc over the sky (`CinematicSky.ts`); the quad and its glare move there (`sunAt`).
 */
export function skyPostDrawsSun(
  cinematicActive: boolean,
  _cinematicBloom: boolean,
  _cinematicStrength: number,
  godRaysActive: boolean,
  godRayScale: number,
): boolean {
  // 22.10 (7.30): the chain draws no disc over the sky any more; the quad moves to its sun instead
  // (`SkyCelestialInput.sunAt`).
  if (cinematicActive) return false;
  return godRaysActive && godRayScale > 0;
}

/** Which body lights the clouds at this fraction of the day (0x7efae0). */
export function cloudLightIsSun(fraction: number): boolean {
  return fraction >= CLOUD_SUN_FROM && fraction < CLOUD_SUN_UNTIL;
}

// --- GPU side --------------------------------------------------------------------------------

/** Radius the sky's bodies are drawn at: inside the 800-unit dome, inside the far plane. */
export const SKY_LAYER_RADIUS = 700;
const CLOUD_RADIUS = 760;

/** Billboard a unit quad at its object origin, rolled to the horizon like the client's basis (0x9abb60). */
export const CELESTIAL_VERTEX_SHADER = `
uniform float celestialSize;
varying vec2 vCelestialUv;
varying vec3 vCelestialDirection;
void main() {
  vec3 centre = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 facing = normalize(centre - cameraPosition);
  vec3 side = cross(facing, vec3(0.0, 1.0, 0.0));
  float sideLength = length(side);
  side = sideLength > 0.0001 ? side / sideLength : vec3(1.0, 0.0, 0.0);
  vec3 lift = cross(side, facing);
  vec3 world = centre + (side * position.x + lift * position.y) * celestialSize;
  vCelestialUv = uv;
  vCelestialDirection = world - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

export const CELESTIAL_FRAGMENT_SHADER = `
uniform sampler2D celestialMap;
uniform vec3 celestialColour;
uniform float celestialOpacity;
uniform float celestialHorizon;
varying vec2 vCelestialUv;
varying vec3 vCelestialDirection;
void main() {
  float height = normalize(vCelestialDirection).y * celestialHorizon;
  if (height <= 0.0) discard;
  vec4 texel = texture2D(celestialMap, vCelestialUv);
  // 13.10 7.04: 0x7edee0 replaces the body's alpha with the fade near the horizon.
  float alpha = texel.a * (height < 1.0 ? height : celestialOpacity);
  if (alpha <= 0.0) discard;
  gl_FragColor = vec4(texel.rgb * celestialColour, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** 13.10 7.04: a glare quad (0x9ac400) — no horizon clip, alpha from the update; blended additively. */
export const GLARE_FRAGMENT_SHADER = `
uniform sampler2D celestialMap;
uniform vec3 celestialColour;
uniform float celestialOpacity;
uniform float celestialHorizon;
varying vec2 vCelestialUv;
varying vec3 vCelestialDirection;
void main() {
  vec4 texel = texture2D(celestialMap, vCelestialUv);
  float alpha = texel.a * celestialOpacity;
  if (alpha <= 0.0) discard;
  gl_FragColor = vec4(texel.rgb * celestialColour, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// 23.10 (7.43): the cloud programs live with the client's cloud texture (`SkyClouds.ts`).
export { CLOUD_FRAGMENT_SHADER, CLOUD_VERTEX_SHADER };

/** What the renderer hands over each frame; owned and mutated by the renderer, never reallocated. */
export interface SkyCelestialInput {
  /** The v5 channels exist, the sky is on screen and no LightSkybox model covers it. */
  enabled: boolean;
  /** Light.dbc time in half-minutes. */
  time: number;
  /** Day number for the second moon's cycle. */
  day: number;
  /** Packed 0xRRGGBB display-space colours: band 9 (bodies), 10/11/12 (clouds). */
  sunColour: number;
  sunHalo: number;
  cloudA: number;
  cloudB: number;
  /** Light float band 3. */
  cloudDensity: number;
  /** 0..1 storm blend (`WeatherFade.storm`, the client's 0xd38b88). */
  storm: number;
  /**
   * Another pass draws the sun (the cinematic post's HDR disc, the shafts' synthetic disc) at the
   * renderer's own sun direction; the client-placed sun quad then stays hidden so there is one sun.
   */
  postSun: boolean;
  /**
   * 22.10 (7.30): the sun's quad and its glare stand at (`sunAtX`, `sunAtY`, `sunAtZ`), a unit
   * scene-space direction, instead of the client's bearing. The cinematic chain lights the world
   * from the renderer's own sun and no longer draws a disc over the sky (`CinematicSky.ts`): the
   * client's quad and glare are the one sun there, where the shafts and the haze point.
   */
  sunAt: boolean;
  sunAtX: number;
  sunAtY: number;
  sunAtZ: number;
  /** Seconds, for the clouds' drift. */
  seconds: number;
  /** 13.10 7.04: the camera's unit view direction in scene space (the glare's facing term). */
  viewX: number;
  viewY: number;
  viewZ: number;
  /**
   * 13.10 7.04: a LightSkybox model is drawn (overlay or not). The glare is scaled by 1 − its
   * weight (0x7ef6e0 reads 0x00d38b60 / 0x00d38b70…78); the renderer has no weights, so a drawn
   * skybox counts as weight 1 — exact away from the edges of light volumes.
   */
  skyboxPresent: boolean;
  /**
   * 15.11 (sky8, 7.04): the ray half of each glare's occlusion (`SkyGlareOcclusion.glareRayClear`), 1 clear and 0
   * hidden, measured on the page for the client's own sun and moon; 1 when nobody measured.
   */
  sunRay: number;
  moonRay: number;
  /** 15.11 (sky8, 7.04): the camera the frame is drawn with, for the on-screen half of the occlusion; none, none asked. */
  camera: THREE.Camera | undefined;
}

export function createSkyCelestialInput(): SkyCelestialInput {
  return {
    enabled: false, time: 0, day: 0, sunColour: 0, sunHalo: 0, cloudA: 0, cloudB: 0,
    cloudDensity: 0, storm: 0, postSun: false, sunAt: false, sunAtX: 0, sunAtY: 1, sunAtZ: 0, seconds: 0, viewX: 0, viewY: 0, viewZ: -1, skyboxPresent: false,
    sunRay: 1, moonRay: 1, camera: undefined,
  };
}

/** 13.10 7.04: one glare's mesh and the state 0x7ef6e0 keeps between frames (`current`, +0x30). */
interface GlareMesh {
  readonly spec: GlareSpec;
  readonly mesh: THREE.Mesh;
  readonly uniforms: BodyMesh["uniforms"];
  readonly path: string;
  texture: THREE.Texture | undefined;
  current: number;
}

/** Texture fetch and its readiness, supplied by the renderer (a failed fetch must draw nothing). */
export interface SkyTextureSource {
  load(path: string): THREE.Texture;
  ready(texture: THREE.Texture): boolean;
}

/** The client textures through the gateway's `/texture` route and a loader the caller owns. */
export function skyTextureSource(
  baseUrl: string,
  loader: { load(url: string): THREE.Texture; status(texture: THREE.Texture): ModelTextureStatus },
): SkyTextureSource {
  return {
    load: (path) => loader.load(textureUrl(baseUrl, path)),
    ready: (texture) => loader.status(texture) === "ready",
  };
}

interface BodyMesh {
  mesh: THREE.Mesh;
  uniforms: {
    celestialMap: { value: THREE.Texture | null };
    celestialColour: { value: THREE.Color };
    celestialOpacity: { value: number };
    celestialSize: { value: number };
    celestialHorizon: { value: number };
  };
  path: string;
  texture: THREE.Texture | undefined;
}

/**
 * 13.10 7.04: the second moon's colour alpha (0x00d38e77): 0 from the start of the session, then
 * round((1 − storm) × 255) / 255 each frame a storm blends in, kept when it ends.
 */
export function moon2Alpha(previous: number, storm: number): number {
  const s = Number.isFinite(storm) ? Math.max(0, Math.min(1, storm)) : 0;
  return s !== 0 ? Math.round((1 - s) * 255) / 255 : previous;
}

/**
 * The procedural sky's bodies, stars and clouds, as one camera-centred group for the sky scene.
 * Nothing in `update` allocates: three quads, one cloud dome, an optional stars node.
 */
export class SkyCelestials {
  readonly group = new THREE.Group();
  readonly frame = createCelestialFrame();
  readonly #quad = new THREE.PlaneGeometry(1, 1);
  readonly #bodies: BodyMesh[];
  readonly #cloud: THREE.Mesh;
  /** 23.10 (7.43): the client's cloud texture (0x7efd00), its GPU copy and the pass's lighting. */
  readonly #cloudTexture = new DayNightCloudTexture();
  readonly #cloudMap = createCloudDataTexture(this.#cloudTexture.pixels);
  readonly #cloudShading = createCloudShading();
  readonly #cloudUv = new Float64Array(2);
  readonly #cloudUniforms = { cloudMap: { value: this.#cloudMap as THREE.Texture } };
  #stars: THREE.Object3D | undefined;
  #starMaterials: readonly THREE.Material[] = [];
  #starBaseOpacity: readonly number[] = [];
  #source: SkyTextureSource | undefined;
  /** 13.10 7.04: the sun's and the moon's glare (`SkyGlare.ts`). */
  readonly #glares: GlareMesh[];
  /** 22.10 (7.30): the sun body when `SkyCelestialInput.sunAt` moves it; reused, never reallocated. */
  readonly #movedSun: CelestialBody = { x: 0, y: 1, z: 0, scale: 1 };
  /** 13.10 7.04: the second moon's sticky colour alpha (`moon2Alpha`). */
  #moon2Alpha = 0;
  /** 13.10 7.04: the previous update's `seconds`, for the glare's frame time (0x00d38b48). */
  #lastSeconds: number | undefined;
  /** 15.11 (sky8, 7.04): the sun glare's +0xa4 (0x00d38f4c) from the last update (`glareDimming`). */
  #sunGlareDimming = 0;
  /**
   * 13.10 7.04 (the clearStars defect): told before a stars node leaves the group, so its owner can
   * take it off the program warm-up it registered it with (`ProgramWarmup.unregisterObject`).
   */
  onStarsRemoved: ((node: THREE.Object3D) => void) | undefined;

  constructor() {
    this.group.name = "skyCelestials";
    this.group.visible = false;
    this.#bodies = [SKY_SUN_TEXTURE, SKY_MOON_TEXTURE, SKY_MOON2_TEXTURE].map((path, index) => {
      const uniforms = {
        celestialMap: { value: null as THREE.Texture | null },
        celestialColour: { value: new THREE.Color(1, 1, 1) },
        celestialOpacity: { value: 1 },
        celestialSize: { value: 1 },
        celestialHorizon: { value: SKY_CELESTIAL_DISTANCE / SKY_HORIZON_FADE },
      };
      const material = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: CELESTIAL_VERTEX_SHADER,
        fragmentShader: CELESTIAL_FRAGMENT_SHADER,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.#quad, material);
      mesh.name = index === 0 ? "skySun" : index === 1 ? "skyMoon" : "skyMoon2";
      mesh.frustumCulled = false;
      // Drawn after the dome (−1) and the stars, before the clouds and any LightSkybox (−0.5).
      mesh.renderOrder = -0.85 + index * 0.01;
      mesh.visible = false;
      this.group.add(mesh);
      return { mesh, uniforms, path, texture: undefined };
    });
    const cloudMaterial = new THREE.ShaderMaterial({
      uniforms: this.#cloudUniforms,
      vertexShader: CLOUD_VERTEX_SHADER,
      fragmentShader: CLOUD_FRAGMENT_SHADER,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide, // 0x9acd40 turns culling off
    });
    // 23.10 (7.43): the client's own dome (0x7f20e0): down to the horizon, faded over its last rings.
    this.#cloud = new THREE.Mesh(buildCloudDomeGeometry(CLOUD_RADIUS), cloudMaterial);
    this.#cloud.name = "skyClouds";
    this.#cloud.frustumCulled = false;
    this.#cloud.renderOrder = -0.75;
    this.#cloud.visible = false;
    this.group.add(this.#cloud);
    // 13.10 7.04: the glare, after the clouds (0x7f0870 runs after the sky's own draws), additive.
    this.#glares = [SUN_GLARE, MOON_GLARE].map((spec, index) => {
      const uniforms = {
        celestialMap: { value: null as THREE.Texture | null },
        celestialColour: { value: new THREE.Color(1, 1, 1) },
        celestialOpacity: { value: 0 },
        celestialSize: { value: 1 },
        celestialHorizon: { value: SKY_CELESTIAL_DISTANCE / SKY_HORIZON_FADE },
      };
      const material = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: CELESTIAL_VERTEX_SHADER,
        fragmentShader: GLARE_FRAGMENT_SHADER,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.SrcAlphaFactor,
        blendDst: THREE.OneFactor,
        blendEquation: THREE.AddEquation,
      });
      const mesh = new THREE.Mesh(this.#quad, material);
      mesh.name = index === 0 ? "skySunGlare" : "skyMoonGlare";
      mesh.frustumCulled = false;
      mesh.renderOrder = -0.7 + index * 0.01;
      mesh.visible = false;
      this.group.add(mesh);
      return { spec, mesh, uniforms, path: spec.texture, texture: undefined, current: 0 };
    });
  }

  /** Where the textures come from; set once the gateway is known. */
  setTextureSource(source: SkyTextureSource): void {
    this.#source = source;
  }

  /** Whether the stars model should be asked for (and kept resident) this frame. */
  get wantsStars(): boolean {
    return this.group.visible && starsDrawn(this.frame.stars) && this.#stars === undefined;
  }

  get hasStars(): boolean {
    return this.#stars !== undefined;
  }

  /**
   * Hands over the built stars node with its sky materials (already depth- and fog-free). Opacity
   * is the client's star alpha times each material's own.
   */
  setStars(node: THREE.Object3D, materials: readonly THREE.Material[]): void {
    this.clearStars();
    this.#stars = node;
    this.#starMaterials = materials;
    this.#starBaseOpacity = materials.map((material) => material.opacity);
    for (const material of materials) material.transparent = true;
    node.renderOrder = -0.9;
    node.traverse((child) => { child.renderOrder = -0.9; });
    this.group.add(node);
  }

  clearStars(): void {
    const node = this.#stars;
    if (!node) return;
    this.onStarsRemoved?.(node); // 13.10 7.04: before its materials are disposed
    this.group.remove(node);
    for (const material of this.#starMaterials) material.dispose();
    this.#stars = undefined;
    this.#starMaterials = [];
    this.#starBaseOpacity = [];
  }

  /** One frame. `camera` is the world camera position in scene space. */
  update(input: SkyCelestialInput, camera: THREE.Vector3): void {
    // 13.10 7.04: the glare's frame time, and the second moon's sticky alpha, follow the session
    // even while the layer is off (the client updates them whatever is drawn).
    const seconds = Number.isFinite(input.seconds) ? input.seconds : 0;
    const frameSeconds = this.#lastSeconds === undefined ? 0 : Math.max(0, Math.min(1, seconds - this.#lastSeconds));
    this.#lastSeconds = seconds;
    const storm = Math.max(0, Math.min(1, Number.isFinite(input.storm) ? input.storm : 0));
    this.#moon2Alpha = moon2Alpha(this.#moon2Alpha, storm);
    if (!input.enabled) {
      this.group.visible = false;
      for (const glare of this.#glares) glare.current = 0;
      this.#sunGlareDimming = 0; // 15.11 (sky8, 7.04): no glare, no dimming
      return;
    }
    this.group.visible = true;
    this.group.position.copy(camera);
    const fraction = skyDayFraction(input.time);
    const frame = computeCelestialFrame(fraction, input.day, this.frame);
    const bodies = this.#bodies;
    for (let index = 0; index < bodies.length; index++) {
      const body = bodies[index]!;
      const at = index === 0 ? this.#sunAt(input, frame.sun) : index === 1 ? frame.moon : frame.moon2;
      const texture = this.#texture(body);
      // The client clips the quad at the horizon (0x7edee0); it is gone once its top edge is under.
      const shown = texture !== undefined && at.y * SKY_CELESTIAL_DISTANCE + at.scale * 0.5 > 0 && storm < 1
        && !(index === 0 && input.postSun);
      body.mesh.visible = shown;
      if (!shown) continue;
      body.mesh.position.set(at.x * SKY_LAYER_RADIUS, at.y * SKY_LAYER_RADIUS, at.z * SKY_LAYER_RADIUS);
      body.uniforms.celestialSize.value = at.scale * SKY_LAYER_RADIUS / SKY_CELESTIAL_DISTANCE;
      if (index === 2) {
        // 13.10 7.04: the second moon's own colour — black, and see `moon2Alpha`.
        body.uniforms.celestialColour.value.setRGB(0, 0, 0);
        body.uniforms.celestialOpacity.value = this.#moon2Alpha;
        continue;
      }
      body.uniforms.celestialColour.value.setHex(input.sunColour & 0xffffff, THREE.SRGBColorSpace);
      body.uniforms.celestialOpacity.value = 1 - storm;
    }
    if (this.#stars) {
      const alpha = frame.stars;
      const drawn = starsDrawn(alpha);
      this.#stars.visible = drawn;
      if (drawn) {
        for (let index = 0; index < this.#starMaterials.length; index++) {
          this.#starMaterials[index]!.opacity = (this.#starBaseOpacity[index] ?? 1) * alpha;
        }
      }
    }
    this.#updateClouds(input, fraction, storm, frameSeconds);
    this.#updateGlare(input, fraction, storm, frameSeconds);
  }

  /** 13.10 7.04: 0x7ef6e0 and 0x9ac400 for the sun's and the moon's glare. */
  #updateGlare(input: SkyCelestialInput, fraction: number, storm: number, frameSeconds: number): void {
    for (let index = 0; index < this.#glares.length; index++) {
      const glare = this.#glares[index]!;
      const at = index === 0 ? this.#sunAt(input, this.frame.sun) : this.frame.moon;
      // 23.10 (7.43): 0x7efa30 reads the cloud texture's alpha under the body (12 units out).
      let cover = 0;
      if (this.#cloud.visible) {
        cloudTextureUv(at.x * SKY_CELESTIAL_DISTANCE, -at.z * SKY_CELESTIAL_DISTANCE, at.y * SKY_CELESTIAL_DISTANCE, this.#cloudUv);
        cover = this.#cloudTexture.densityAt(this.#cloudUv[0]!, this.#cloudUv[1]!);
      }
      const cloudTerm = index === 0 ? sunGlareCloudTerm(cover) : moonGlareCloudTerm(cover);
      // 15.11 (sky8, 7.04): the occlusion, asked only for a target that is not 0 (`SkyGlareOcclusion.ts`): on the
      // screen, and the page's ray clear — the ray follows the client's bearing, so a moved sun (`sunAt`) skips it.
      const target = occludedGlareTarget(glareTarget(glare.spec, cloudTerm, input.skyboxPresent ? 1 : 0, fraction),
        (input.camera === undefined || glareOnScreen(input.camera, at) ? 1 : 0)
          * (index === 0 ? (input.sunAt ? 1 : input.sunRay) : input.moonRay));
      glare.current = glareStep(glare.current, target, glare.spec, frameSeconds);
      const cosine = input.viewX * at.x + input.viewY * at.y + input.viewZ * at.z;
      if (index === 0) this.#sunGlareDimming = glareDimming(glare.spec, cosine, glare.current);
      const facing = glareFacing(glare.spec, cosine);
      // The body's colour alpha: 0xff, or (1 − storm) while a storm blends in (0x7f3230).
      const alpha = glareAlpha(glare.spec, storm !== 0 ? 1 - storm : 1, facing, glare.current);
      const texture = this.#glareTexture(glare);
      // One sun: the glare gives way with the quad when another pass draws the disc.
      const shown = alpha > 0 && texture !== undefined && !(index === 0 && input.postSun);
      glare.mesh.visible = shown;
      if (!shown) continue;
      glare.mesh.position.set(at.x * SKY_LAYER_RADIUS, at.y * SKY_LAYER_RADIUS, at.z * SKY_LAYER_RADIUS);
      glare.uniforms.celestialSize.value = glareSize(glare.spec, facing) * SKY_LAYER_RADIUS / SKY_CELESTIAL_DISTANCE;
      glare.uniforms.celestialColour.value.setHex(input.sunColour & 0xffffff, THREE.SRGBColorSpace);
      glare.uniforms.celestialOpacity.value = alpha;
    }
  }

  /** 22.10 (7.30): where the sun's quad and glare stand this frame (`SkyCelestialInput.sunAt`). */
  #sunAt(input: SkyCelestialInput, client: CelestialBody): CelestialBody {
    if (!input.sunAt) return client;
    const length = Math.hypot(input.sunAtX, input.sunAtY, input.sunAtZ);
    if (!(length > 0)) return client;
    const moved = this.#movedSun;
    moved.x = input.sunAtX / length;
    moved.y = input.sunAtY / length;
    moved.z = input.sunAtZ / length;
    moved.scale = client.scale;
    return moved;
  }

  #glareTexture(glare: GlareMesh): THREE.Texture | undefined {
    if (!glare.texture) {
      if (!this.#source) return undefined;
      glare.texture = this.#source.load(glare.path);
      glare.uniforms.celestialMap.value = glare.texture;
    }
    return this.#source?.ready(glare.texture) ? glare.texture : undefined;
  }

  /**
   * 23.10 (7.43): one frame of the client's clouds (0x7efd00 with 0x7efae0's lighting): 8 rows of the
   * texture, lit from the sun (the moon outside 04:50–22:10) as a point light over its spot on the
   * dome, uploaded when a pass is shown. The sun is the one drawn: under the cinematic chain it
   * stands at the chain's sun (`sunAt`), so the lit side of the clouds faces the disc on screen.
   */
  #updateClouds(input: SkyCelestialInput, fraction: number, storm: number, frameSeconds: number): void {
    const threshold = cloudCoverThreshold(input.cloudDensity);
    const shown = input.cloudDensity > 0 && threshold < 1;
    // Back from a pause (no clouds, a covering skybox, indoors): rewrite the whole texture at once.
    if (shown && !this.#cloud.visible) this.#cloudTexture.requestFullUpdate();
    this.#cloud.visible = shown;
    if (!shown) return;
    const shading = this.#cloudShading;
    setCloudBands(shading, input.sunHalo, input.cloudA, input.cloudB);
    const light = cloudLightIsSun(fraction) ? this.#sunAt(input, this.frame.sun) : this.frame.moon;
    cloudDomeUv(light.x, light.y, light.z, this.#cloudUv);
    shading.lightU = this.#cloudUv[0]! * CLOUD_TEXTURE_SIZE;
    shading.lightV = this.#cloudUv[1]! * CLOUD_TEXTURE_SIZE;
    shading.lightHeight = CLOUD_LIGHT_HEIGHT + CLOUD_STORM_LIGHT_HEIGHT * storm;
    shading.intensity = 1 - CLOUD_STORM_DIMMING * storm;
    shading.densityByte = cloudDensityByte(input.cloudDensity);
    if (this.#cloudTexture.update(frameSeconds, shading)) {
      this.#cloudMap.image.data = this.#cloudTexture.pixels;
      this.#cloudMap.needsUpdate = true;
    }
  }

  /**
   * 15.11 (sky8, 7.04): the sun glare's dimming from the last update (Wow.exe's 0x00d38f4c), which the next light
   * build takes the world's ambient and direct light down by (`SkyGlare.glareLightByte`); 0 while the layer is off.
   */
  get sunGlareDimming(): number {
    return this.#sunGlareDimming;
  }

  /** 23.10 (7.43): the lighting the last cloud rows were written with (tests, probes). */
  get cloudShading(): Readonly<CloudShading> {
    return this.#cloudShading;
  }

  /** 23.10 (7.43): the client's cloud texture behind the dome. */
  get cloudTexture(): DayNightCloudTexture {
    return this.#cloudTexture;
  }

  #texture(body: BodyMesh): THREE.Texture | undefined {
    if (!body.texture) {
      if (!this.#source) return undefined;
      body.texture = this.#source.load(body.path);
      body.uniforms.celestialMap.value = body.texture;
    }
    return this.#source?.ready(body.texture) ? body.texture : undefined;
  }

  /** Every material the group can draw, for program warm-up. */
  materials(): THREE.Material[] {
    return [...this.#bodies.map((body) => body.mesh.material as THREE.Material), this.#cloud.material as THREE.Material,
      ...this.#glares.map((glare) => glare.mesh.material as THREE.Material)]; // 13.10 7.04
  }

  dispose(): void {
    this.clearStars();
    for (const body of this.#bodies) {
      (body.mesh.material as THREE.Material).dispose();
      // The textures belong to the loader that made them (`SkyTextureSource`).
      body.texture = undefined;
    }
    for (const glare of this.#glares) { // 13.10 7.04
      (glare.mesh.material as THREE.Material).dispose();
      glare.texture = undefined;
    }
    this.#quad.dispose();
    this.#cloud.geometry.dispose();
    (this.#cloud.material as THREE.Material).dispose();
    this.#cloudMap.dispose(); // 23.10 (7.43)
    this.group.clear();
  }
}


/**
 * The sky copy of an M2 node's materials, as `#updateSkybox` makes them: unlit, fog-free, no
 * depth, the authored blend kept. Returns the new materials so the caller can drive their opacity.
 */
export function skyBasicMaterials(node: THREE.Object3D): THREE.Material[] {
  const made: THREE.Material[] = [];
  node.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const source = Array.isArray(child.material) ? child.material : [child.material];
    const next = source.map((value: THREE.Material) => {
      const standard = value as THREE.MeshStandardMaterial;
      const material = new THREE.MeshBasicMaterial({
        map: standard.map ?? null,
        color: standard.color?.clone() ?? new THREE.Color(0xffffff),
        transparent: value.transparent, opacity: value.opacity, alphaTest: value.alphaTest,
        side: value.side, depthTest: false, depthWrite: false,
        vertexColors: value.vertexColors,
      });
      material.blending = value.blending;
      material.premultipliedAlpha = value.premultipliedAlpha;
      material.fog = false;
      made.push(material);
      return material;
    });
    child.material = Array.isArray(child.material) ? next : next[0]!;
    child.frustumCulled = false;
  });
  return made;
}
