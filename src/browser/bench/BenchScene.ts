/**
 * 22.10 ARC-2 S6a: the bench scene's world half — the config, the scenario flags, the crowd and its per-frame
 * placement, the camera and the pushed unit-model table. Shared by the in-page harness (Harness.ts) and the page of
 * `--renderbridge worker` (WorkerBenchPage.ts), so both drive the same world; the renderer half is BenchRenderSide.ts.
 * Nothing here touches the renderer or the page.
 */

import { WorldState, type WorldObjectState } from "../../world/WorldState.js";
import { UPDATE_FIELDS } from "../../generated/updateFields.js";
import { MOVEMENT_FLAGS } from "../../world/MovementProtocol.js";
import type { UnitModel } from "../data/CreatureModelClient.js";
import { NO_RENDER_LOOKUPS, type RenderLookups } from "../renderworker/RenderLookups.js";
import type { RenderFrameTime } from "../render/WorldRenderer3D.js";
import type { SettingValues } from "../ui/SettingsModel.js";
import type { BenchCastsConfig } from "./BenchSpellCasts.js";

export interface BenchGraphics {
  lightingQuality: number; grassRadius: number; grassDense: boolean; grassDensity: number; fullscreenGlow: boolean;
  godRays?: boolean;
}

export interface BenchConfig {
  seed: number; width: number; height: number; pixelRatio: number; durationSeconds: number;
  warmupSeconds: number; timeoutSeconds: number; halfMinute: number;
  /** 25.10 (7.51): `z`, a floor the player stands on above the terrain (Dalaran floats over Crystalsong). */
  route: { map: number; x: number; y: number; dx: number; dy: number; z?: number | undefined };
  graphics: BenchGraphics;
  /** A dense city square: a fixed WMO floor, a mixed population and the live client's settings. */
  city: { map: number; x: number; y: number; z: number; population: number; spacing: number; walkers: number;
    orbit: number; pitch: number; displays: number[]; graphics: BenchGraphics;
    /** 25.10 (perf): a casting crowd (BenchSpellCasts.ts); absent in bench/city.json. */
    casts?: BenchCastsConfig;
    /**
     * 06.11 (12.13): `riders` of the standing crowd sit on these mount displays (UNIT_FIELD_MOUNTDISPLAYID), spread
     * evenly over it (bench/city-riders.json); absent in bench/city.json.
     */
    mounts?: BenchMountsConfig;
    /**
     * 11.12 (12.27): what a server shows around the point — its creature and game object spawns, each at its own
     * place (`bench/real-city.mjs` writes them from a world database dump). The grid crowd is then the player alone
     * (`population` 1), and `displays` are the spawns' creature displays.
     */
    spawns?: BenchSpawns;
    /** 11.12 (12.27): the display rows of the spawned game objects, as the live page's cache hands them over. */
    gameObjectDisplays?: Array<{ id: number; model: string }> };
  /** `bench/run.mjs --settings`: a player's account settings, pushed like the page pushes them. */
  settings?: SettingValues;
  /**
   * `bench/lookdev.mjs`: a fixed camera (yaw, pitch, orbit) over the scenario's own route, a weather
   * packet handed to the renderer as the world would, and how many frames `view()` lets run
   * before it reads the pixels (rain, wind and the veil need a few seconds to settle). Never part
   * of a measurement: lookdev frames are looked at, not timed.
   */
  view?: { yaw: number; pitch: number; orbit: number };
  weather?: { state: number; intensity: number; abrupt: boolean } | null;
  viewFrames?: number;
  /**
   * 23.10 (7.48): `bench/lookdev.mjs --hd-textures`: the HD generation the page is told, as `/client/patch-status`
   * tells a live page; with "Sharp effect textures" («Чёткие текстуры эффектов») on, effect textures are then asked for
   * with `hd=`.
   */
  hdTextureGeneration?: string;
  /** 04.11 (7.62): `bench/lookdev.mjs --refined-models`: as `/client/patch-status` tells a live page. */
  refinedModelGeneration?: string;
  /**
   * 25.10 (7.51): `bench/lookdev.mjs --allow-unsettled`: a scene still loading at the deadline goes on (a light trace
   * of Dalaran, whose model set outgrows the 256-model cache and never settles) instead of failing the run.
   */
  allowUnsettled?: boolean;
}

export interface BenchMountsConfig { readonly displays: readonly number[]; readonly riders: number }

/** 11.12 (12.27): one creature spawn of a real city (`creature` joined with its template and addon rows). */
export interface BenchCreatureSpawn {
  guid: number; entry: number; display: number; x: number; y: number; z: number; o: number; scale: number; level: number;
  faction: number; npcFlags: number; unitFlags: number; mount?: number; standState?: number; emote?: number;
  /** `creature_equip_template`: main hand, off hand, ranged. */
  items?: number[];
}
/** 11.12 (12.27): one game object spawn (`gameobject` joined with its template and addon rows). */
export interface BenchObjectSpawn {
  guid: number; entry: number; type: number; display: number; x: number; y: number; z: number; o: number;
  /** `gameobject.rotation0..3` (x, y, z, w); all zero when the spawn is turned by its orientation alone. */
  rotation: number[];
  scale: number; state: number; animProgress: number; parentRotation?: number[];
}
export interface BenchSpawns { creatures: BenchCreatureSpawn[]; gameObjects: BenchObjectSpawn[] }

const floatView = new DataView(new ArrayBuffer(4));
/** A float as the 32 bits an update field carries. */
function floatBits(value: number): number {
  floatView.setFloat32(0, value, true);
  return floatView.getUint32(0, true);
}

/**
 * 11.12 (12.27): the spawns as the objects a server's create blocks leave in the world state — a creature with the
 * fields its look is read from (display, scale, mount, stand state, emote, the items in its hands), a game object with
 * its display, its type and state byte and its rotation. The guids are the server's (high part 0xF130 and 0xF110, the
 * entry, the spawn's number). Nothing moves: the creatures stand where they are spawned.
 */
export function addBenchSpawns(state: WorldState, spawns: BenchSpawns): void {
  const F = UPDATE_FIELDS;
  const still = { movementFlags: 0, updateFlags: 0, targetGuid: undefined, runSpeed: 7, turnRate: undefined, motion: undefined,
    glide: undefined, transport: undefined, speeds: undefined, transportTime: undefined };
  for (const spawn of spawns.creatures) {
    const guid = 0xF130000000000000n | (BigInt(spawn.entry) << 24n) | BigInt(spawn.guid);
    const fields = new Map<number, number>([[F.OBJECT_FIELD_ENTRY.offset, spawn.entry],
      [F.OBJECT_FIELD_SCALE_X.offset, floatBits(spawn.scale || 1)],
      [F.UNIT_FIELD_DISPLAYID.offset, spawn.display], [F.UNIT_FIELD_NATIVEDISPLAYID.offset, spawn.display],
      [F.UNIT_FIELD_HEALTH.offset, 100], [F.UNIT_FIELD_MAXHEALTH.offset, 100], [F.UNIT_FIELD_LEVEL.offset, spawn.level],
      [F.UNIT_FIELD_FACTIONTEMPLATE.offset, spawn.faction], [F.UNIT_FIELD_FLAGS.offset, spawn.unitFlags >>> 0],
      [F.UNIT_NPC_FLAGS.offset, spawn.npcFlags >>> 0]]);
    if (spawn.mount) fields.set(F.UNIT_FIELD_MOUNTDISPLAYID.offset, spawn.mount);
    if (spawn.standState) fields.set(F.UNIT_FIELD_BYTES_1.offset, spawn.standState & 0xff);
    if (spawn.emote) fields.set(F.UNIT_NPC_EMOTESTATE.offset, spawn.emote);
    (spawn.items ?? []).forEach((item, slot) => { if (item > 0) fields.set(F.UNIT_VIRTUAL_ITEM_SLOT_ID.offset + slot, item); });
    state.objects.set(guid, { ...still, guid, typeId: 3,
      position: { x: spawn.x, y: spawn.y, z: spawn.z, orientation: spawn.o }, fields });
  }
  for (const spawn of spawns.gameObjects) {
    const guid = 0xF110000000000000n | (BigInt(spawn.entry) << 24n) | BigInt(spawn.guid);
    const fields = new Map<number, number>([[F.OBJECT_FIELD_ENTRY.offset, spawn.entry],
      [F.OBJECT_FIELD_SCALE_X.offset, floatBits(spawn.scale || 1)], [F.GAMEOBJECT_DISPLAYID.offset, spawn.display],
      [F.GAMEOBJECT_FLAGS.offset, 0],
      // GAMEOBJECT_BYTES_1: the state, the type, the art kit, the animation progress.
      [F.GAMEOBJECT_BYTES_1.offset, ((spawn.state & 0xff) | ((spawn.type & 0xff) << 8) | ((spawn.animProgress & 0xff) << 24)) >>> 0]]);
    const parent = spawn.parentRotation ?? [0, 0, 0, 1];
    for (let index = 0; index < 4; index++) fields.set(F.GAMEOBJECT_PARENTROTATION.offset + index, floatBits(parent[index] ?? 0));
    const [x = 0, y = 0, z = 0, w = 0] = spawn.rotation;
    const rotated = x !== 0 || y !== 0 || z !== 0 || w !== 0;
    state.objects.set(guid, { ...still, guid, typeId: 5,
      position: { x: spawn.x, y: spawn.y, z: spawn.z, orientation: spawn.o }, fields,
      // GameObject::Create: a spawn without a rotation of its own is turned by its orientation alone.
      rotation: rotated ? { x, y, z, w } : { x: 0, y: 0, z: Math.sin(spawn.o / 2), w: Math.cos(spawn.o / 2) } });
  }
}

/**
 * 06.11 (12.13): the mount display unit `index` of a city crowd of `count` rides, or undefined: every `stride`-th NPC
 * from the first, so the riders are spread over the square. The crowd asks only for its standing NPCs.
 */
export function benchRiderMount(mounts: BenchMountsConfig | undefined, count: number, index: number): number | undefined {
  if (!mounts || mounts.riders <= 0 || mounts.displays.length === 0 || index < 1) return undefined;
  const stride = Math.max(1, Math.floor((count - 1) / mounts.riders));
  const rider = (index - 1) / stride;
  return Number.isInteger(rider) && rider < mounts.riders ? mounts.displays[rider % mounts.displays.length] : undefined;
}

export interface BenchScenario {
  readonly name: string;
  readonly worldCrowd: boolean;
  /**
   * `city-arrival`: the city square without its crowd during preparation; the crowd then comes into
   * range while the clock runs, eight units a second, as it does when a rider enters a city. The
   * plain `city` builds everyone before timing, so it never measures a unit's first appearance.
   */
  readonly arrival: boolean;
  readonly city: boolean;
  /** The scenarios drawn by WorldRenderer3D (the others are a plain three.js crowd). */
  readonly movement: boolean;
  readonly count: number;
  readonly graphics: BenchGraphics;
  readonly map: number;
}

export const ARRIVAL_GROUP = 8;

export function benchScenario(config: BenchConfig, name: string): BenchScenario {
  const worldCrowd = name.startsWith('world-crowd-');
  const arrival = name === 'city-arrival';
  const city = name === 'city' || arrival;
  const movement = name === 'movement' || worldCrowd || city;
  const count = name === 'movement' ? 10 : city ? config.city.population : Number(name.split('-').at(-1));
  if (!city && ![10, 50, 64, 200].includes(count)) throw new Error('Invalid scenario');
  return { name, worldCrowd, arrival, city, movement, count,
    graphics: city ? config.city.graphics : config.graphics, map: city ? config.city.map : config.route.map };
}

/** The measured scenario's renderer phases, in column order. */
export function benchPhaseNames(scenario: BenchScenario): string[] {
  return scenario.movement
    ? ['query', 'setup', 'terrain', 'env', 'ground', 'objects', 'units', 'visuals', 'warm', 'evict', 'submit']
    : ['animation', 'submit'];
}

/** The crowd of a world scenario: the player first, then the NPCs, placed for a moment of the run. */
export class BenchCrowd {
  readonly state = new WorldState();
  readonly objects: WorldObjectState[] = [];

  constructor(readonly config: BenchConfig, readonly scenario: BenchScenario, displayIdOf: (index: number) => number) {
    const { city, worldCrowd, arrival, count } = scenario;
    for (let i = 0; i < count; i++) {
      const npc = (worldCrowd || city) && i > 0;
      // City walkers run small loops; everyone else in a crowd stands, as vendors and guards do.
      const walking = city
        ? npc && i % Math.max(1, Math.floor(count / Math.max(1, config.city.walkers))) === 0
        : !npc;
      const object: WorldObjectState = { guid: BigInt(i + 1), typeId: npc ? 3 : 4,
        position: { x: config.route.x, y: config.route.y, z: 60, orientation: Math.PI },
        movementFlags: walking ? MOVEMENT_FLAGS.forward : 0, updateFlags: 0, targetGuid: undefined,
        runSpeed: 7, turnRate: undefined, motion: undefined, glide: undefined,
        transport: undefined, speeds: undefined, transportTime: undefined,
        fields: new Map([[UPDATE_FIELDS.UNIT_FIELD_DISPLAYID.offset, displayIdOf(i)],
          [UPDATE_FIELDS.UNIT_FIELD_HEALTH.offset, 100], [UPDATE_FIELDS.UNIT_FIELD_MAXHEALTH.offset, 100]]) };
      const mount = city && npc && !walking ? benchRiderMount(config.city.mounts, count, i) : undefined; // 06.11 (12.13)
      if (mount !== undefined) object.fields.set(UPDATE_FIELDS.UNIT_FIELD_MOUNTDISPLAYID.offset, mount);
      if (!arrival || i === 0) this.state.objects.set(object.guid, object);
      this.objects.push(object);
    }
    if (city && config.city.spawns) addBenchSpawns(this.state, config.city.spawns); // 11.12 (12.27)
    this.state.selfGuid = this.objects[0]!.guid;
  }

  /** The point the camera and the scenery query follow at `fraction` of the route (the player's own x and y). */
  routeX(fraction: number): number {
    const { config, scenario } = this;
    const angle = fraction * Math.PI * 2;
    return scenario.city ? config.city.x
      : config.route.x + (scenario.worldCrowd ? Math.cos(angle) * 22 : config.route.dx * fraction);
  }

  routeY(fraction: number): number {
    const { config, scenario } = this;
    const angle = fraction * Math.PI * 2;
    return scenario.city ? config.city.y
      : config.route.y + (scenario.worldCrowd ? Math.sin(angle) * 22 : config.route.dy * Math.sin(angle));
  }

  /**
   * Every object's position at `seconds` into the run (`fraction` of the route). True when the player stood over
   * terrain without a height (an off-city route frame the harness counts while recording).
   */
  place(seconds: number, fraction: number, heightAt: (x: number, y: number) => number | undefined): boolean {
    const { config, scenario, objects } = this;
    const { city, worldCrowd, count } = scenario;
    const centreX = city ? config.city.x : config.route.x;
    const centreY = city ? config.city.y : config.route.y;
    const x = this.routeX(fraction);
    const y = this.routeY(fraction);
    const rows = Math.ceil(Math.sqrt(count - 1));
    const spacing = city ? config.city.spacing : 2.5;
    let selfMissing = false;
    for (let i = 0; i < objects.length; i++) {
      const object = objects[i]!;
      const p = object.position!;
      if (city) {
        if (i === 0) { p.x = centreX; p.y = centreY; }
        else {
          const gridX = centreX + ((i - 1) % rows - (rows - 1) / 2) * spacing;
          const gridY = centreY + (Math.floor((i - 1) / rows) - (rows - 1) / 2) * spacing;
          const loop = object.movementFlags !== 0 ? seconds * 0.9 + i : 0;
          p.x = gridX + (object.movementFlags !== 0 ? Math.cos(loop) * 1.5 : 0);
          p.y = gridY + (object.movementFlags !== 0 ? Math.sin(loop) * 1.5 : 0);
          p.orientation = object.movementFlags !== 0 ? loop + Math.PI / 2 : (i * 2.39996) % (Math.PI * 2);
        }
        p.z = config.city.z;
        continue;
      }
      p.x = worldCrowd && i > 0 ? config.route.x + ((i - 1) % rows - (rows - 1) / 2) * 2.5
        : x + (i === 0 ? 0 : (i % 3) * 2 - 4);
      p.y = worldCrowd && i > 0 ? config.route.y + (Math.floor((i - 1) / rows) - (rows - 1) / 2) * 2.5
        : y + (i === 0 ? 0 : Math.ceil(i / 3) * 3);
      const height = config.route.z ?? heightAt(p.x, p.y); // 25.10 (7.51): a city floor over the terrain
      if (height !== undefined) p.z = height + .02;
      else if (i === 0) selfMissing = true;
    }
    return selfMissing;
  }

  /** city-arrival: admits the units due by this many seconds into the measurement. */
  arrive(seconds: number): void {
    const { objects, state } = this;
    const due = Math.min(objects.length, 1 + ARRIVAL_GROUP * Math.floor(seconds));
    for (let i = 1; i < due; i++) if (!state.objects.has(objects[i]!.guid)) state.objects.set(objects[i]!.guid, objects[i]!);
  }
}

/** The orbit camera at `fraction` of the run, written into `out`. */
export function benchCamera(config: BenchConfig, scenario: BenchScenario, fraction: number,
  out: { yaw: number; pitch: number; orbit: number }): void {
  const { city, worldCrowd } = scenario;
  const angle = fraction * Math.PI * 2;
  const view = config.view;
  out.yaw = view ? view.yaw : city ? angle : worldCrowd ? angle : Math.sin(fraction * Math.PI * 2) * .4;
  out.pitch = view ? view.pitch : city ? config.city.pitch : worldCrowd ? -.4 : -.22;
  out.orbit = view ? view.orbit : city ? config.city.orbit : worldCrowd ? 42 : 24;
}

/** The renderer's frame clock: a crowd's admission clock stands at zero while the scene is prepared. */
export function benchFrameTime(config: BenchConfig, scenario: BenchScenario, preparing: boolean, seconds: number,
  elapsed: number, frame: number): RenderFrameTime {
  const crowdClock = scenario.worldCrowd || scenario.city;
  return { nowMs: (crowdClock ? preparing ? 0 : config.warmupSeconds + seconds : seconds) * 1000,
    elapsedSeconds: elapsed, frameIndex: frame };
}

/**
 * 22.10 ARC-2 S2c: `modelOf` reaches the renderer as the pushed unit-model table, filled for every unit (it asks
 * for nothing, so answering the ones the renderer then culls changes nothing). Its answer reads only the display
 * id, which no bench unit changes, and units only ever arrive — so the table is filled when the count moves.
 */
export class BenchUnitModels {
  readonly models = new Map<bigint, UnitModel>();
  readonly lookups: RenderLookups;
  #filled = -1;

  /** `displays`: the creature display rows a mount is read from (`mountDisplayModel`), as the live client's cache. */
  constructor(readonly modelOf: (object: WorldObjectState) => UnitModel | undefined, displays: readonly UnitModel[] = []) {
    this.lookups = { ...NO_RENDER_LOOKUPS, unitModels: this.models,
      ...(displays.length === 0 ? {} : { creatureDisplays: new Map(displays.map((model) => [model.id, model])), creatureDisplayRevision: 1 }) };
  }

  refresh(state: WorldState): void {
    if (this.#filled === state.objects.size) return;
    this.#filled = state.objects.size;
    for (const object of state.objects.values()) {
      if (this.models.has(object.guid)) continue;
      const model = this.modelOf(object);
      if (model !== undefined) this.models.set(object.guid, model);
    }
  }
}

/** The display a unit is drawn with: by display id in the city, else the one character display. */
export function benchModelOf(scenario: BenchScenario, display: UnitModel, cityDisplays: readonly UnitModel[]):
  (object: WorldObjectState) => UnitModel | undefined {
  if (!scenario.city) return () => display;
  const displayById = new Map(cityDisplays.map((model) => [model.id, model]));
  return (object) => displayById.get(object.fields.get(UPDATE_FIELDS.UNIT_FIELD_DISPLAYID.offset) ?? 0);
}
