/** Local deterministic benchmark. Imports shipping render paths; never opens a world connection. */
import * as THREE from "three";
import { WorldRenderer3D } from "../render/WorldRenderer3D.js";
import { ANIMATION_IDS } from "../../generated/animations.js";
import { CharacterAtlasClient, appearanceKey, CREATURE_MODEL_VERSION } from "../models/CharacterAtlas.js";
import type { UnitModel } from "../data/CreatureModelClient.js";
import { buildModel, characterSlots } from "../models/ModelBuild.js"; // 05.10-A7a-G 6.18: geosetList → figureGeosets
import { figureGeosets } from "../models/FigureGeosets.js"; // 05.10-A7a-G 6.18
import { addSkinnedClips, buildSkinnedTemplateFrom, instantiateSkinned } from "../models/AnimatedModel.js";
import { decodeWvm9, decodeWvaAnimations, visualModelUrl, visualAnimationsUrl, TEXTURE_TYPE_BODY } from "../models/Wvm.js";
import { acquireRenderBenchmarkFormalGpuObserver } from "./RenderBenchmarkRuntime.js";
import { createWebGlGpuTimer } from "../render/GpuTimer.js";
import { UnitSceneGroup } from "../units/UnitSceneGroup.js";
import { nextBenchmarkFrame } from "./FrameClock.js";
import { frameBudgetProbe } from "../render/FrameBudgetProbe.js"; // P2-09a
import { installKnownMissingTextureLedger, errorsAreKnownMissingTextures } from "./KnownMissingTextures.js"; // 06.10-P1-00b
import { RenderBridgeLoopback, renderBridgeMode } from "../renderworker/RenderBridgeLoopback.js"; // 22.10 ARC-2 S5
import {
  BenchCrowd, BenchUnitModels, benchCamera, benchFrameTime, benchModelOf, benchPhaseNames, benchScenario, type BenchConfig,
} from "./BenchScene.js"; // 22.10 ARC-2 S6a
import { benchReadiness, configureBenchRenderer, createBenchClients } from "./BenchRenderSide.js"; // 22.10 ARC-2 S6a
import { wmoReliefStats } from "../relief/WmoReliefShader.js"; // 22.10 (7.47 stage 2)
import { m2ReliefStats } from "../relief/M2Relief.js"; // 23.10 (7.47 stage 3)
import { ResourceAccountingLedger } from "../render/ResourceAccounting.js"; // 23.10 (7.48 step 2)
import { planSpellAuraState, planSpellCastStart, planSpellVisual, planSpellVisualKitEvent, type SpellVisualPlan } from "../effects/SpellVisuals.js"; // 23.10 (6.27); 25.10 phases
import { noteGatewayAssetGenerations } from "../data/GatewayGeneration.js"; // 23.10 (7.48)
import type { SpellVisualKitRecord, SpellVisualMetadata } from "../../gateway/SpellVisual.js"; // 23.10 (6.27)
import { BenchDrawCensus } from "./BenchDrawCensus.js"; // 25.10 (12.10)
import { GlLedger, ProgramLife, type GlLedgerEntry, type ProgramLifeEvent } from "./GlLedger.js"; // 11.12 (12.29)
import { runLightTrace, type LightTraceSpec } from "./LightTrace.js"; // 24.10 (7.50)
import { overrideLightCatalogGeneration } from "../lighting/LightCatalogGeneration.js"; // 24.10 (7.50)
import { BenchSpellCasts } from "./BenchSpellCasts.js"; // 25.10 (perf)
import { benchLoadCensus } from "./BenchLoadCensus.js"; // 25.10 (perf)

/** 23.10 (6.27): one spell-visual frame strip (`bench/lookdev.mjs --spell/--kit`). */
interface SpellStripSpec {
  /** A Spell.dbc id: its SpellVisual is played as SMSG_SPELL_GO would (caster and target = the player). */
  spell?: number;
  /** Or one SpellVisualKit, as SMSG_PLAY_SPELL_VISUAL_KIT plays it on the player. */
  kit?: number;
  /**
   * Or any M2 stood in the world beside the player (`dx`/`dy` yards), held for the whole strip: a campfire, a torch
   * or a portal, to compare emitters outside spells on the same clock and camera (6.27 review).
   */
  model?: { path: string; dx: number; dy: number; scale?: number };
  /** 04.11: more of them, stood at once (`--model` repeated), to compare a row of refined models in one shot. */
  models?: ReadonlyArray<{ path: string; dx: number; dy: number; scale?: number }>;
  /**
   * 25.10 (6.27): the spell is cast from a point `dx`/`dy` yards from the player (1.5 yards up, no caster unit)
   * at the player, so a missile flies into the shot and lands on the player's chest.
   */
  from?: { dx: number; dy: number };
  /**
   * 25.10 (6.27): which packets the strip plays — `go` (SMSG_SPELL_GO, the default), `cast` (SMSG_SPELL_START's
   * precast for `castMs`, then the GO), `state` (the aura's StateKit, held).
   */
  phase?: "go" | "cast" | "state";
  castMs?: number;
  /** 25.10 (6.27): report every held effect emitter's particles and quads at each shot. */
  debug?: boolean;
  /** Milliseconds after the cast at which a frame is captured, ascending. */
  shotsMs: number[];
  /** Optional crop around the canvas centre for the strip (CSS px of the canvas). */
  crop?: { width: number; height: number; dy?: number };
}

// 22.10 ARC-2 S6a: the config, scenario flags, crowd and unit-model table are shared with the worker bench page.
type Config = BenchConfig;
interface BenchWindow extends Window {
  __benchRenderers?: THREE.WebGLRenderer[];
  __bench?: { prepare(): Promise<unknown>; run(): Promise<unknown>; view(fraction: number): Promise<unknown>;
    state(): unknown; setWorldSubmissionCapture(enabled: boolean): void; sceneStats(): unknown;
    lookdev(overrides: Partial<Config>): void; shadowStats(): unknown;
    spellStrip(spec: SpellStripSpec): Promise<unknown>; // 23.10 (6.27)
    spellCost(spec: SpellStripSpec, rounds: number): Promise<unknown>; // 23.10 (6.27)
    gpuView(frames: number, warm: number): Promise<number[]>; viewCpu(): number[]; terrainRelief(enabled: boolean): void; // 22.10 (7.47)
    neuralRelief(enabled: boolean): void; // 25.10 (7.47)
    wmoRelief(enabled: boolean): void; wmoReliefStats(): unknown; // 22.10 (7.47 stage 2)
    m2Relief(enabled: boolean): void; m2ReliefStats(): unknown; // 23.10 (7.47 stage 3)
    reliefStrength300(enabled: boolean): void; // 24.10 (7.47)
    zoneAtmosphere(enabled: boolean): void; // 15.11 (7.40)
    terrainWindow(enabled: boolean): void; // 15.11 (7.08 slice B)
    zoneAtmosphereState(): unknown; // 15.11 (7.40)
    zoneCaveOverride(enabled: boolean): void; // 15.11 (7.40)
    hdWorldTextures(enabled: boolean): void; // 24.10 (7.48 step 3): `lookdev.mjs --leaf-cost hdWorldTextures`
    textureMemory(): unknown; // 23.10 (7.48 step 2)
    lightTrace(spec: LightTraceSpec): Promise<unknown>; // 24.10 (7.50)
    // 24.10 (7.50): the screen-space lamp pools — `lookdev.mjs --leaf-cost lightPools`, the forward set's size, counts.
    lightPools(enabled: boolean): void; lightPoolForward(limit: number): void; lightPoolShow(show: number): void; lightPoolMaxRank(rank: number): void; lightPoolStats(): unknown };
}
const host = window as BenchWindow;
const config = await (await fetch('/config.json')).json() as Config;
const params = new URLSearchParams(location.search);
const scenario = params.get('scenario') ?? 'movement';
const diagnostic = params.has('diagnostic');
// Name the draw behind every program linked inside a measured frame (`--links`); on under --diagnostic too.
const links = diagnostic || params.has('links');
// P2-09a: the frame budget sensor's two columns per frame and its report (`--budget-probe`; never valid).
const budgetProbe = params.has('budgetprobe');
// 22.10 ARC-2 S5: `--renderbridge loopback`: the world drawn from the worker-message mirror (RenderBridgeLoopback.ts),
// with the crossing's encode, clone and decode times and its estimated bytes (all, and the world message's) as five more
// frame columns.
const renderBridge = renderBridgeMode(params) === 'loopback' ? new RenderBridgeLoopback() : undefined;
const BRIDGE_COLUMNS = ['bridgeEncodeMs', 'bridgeCloneMs', 'bridgeDecodeMs', 'bridgeBytes', 'bridgeFrameBytes'];
const canvas = document.querySelector('canvas')!;
const scene = benchScenario(config, scenario); // 22.10 ARC-2 S6a (BenchScene.ts)
const { worldCrowd, arrival, city, movement, count, graphics, map } = scene;
const counters = { boneUpdates: 0, boneWorldUpdates: 0, hiddenUnitVisits: 0 };
if (diagnostic) {
  const update = THREE.Object3D.prototype.updateMatrixWorld;
  THREE.Object3D.prototype.updateMatrixWorld = function(force) {
    if ((this as THREE.Bone).isBone) counters.boneUpdates++;
    update.call(this, force);
  };
  const updateWorld = THREE.Object3D.prototype.updateWorldMatrix;
  THREE.Object3D.prototype.updateWorldMatrix = function(parents, children, force) {
    if ((this as THREE.Bone).isBone) counters.boneWorldUpdates++;
    updateWorld.call(this, parents, children, force);
  };
  const updateUnit = UnitSceneGroup.prototype.updateMatrixWorld;
  UnitSceneGroup.prototype.updateMatrixWorld = function(force) {
    if (!this.visible) counters.hiddenUnitVisits++;
    updateUnit.call(this, force);
  };
}
const nextFrame = () => new Promise<number>(resolve => requestAnimationFrame(resolve));
let randomState = config.seed;
Math.random = () => {
  randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
  return randomState / 4294967296;
};
const baseUrl = location.origin;
// 23.10 (7.48): lookdev's HD stills — the generation a live page would read from `/client/patch-status`.
if (config.hdTextureGeneration || config.refinedModelGeneration) { // 04.11 (7.62): + the refined models
  noteGatewayAssetGenerations(baseUrl, undefined, undefined, config.hdTextureGeneration, config.refinedModelGeneration);
}
// 24.10 (7.50): the lamp catalog kept in this profile's IndexedDB between runs (`--light-catalog`), a second session.
const lightCatalog = (config as { lightCatalogGeneration?: string }).lightCatalogGeneration;
if (lightCatalog) overrideLightCatalogGeneration({ origin: baseUrl, generation: lightCatalog });
// 06.10-P1-00b: textures the corpus lacks (404) are drawn as the white pixel, as in the game.
const missingTextures = installKnownMissingTextureLedger(globalThis, baseUrl);
async function checked(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Asset ${response.status}: ${url}`);
  return response;
}
const display = (await (await checked(`${baseUrl}/dbc/creature-models?v=${CREATURE_MODEL_VERSION}&ids=49`)).json() as UnitModel[])[0]!;
if (!display?.appearance) throw new Error('Display 49 has no real character appearance');
// 11.12 (12.27): in batches — a city with a server's real spawns has well over a hundred displays.
const cityDisplays: UnitModel[] = [];
if (city) {
  for (let from = 0; from < config.city.displays.length; from += 80) {
    cityDisplays.push(...await (await checked(`${baseUrl}/dbc/creature-models?v=${CREATURE_MODEL_VERSION}&ids=${config.city.displays.slice(from, from + 80).join(',')}`)).json() as UnitModel[]);
  }
}
if (city && cityDisplays.length !== config.city.displays.length) throw new Error('City display missing');
/** 11.12 (12.27): the city file carries a server's real spawns (`bench/real-city.mjs`); the player is then the one of the grid. */
const realSpawns = city ? config.city.spawns : undefined;
// 06.11 (12.13): the mounts a riding crowd sits on (bench/city-riders.json).
// 11.12 (12.27): and the ones the spawned creatures of a real city sit on.
const mountIds = city ? [...new Set([...(config.city.mounts?.displays ?? []),
  ...(realSpawns?.creatures ?? []).map((spawn) => spawn.mount ?? 0).filter((id) => id > 0)])] : [];
const mountDisplays = mountIds.length > 0
  ? await (await checked(`${baseUrl}/dbc/creature-models?v=${CREATURE_MODEL_VERSION}&ids=${mountIds.join(',')}`)).json() as UnitModel[]
  : [];
if (mountDisplays.length !== mountIds.length) throw new Error('Mount display missing');
// 25.10 (perf): a casting crowd when the city file asks for one (bench/city-spells.json, bench/dalaran.json).
const casts = city && config.city.casts
  ? await BenchSpellCasts.load(baseUrl, config.city.casts, config.city.population, config.warmupSeconds) : undefined;
const gpuSamplesMs: number[] = [];
let recording = false;
let gpuReason: string | undefined;
/** 22.10 (7.47): GPU samples of `gpuView`'s frames (an A/B inside one page, e.g. "Ground volume" («Объём земли»)). */
const viewGpuMs: number[] = [];
/** 23.10 (7.47 stage 3): the render's CPU time of `gpuView`'s timed frames (`viewCpu()`). */
const viewCpuMs: number[] = [];
let viewTiming = false;
const gpuObserver = { onSample(ms: number) { if (recording) gpuSamplesMs.push(ms); if (viewTiming) viewGpuMs.push(ms); },
  onUnavailable(reason: string) { gpuReason = reason; } };
const phaseNames = benchPhaseNames(scene);
let render: (seconds: number, elapsed: number, frame: number) => void;
let reset: () => void;
/** city-arrival: admits the units due by this many seconds into the measurement. */
let arrive: (seconds: number) => void = () => {};
let readiness: () => { pending: number; errors: number; details: unknown };
let phases: () => Readonly<Record<string, number>>;
let world: WorldRenderer3D | undefined;
let renderer: THREE.WebGLRenderer;
/** 23.10 (7.48 step 2): resident texture bytes (ResourceAccounting.ts) — all, and the ground's own. */
let textureMemory: () => unknown = () => undefined;
let lastFraction = 0;
let queryMs = 0;
let routeHeightMissing = 0;
let lastFrame = 0;
let preparingWorldCrowd = worldCrowd || city;
let lastScene: THREE.Object3D | undefined;
const textureUploads: Array<{ atMs: number; ms: number; type: string; width: number; height: number; depth: number }> = [];
/** 11.12 (12.29): the world warm pass's counters, as the page's freeze recording prints them. */
function warmupCounters(warmup: WorldRenderer3D["programWarmup"]): Record<string, number> {
  return { programs: warmup.programs, batches: warmup.batches, failures: warmup.failures, queued: warmup.queued,
    depthPrograms: warmup.depthPrograms, retainedPrograms: warmup.retainedPrograms,
    retainedUnitPrograms: warmup.retainedUnitPrograms, keeperEvictions: warmup.keeperEvictions };
}
/** 11.12 (12.29): three's program list followed from the page's start (`--links`), so a measured link can be named a relink. */
const programLife = new ProgramLife();
/** 23.10 (6.27): where the bench player (guid 1) stands, for a spell strip's cast. */
let selfPoint: (() => { x: number; y: number; z: number }) | undefined;
/** 24.10 (7.50): whether the ground under a point is in (the live curtain's test, LoadingScreen.ts). */
let terrainReady: (x: number, y: number) => boolean = () => true;

if (movement) {
  acquireRenderBenchmarkFormalGpuObserver(gpuObserver);
  world = new WorldRenderer3D(canvas);
  if (diagnostic) world.setWorldSubmissionCapture(true);
  const worldRenderer = world;
  renderer = host.__benchRenderers!.at(-1)!;
  if (!renderer?.info) throw new Error('Three.js renderer observation failed');
  if (links) {
    const submit = renderer.render.bind(renderer);
    renderer.render = (scene, camera) => {
      submit(scene, camera);
      programLife.scan(renderer.info.programs ?? [], performance.now());
    };
  }
  if (diagnostic) {
    // The world scene is the renderer's largest submission; sky, overlay and glow scenes are tiny.
    const submit = renderer.render.bind(renderer);
    renderer.render = (scene, camera) => {
      if (!lastScene || scene.children.length >= lastScene.children.length) lastScene = scene;
      submit(scene, camera);
    };
    // Explicit texture uploads outside the draw: what kind, how large, and how long each took.
    const initTexture = renderer.initTexture.bind(renderer);
    renderer.initTexture = (texture) => {
      const at = performance.now();
      initTexture(texture);
      const image = texture.image as { width?: number; height?: number; depth?: number } | undefined;
      if (recording) textureUploads.push({ atMs: at, ms: performance.now() - at, type: texture.constructor.name,
        width: image?.width ?? 0, height: image?.height ?? 0, depth: image?.depth ?? 1 });
    };
  }
  // 22.10 ARC-2 S6a: clients, graphics and readiness shared with the render worker (BenchRenderSide.ts); the crowd,
  // camera and unit-model table with the worker bench page (BenchScene.ts).
  const clients = createBenchClients(baseUrl);
  const { terrain, environment, splat, cover, lighting, liquids, horizon } = clients;
  textureMemory = () => { // 23.10 (7.48 step 2)
    const all = new ResourceAccountingLedger();
    splat.visitRetainedResources(all);
    world?.visitRetainedResources(all);
    const ground = new ResourceAccountingLedger();
    splat.visitRetainedResources(ground);
    const gl = renderer.getContext();
    return {
      all: all.snapshot().gpuTextures, ground: ground.snapshot().gpuTextures,
      hdTiles: splat.hdTileStats,
      extensions: (gl.getSupportedExtensions() ?? []).filter((name) => /compressed|bptc|s3tc|astc|etc|rgtc/i.test(name)),
    };
  };
  configureBenchRenderer(world, config, graphics, cover);
  const crowd = new BenchCrowd(config, scene, (i) => city && !realSpawns ? cityDisplays[i % cityDisplays.length]!.id : display.id);
  const { state, objects } = crowd;
  const heightAt = (x: number, y: number) => terrain.heightAt(map, x, y);
  selfPoint = () => { const p = objects[0]!.position!; return { x: p.x, y: p.y, z: p.z }; }; // 23.10 (6.27)
  // 24.10 (7.50): as the live curtain asks it — the ground, then the lamps around (when the renderer knows them).
  terrainReady = (x, y) => terrain.isReady(map, x, y)
    && ((worldRenderer as { lightsReadyAround?: (map: number, x: number, y: number) => boolean })
      .lightsReadyAround?.(map, x, y) ?? true);
  const unitModels = new BenchUnitModels(benchModelOf(scene, display, realSpawns ? [display, ...cityDisplays] : cityDisplays), mountDisplays);
  // 11.12 (12.27): the spawned game objects' display rows, as the live page's cache pushes them to the renderer.
  const benchLookups = realSpawns && config.city.gameObjectDisplays
    ? { ...unitModels.lookups, gameObjectDisplays: new Map(config.city.gameObjectDisplays.map((row) => [row.id, row])), gameObjectDisplayRevision: 1 }
    : unitModels.lookups;
  const camera = { yaw: 0, pitch: 0, orbit: 0 };
  render = (seconds, elapsed, frame) => {
    lastFraction = Math.max(0, Math.min(1, seconds / config.durationSeconds));
    lastFrame = frame;
    const x = crowd.routeX(lastFraction);
    const y = crowd.routeY(lastFraction);
    const queryAt = performance.now();
    if (crowd.place(seconds, lastFraction, heightAt) && recording) routeHeightMissing++;
    environment.beginResourceFrame();
    try {
      const scenery = environment.objectsAround(map, x, y, worldRenderer.environmentStreamRange); // 22.10 (7.39)
      const p = objects[0]!.position!;
      worldRenderer.updateLighting(lighting.sample(map, x, y, config.halfMinute, 0, p.z), config.halfMinute);
      queryMs = performance.now() - queryAt;
      unitModels.refresh(state);
      if (renderBridge) renderBridge.setRenderLookups(worldRenderer, benchLookups); // 22.10 ARC-2 S5
      else worldRenderer.setRenderLookups(benchLookups);
      worldRenderer.beginRenderFrame();
      try {
        // 22.10 ARC-2 S2b: no game-object rows, display-answered test or mount lookup to push (setRenderLookups):
        // the bench has no game objects or mounts, and every unit's record is answered by `modelOf` (S2c: pushed).
        benchCamera(config, scene, lastFraction, camera);
        const { yaw, pitch, orbit } = camera;
        const frameTime = benchFrameTime(config, scene, preparingWorldCrowd, seconds, elapsed, frame);
        // 25.10 (perf): the casts due by this frame's clock, on the renderer the frame draws with.
        casts?.step(frameTime.nowMs, (guid) => state.objects.get(guid)?.position,
          (plan) => worldRenderer.playSpellVisual(plan));
        // 22.10 ARC-2 S5: the same call through the bridge when `renderBridge` is set.
        if (renderBridge) {
          renderBridge.draw(worldRenderer, state, map, heightAt, terrain, scenery, environment, yaw, pitch, orbit,
            splat, liquids, undefined, horizon, 24, 1.6, undefined, frameTime);
        } else {
          worldRenderer.draw(state, map, heightAt, terrain, scenery, environment, yaw, pitch, orbit,
            splat, liquids, undefined, horizon, 24, 1.6, undefined, frameTime);
        }
      } finally { worldRenderer.endRenderFrame(); }
    } finally { environment.endResourceFrame(); }
  };
  // 25.10 (perf): a casting crowd's visuals go first; the replay reset refuses while any is on show.
  reset = () => { if (casts) worldRenderer.clearSpellVisuals(); worldRenderer.resetReplayEpoch(config.seed); };
  arrive = (seconds) => crowd.arrive(seconds);
  phases = () => ({ query: queryMs, ...worldRenderer.drawPhaseMs });
  readiness = () => benchReadiness(worldRenderer, clients, missingTextures);
} else {
  const appearance = display.appearance;
  const [modelBuffer, animationBuffer] = await Promise.all([
    checked(visualModelUrl(baseUrl, display.model)).then(r => r.arrayBuffer()),
    checked(visualAnimationsUrl(baseUrl, display.model)).then(r => r.arrayBuffer()),
  ]);
  const model = decodeWvm9(modelBuffer);
  if (!model.skeleton) throw new Error('Character skeleton missing');
  const atlas = new CharacterAtlasClient(baseUrl);
  const body = await atlas.compose(appearanceKey(appearance), appearance.body);
  if (!body) throw new Error('Character atlas missing');
  const textures: Promise<THREE.Texture>[] = [];
  const loader = new THREE.TextureLoader();
  const built = buildModel(model, { modelPath: display.model, baseUrl,
    slots: characterSlots(display.textures, appearance), geosets: figureGeosets(model, appearance), // 05.10-A7a-G 6.18
    slotTextures: new Map([[TEXTURE_TYPE_BODY, body]]), skinned: true,
    coalesceAdjacentBatches: true,
    loadTexture(url) {
      let texture!: THREE.Texture;
      textures.push(new Promise((resolve, reject) => { texture = loader.load(url, resolve, undefined, reject); }));
      return texture;
    } });
  await Promise.all(textures);
  const template = buildSkinnedTemplateFrom(built.geometry, model.skeleton, built.height);
  if (!template) throw new Error('Character template missing');
  addSkinnedClips(template, decodeWvaAnimations(animationBuffer, model.skeleton.parents.length));
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(config.pixelRatio);
  renderer.setSize(config.width, config.height, false);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x213243);
  scene.add(new THREE.HemisphereLight(0xe9f5ff, 0x6c5138, 2.4));
  const light = new THREE.DirectionalLight(0xffe2b9, 2.2);
  light.position.set(15, 24, 10);
  scene.add(light);
  const rows = Math.ceil(Math.sqrt(count));
  const instances = Array.from({ length: count }, (_, i) => {
    const instance = instantiateSkinned(template, built.materials);
    const clip = template.clips.get(i % 4 === 0 ? ANIMATION_IDS.Run : ANIMATION_IDS.Stand);
    if (!clip) throw new Error('Stand/Run clip missing');
    const action = instance.mixer.clipAction(clip).play();
    const offset = Math.random() * clip.duration;
    action.time = offset;
    instance.root.position.set((i % rows - (rows - 1) / 2) * 2.5, 0, (Math.floor(i / rows) - (rows - 1) / 2) * 2.5);
    scene.add(instance.root);
    return { instance, action, offset };
  });
  const camera = new THREE.PerspectiveCamera(42, config.width / config.height, .1, 500);
  const gpu = createWebGlGpuTimer(renderer.getContext(), gpuObserver);
  const times = { animation: 0, submit: 0 };
  reset = () => {
    for (const { instance, action, offset } of instances) {
      instance.mixer.setTime(0); action.time = offset; instance.mixer.update(0);
    }
    gpu.resetEpoch();
  };
  render = (seconds, elapsed, frame) => {
    lastFrame = frame;
    lastFraction = Math.max(0, Math.min(1, seconds / config.durationSeconds));
    const angle = .65 + lastFraction * .25;
    const distance = rows * 4.8;
    camera.position.set(Math.sin(angle) * distance, rows * 2.8, Math.cos(angle) * distance);
    camera.lookAt(0, 1, 0);
    const start = performance.now();
    for (const { instance } of instances) instance.mixer.update(elapsed);
    times.animation = performance.now() - start;
    const active = gpu.beginFrame();
    const submit = performance.now();
    renderer.render(scene, camera);
    times.submit = performance.now() - submit;
    if (active) gpu.endFrame();
  };
  phases = () => times;
  readiness = () => ({ pending: 0, errors: 0, details: { units: instances.length,
    bonesPerUnit: template.parents.length, trianglesPerUnit: built.geometry.index!.count / 3 } });
}

function hardware() {
  const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
  return { userAgent: navigator.userAgent, hardwareConcurrency: navigator.hardwareConcurrency,
    gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) as string : gl.getParameter(gl.RENDERER) as string,
    webgl: gl.getParameter(gl.VERSION) as string, antialias: gl.getContextAttributes()?.antialias,
    canvas: [canvas.width, canvas.height], pixelRatio: renderer.getPixelRatio(),
    gpuTimerReason: gpuReason ?? null, crossOriginIsolated: globalThis.crossOriginIsolated === true };
}
/** 22.10 (12.14): frames drawn by `settle` since `prepare` began. */
let settleFrames = 0;
async function settle(fraction: number) {
  // 25.10 (perf): a churning scene (bench/dalaran.json `settleLoose`) settles after 15 s on what it has.
  const loose = (config.city as unknown as { settleLoose?: boolean } | undefined)?.settleLoose === true;
  const deadline = performance.now() + (loose ? 15 : config.timeoutSeconds) * 1000;
  let stable = 0, frame = 0;
  while (performance.now() < deadline) {
    await nextFrame(); render(fraction * config.durationSeconds, 0, frame++);
    settleFrames++;
    if (frame % 10 !== 0) continue;
    const status = readiness();
    stable = status.pending === 0 ? stable + 1 : 0;
    if (stable >= 6) {
      // 06.10-P1-00b: model-texture errors that are all 404s of the corpus settle like a known-missing tile.
      const modelTexturesErrors = (status.details as { renderer?: { modelTexturesErrors?: number } } | null)?.renderer?.modelTexturesErrors ?? 0;
      if (status.errors && !loose && !errorsAreKnownMissingTextures({ errors: status.errors, modelTexturesErrors }, missingTextures)) {
        throw new Error(`Asset errors: ${JSON.stringify(status)}`);
      }
      return status;
    }
  }
  if (loose) return readiness();
  // 25.10 (7.51): a light trace may go on with the scene still loading (`--allow-unsettled`).
  if (config.allowUnsettled) {
    const status = readiness();
    console.warn(`Scene did not settle, going on: pending ${status.pending}`);
    return status;
  }
  throw new Error(`Scene did not settle: ${JSON.stringify(readiness())}`);
}
/**
 * 12.12 (12.29): frames drawn right before the measured window and not recorded.
 *
 * Between `prepare` and `run` the runner samples the outside load for about 2.5 s, and nothing is drawn meanwhile.
 * The video card drops its clock in that pause (2,010 to 502 MHz measured, and about a second to come back), and the
 * first 0.85 s of the window then cost 1.3 to 1.9 times a later frame in a heavy scene: 11 to 16 frames over 38 ms in
 * Dalaran with a server's spawns, none with this lead-in. Keeping the main thread busy through the pause without
 * drawing did not help. Time stands still in these frames, as in `settle`, and `reset` follows them.
 */
const RUN_LEAD_IN_MS = 1500;
async function leadIn() {
  const from = await nextFrame();
  let now = from, frame = 0;
  while (now - from < RUN_LEAD_IN_MS) { now = await nextFrame(); render(0, 0, frame++); }
}
host.__bench = {
  setWorldSubmissionCapture(enabled: boolean) {
    if (scenario !== 'world-crowd-50' || !world) throw new Error('Capture A/B requires world-crowd-50');
    world.setWorldSubmissionCapture(enabled);
  },
  async prepare() {
    reset();
    // Retained NPCs must have been admitted around the whole square before timing.
    // 22.10 (12.14): the first settle — the scene's time to its first fully drawn frame, and its frames until then.
    const settleFrom = performance.now();
    settleFrames = 0;
    if (worldCrowd || city) for (let i = 0; i < 8; i++) await settle(i / 8);
    await settle(0);
    const firstSettle = { atMs: performance.now(), ms: performance.now() - settleFrom, frames: settleFrames };
    // Admission happens at zero throughout preparation. Timed/views start after spawn fade,
    // without rewinding admission ages from the later preparation viewpoints into the future.
    preparingWorldCrowd = false;
    const start = await nextFrame();
    let previous = start, frame = 0;
    while (previous - start < config.warmupSeconds * 1000) {
      const now = await nextFrame();
      render(0, (now - previous) / 1000, frame++); previous = now;
    }
    await settle(0);
    return { scenario, count, hardware: hardware(), readiness: readiness(), firstSettle };
  },
  async run() {
    await leadIn();
    reset();
    routeHeightMissing = 0;
    gpuSamplesMs.length = 0;
    textureUploads.length = 0;
    const columns = ['rafAtMs', 'intervalMs', 'cpuMs', ...phaseNames, 'calls', 'triangles', 'programs', 'geometries', 'textures', 'heapBytes',
      ...(diagnostic ? ['boneUpdates', 'boneWorldUpdates', 'hiddenUnitVisits'] : []),
      ...(budgetProbe ? ['budgetMs', 'budgetsFired'] : []),
      ...(renderBridge ? BRIDGE_COLUMNS : [])]; // 22.10 ARC-2 S5
    const capacity = Math.ceil(config.durationSeconds * 2000);
    const samples = new Float64Array(capacity * columns.length);
    const worldSubmissions: Array<{ rafAtMs: number; sample: unknown }> = [];
    const programLinks: Array<{ atMs: number; cpuMs: number; name: string; key: string; draw?: string }> = [];
    let linkedPrograms = renderer.info.programs?.length ?? 0;
    // The draw that made three link a program, named while it happens: the program count grows
    // inside `renderBufferDirect`, so the object, its branch and its material are known then.
    let linkingDraws: string[] = [];
    // Disposals that destroy a program (the last holder let go): who released the program a live mesh
    // then had to link again.
    const disposals: Array<{ atMs: number; uuid: string; type: string; key: string; programsBefore: number; programsAfter: number }> = [];
    // 11.12 (12.29): the frames that cost more than SLOW_FRAME_MS, each with what it asked of the driver and the
    // draws that stalled in it; and every change of the program list inside the measured window.
    const SLOW_FRAME_MS = 35, SLOW_DRAW_MS = 3;
    let slowDraws: Array<{ ms: number; draw: string }> = [];
    const slowFrames: Array<{ atMs: number; cpuMs: number; gl: Record<string, GlLedgerEntry>; draws: Array<{ ms: number; draw: string }> }> = [];
    const glLedger = links ? new GlLedger(renderer.getContext()) : undefined;
    let programEvents: ProgramLifeEvent[] = [];
    if (links) {
      const dispose = THREE.Material.prototype.dispose;
      THREE.Material.prototype.dispose = function () {
        const before = renderer.info.programs?.length ?? 0;
        const key = (renderer.properties.get(this) as { currentProgram?: { cacheKey?: string } }).currentProgram?.cacheKey ?? "";
        dispose.call(this);
        const after = renderer.info.programs?.length ?? 0;
        if (after < before) disposals.push({ atMs: performance.now(), uuid: this.uuid.slice(0, 8), type: this.type, key: key.slice(-120), programsBefore: before, programsAfter: after });
      };
    }
    // Hold decisions (`WarmHold`) land in the same sink the trace mode reads; with --links alone the
    // sink is made here so a strict run can still say whether a linking mesh was ever held.
    const debugSink = (globalThis as { __benchDebug?: unknown[] });
    if (links && !Array.isArray(debugSink.__benchDebug)) debugSink.__benchDebug = [];
    if (links) {
      const directRun = renderer.renderBufferDirect;
      let inShadow = false;
      const shadowRun = renderer.shadowMap.render;
      renderer.shadowMap.render = function (...args) {
        inShadow = true;
        try { shadowRun.apply(this, args); } finally { inShadow = false; }
      };
      const describeDraw = (args: unknown[], previousKey: string, hadGlobal: boolean, perMaterial: number): string => {
        const object = args[4] as THREE.Object3D & { isSkinnedMesh?: boolean; isInstancedMesh?: boolean };
        const material = args[3] as THREE.Material & { map?: THREE.Texture | null };
        let node: THREE.Object3D = object;
        while (node.parent && node.parent.parent) node = node.parent;
        const kind = object.isInstancedMesh ? "instanced" : object.isSkinnedMesh ? "skinned" : "mesh";
        const build = object.userData["build"] ?? object.parent?.userData["build"] ?? "";
        return `${inShadow ? "shadow" : "main"}|${kind}|${node.type}:${node.name || node.children.length}`
          + `|${object.name || object.type}|${material.type}|t${material.transparent ? 1 : 0}|a${material.alphaTest > 0 ? 1 : 0}`
          + `|side${material.side}|${material.uuid.slice(0, 8)}|visible=${object.visible}|v${material.version}`
          + `|build=${String(build).slice(0, 80)}|key=${material.customProgramCacheKey().slice(-90)}`
          + `|hadGlobal=${hadGlobal}|perMaterial=${perMaterial}|previous=${previousKey}|now=${(renderer.properties.get(material) as { currentProgram?: { cacheKey?: string } }).currentProgram?.cacheKey ?? ""}`;
      };
      renderer.renderBufferDirect = function (...args) {
        const before = renderer.info.programs?.length ?? 0;
        const drawAt = performance.now();
        // The program the material drew with until now, to diff against the one it links now.
        const previousKey = (renderer.properties.get(args[3] as THREE.Material) as { currentProgram?: { cacheKey?: string } })
          .currentProgram?.cacheKey ?? "(none)";
        const record = renderer.properties.get(args[3] as THREE.Material) as { programs?: Map<string, unknown> };
        const hadGlobal = previousKey !== "(none)" && (renderer.info.programs ?? []).some((p) => (p as { cacheKey?: string }).cacheKey === previousKey);
        const perMaterial = record.programs?.size ?? 0;
        try { directRun.apply(this, args); } finally {
          const after = renderer.info.programs?.length ?? 0;
          if (after > before) linkingDraws.push(describeDraw(args, previousKey, hadGlobal, perMaterial));
          // 11.12 (12.29): a draw that stalls — the driver builds something at a program's or a texture's first use.
          const drawMs = performance.now() - drawAt;
          if (drawMs >= SLOW_DRAW_MS) slowDraws.push({ ms: drawMs, draw: describeDraw(args, previousKey, hadGlobal, perMaterial).slice(0, 420) });
        }
      };
    }
    let nextSubmissionCheckpoint = 0;
    let frame = 0;
    // The seed frame is rendered before timing. Every recorded interval ends after the preceding draw.
    render(0, 0, frame++);
    world?.poseWorkerStats(true);
    // P1-12: the rest-radius counters are cumulative; the measured frames are the difference.
    const wmoRangeAtStart = world?.telemetry.wmoRange ?? null;
    // 12.12 (12.29): so are the building-material cache's (built and removed).
    const worldMaterialsAtStart = world?.telemetry.worldMaterials ?? null;
    const start = await nextFrame();
    programLife.take(); // what happened before the measured window is known, not reported
    glLedger?.take();
    slowDraws = [];
    // P2-02b: the cascades' counters are cumulative too.
    const shadowCascadesAtStart = world?.shadowCascadeStats ?? null;
    let previous = start, sampleCount = 0, repeatedRafCallbacks = 0;
    recording = true;
    // P2-09a: a period is one measured frame's render; it closes right after it, for its own row.
    if (budgetProbe) {
      frameBudgetProbe.setEnabled(true);
      frameBudgetProbe.frameStart();
    }
    renderBridge?.takeFrameStats(); // 22.10 ARC-2 S5: the seed frame's crossing is not a measured one
    performance.mark('bench-start');
    try {
      while (previous - start < config.durationSeconds * 1000) {
        const next = await nextBenchmarkFrame(previous, nextFrame);
        const now = next.timestamp;
        repeatedRafCallbacks += next.repeatedCallbacks;
        const seconds = (now - start) / 1000;
        const at = performance.now();
        if (diagnostic) { counters.boneUpdates = 0; counters.boneWorldUpdates = 0; counters.hiddenUnitVisits = 0; }
        if (arrival) arrive(seconds);
        render(seconds, (now - previous) / 1000, frame++);
        const cpuMs = performance.now() - at;
        const bridge = renderBridge?.takeFrameStats(); // 22.10 ARC-2 S5
        if (budgetProbe) frameBudgetProbe.frameStart();
        const phase = phases(), info = renderer.info;
        const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;
        if (sampleCount >= capacity) throw new Error('Frame capacity exceeded');
        const row = [now - start, now - previous, cpuMs, ...phaseNames.map(name => phase[name] ?? 0),
          info.render.calls, info.render.triangles, info.programs?.length ?? 0,
          info.memory.geometries, info.memory.textures, heap,
          ...(diagnostic ? [counters.boneUpdates, counters.boneWorldUpdates, counters.hiddenUnitVisits] : []),
          ...(budgetProbe ? [frameBudgetProbe.lastBudgetMs, frameBudgetProbe.lastFired] : []),
          ...(bridge ? [bridge.encodeMs, bridge.cloneMs, bridge.decodeMs, bridge.bytes, bridge.frameBytes] : [])];
        samples.set(row, sampleCount++ * columns.length);
        // Every program three linked inside a measured frame, with the frame's cost: a link that
        // the warm pass did not get to first is a 20–40 ms frame, and its cache key names it.
        if (links) {
          const list = info.programs ?? [];
          if (list.length > linkedPrograms) {
            for (let index = linkedPrograms; index < list.length; index++) {
              programLinks.push({ atMs: now - start, cpuMs, name: list[index]!.name,
                key: (list[index] as { cacheKey?: string }).cacheKey ?? "",
                draw: linkingDraws[index - linkedPrograms] ?? linkingDraws.join(" ; ") });
            }
          }
          linkedPrograms = list.length;
          linkingDraws = [];
          const gl = glLedger?.take() ?? {};
          if (cpuMs >= SLOW_FRAME_MS) slowFrames.push({ atMs: now - start, cpuMs, gl, draws: slowDraws });
          slowDraws = [];
        }
        if (diagnostic && world && now >= nextSubmissionCheckpoint) {
          nextSubmissionCheckpoint = now + 500;
          worldSubmissions.push({ rafAtMs: now - start, sample: world.telemetry.worldSubmission });
        }
        previous = now;
      }
    } finally { recording = false; performance.mark('bench-end'); }
    programEvents = programLife.take().map((event) => ({ ...event, atMs: event.atMs - start }));
    // 25.10 (perf): the load of one more frame at the run's last moment, outside the measured rows.
    const lastSeconds = config.durationSeconds;
    const loadCensus = movement ? benchLoadCensus(renderer, () => render(lastSeconds, 1 / 60, frame++)) : null;
    const load = { census: loadCensus, castsPlayed: casts?.played ?? 0,
      lightPools: (world as { lightPoolStats?: unknown } | undefined)?.lightPoolStats ?? null };
    const budgetReport = budgetProbe ? frameBudgetProbe.report() : undefined; // P2-09a
    if (budgetProbe) frameBudgetProbe.setEnabled(false);
    const frames = Array.from({ length: sampleCount }, (_, index) =>
      Array.from(samples.subarray(index * columns.length, (index + 1) * columns.length)));
    return { scenario, count, columns, phaseNames, frames, gpuSamplesMs: [...gpuSamplesMs],
      renderBridge: renderBridge ? 'loopback' : 'direct', // 22.10 ARC-2 S5
      ...(budgetReport ? { budgetProbe: budgetReport } : {}),
      hardware: hardware(), readiness: readiness(), routeHeightMissing, repeatedRafCallbacks, load, // 25.10 (perf)
      telemetry: world?.telemetry ?? null, wmoRangeAtStart, poseWorker: world?.poseWorkerStats() ?? null,
      shadowCascadesAtStart, shadowCascades: world?.shadowCascadeStats ?? null,
      worldMaterialsAtStart, // 12.12 (12.29)
      ...(diagnostic ? { worldSubmissions, textureUploads: [...textureUploads] } : {}),
      ...(links ? { programLinks, holdDebug: debugSink.__benchDebug ?? [], disposals, programEvents, slowFrames,
        programWarmup: world ? warmupCounters(world.programWarmup) : null,
        // 12.12 (12.29): what the building materials, their textures and the built geometry hold against their
        // limits at the window's end; an `overflow…` above zero is a cache smaller than the place.
        worldMaterialResidency: world?.worldMaterialResidencyStats ?? null,
        builtModelResidency: world?.builtModelResidencyStats ?? null } : {}) };
  },
  async view(fraction) {
    if (arrival) arrive(Number.POSITIVE_INFINITY);
    await settle(fraction);
    reset();
    // The replay reset forgets the weather packet, as a fresh world would; a lookdev still wants it.
    if (config.weather) world?.setWeather(config.weather);
    const frames = Math.max(1, Math.floor(config.viewFrames ?? 60));
    for (let frame = 0; frame <= frames; frame++) {
      await nextFrame(); render(fraction * config.durationSeconds, frame === 0 ? 0 : 1 / 60, frame);
    }
    // Serialize pixels in the same task as the draw, before the compositor clears the drawing buffer.
    return { png: canvas.toDataURL('image/png'), readiness: readiness() };
  },
  /**
   * 22.10 (7.47): the frames of a still, timed on the GPU — `frames` frames at the current view after
   * `warm` untimed ones (a toggled leaf compiles and derives first). Returns the GPU samples (ms).
   */
  async gpuView(frames: number, warm: number) {
    if (arrival) arrive(Number.POSITIVE_INFINITY);
    for (let frame = 0; frame < warm; frame++) { await nextFrame(); render(0, 1 / 60, frame + 1); }
    viewGpuMs.length = 0;
    viewCpuMs.length = 0;
    viewTiming = true;
    try {
      for (let frame = 0; frame < frames; frame++) {
        await nextFrame();
        const at = performance.now();
        render(0, 1 / 60, warm + frame + 1);
        viewCpuMs.push(performance.now() - at); // 23.10 (7.47 stage 3)
      }
      for (let frame = 0; frame < 4; frame++) await nextFrame(); // the last queries resolve
    } finally { viewTiming = false; }
    return [...viewGpuMs];
  },
  /** 22.10 (7.47): "Ground volume" («Объём земли») on or off in place, for `gpuView` A/B runs. */
  terrainRelief(enabled: boolean) { world?.setTerrainRelief(enabled); },
  /** 25.10 (7.47): "Neural volume" («Нейросетевой объём») on or off in place, for lookdev A/B stills. */
  neuralRelief(enabled: boolean) { world?.setNeuralRelief(enabled); },
  /** 22.10 (7.47 stage 2): "Building volume" («Объём зданий») on or off in place, for `gpuView` A/B runs. */
  wmoRelief(enabled: boolean) { world?.setWmoRelief(enabled); },
  /** 22.10 (7.47 stage 2): tracked and bound materials and the relief maps held (counts, bytes). */
  wmoReliefStats() { return wmoReliefStats(); },
  m2Relief(enabled: boolean) { world?.setM2Relief(enabled); }, // 23.10 (7.47 stage 3)
  /** 24.10 (7.47): "Volume strength" («Сила объёма») at 300 % (on) or 100 % (off), for `--leaf-cost` A/B runs. */
  reliefStrength300(enabled: boolean) { world?.setReliefStrength(enabled ? 3 : 1); },
  /**
   * 15.11 (7.40): "Zone atmosphere" («Атмосфера зон») on or off in place over the scene's profile, for `--leaf-cost`
   * A/B runs.
   */
  zoneAtmosphere(enabled: boolean) {
    const profile = world?.atmosphere?.profile;
    if (profile) world?.setAtmosphereEffects({ ...profile, zoneAtmosphere: enabled });
  },
  /** 15.11 (7.08 slice B): the detailed terrain window's far tiles drawn (on) or hidden behind the horizon (off). */
  terrainWindow(enabled: boolean) { world?.setTerrainDetailWindow(enabled); },
  /** 15.11 (7.40): the bench has no collision world; this stands the camera in a cave's room for a still. */
  zoneCaveOverride(enabled: boolean) { if (world?.atmosphere) world.atmosphere.zoneCaveOverride = enabled; },
  /** 15.11 (7.40): the zone kinds' weights and what they were read from (diagnostics for the stills). */
  zoneAtmosphereState() {
    const zone = world?.atmosphere?.zone;
    return zone ? { weights: { ...zone.weights }, sample: { ...zone.sample }, mist: zone.mist?.object.visible ?? false,
      rebuilds: zone.mist?.rebuilds ?? 0, known: zone.mist?.knownVertices ?? 0, dust: zone.dust?.object.visible ?? false } : undefined;
  },
  hdWorldTextures(enabled: boolean) { world?.setHdWorldTextures(enabled); }, // 24.10 (7.48 step 3)
  lightPools(enabled: boolean) { world?.setLightPoolDebug({ enabled }); }, // 24.10 (7.50)
  lightPoolForward(limit: number) { world?.setLightPoolDebug({ forwardLimit: limit }); }, // 24.10 (7.50)
  lightPoolShow(show: number) { world?.setLightPoolDebug({ show }); },
  lightPoolMaxRank(rank: number) { world?.setLightPoolDebug({ maxRank: rank }); }, // 24.10 (7.50) // 24.10 (7.50): the pool light alone
  lightPoolStats() { return world?.lightPoolStats; }, // 24.10 (7.50)
  m2ReliefStats() { return m2ReliefStats(); },
  /** 23.10 (7.47 stage 3): the CPU samples (ms) of the last `gpuView`. */
  viewCpu() { return [...viewCpuMs]; },
  /** 23.10 (7.48 step 2): resident texture bytes and the compressed-texture extensions of this context. */
  textureMemory() { return textureMemory(); },
  /** 24.10 (7.50): when each light first appears on a night run or after a teleport (LightTrace.ts). */
  async lightTrace(spec: LightTraceSpec) {
    if (!world || !selfPoint) throw new Error('lightTrace needs a world scenario');
    const worldRenderer = world;
    return runLightTrace(spec, {
      render, settle: () => settle(lastFraction), nextFrame, census: () => worldRenderer.lightCensus(),
      place(x, y, yaw, pitch, orbit, halfMinute, z) {
        config.route = { ...config.route, x, y, z, dx: 0, dy: 0 }; // 25.10 (7.51): + a floor over the terrain
        config.view = { yaw, pitch, orbit };
        config.halfMinute = halfMinute;
      },
      player: selfPoint, terrainReady: (x, y) => terrainReady(x, y),
      progress: () => ({ pending: readiness().pending,
        lights: (worldRenderer as { prelitLightStats?: unknown }).prelitLightStats }),
    });
  },
  lookdev(overrides) {
    // Time of day, camera and weather for the next `view()`; nothing here is measured.
    Object.assign(config, overrides);
    // Clearing is abrupt too: a still taken while the last frame's storm fades out over five
    // seconds would carry its flattened grade and thinned haze into a clear-sky frame.
    if ('weather' in overrides) world?.setWeather(overrides.weather ?? { state: 0, intensity: 0, abrupt: true });
  },
  /**
   * 23.10 (6.27): a spell visual on the bench player, frame by frame on the replay clock. The plan is scheduled a
   * few seconds ahead so its model and textures load while the clock stands still (an instance waits hidden until
   * its start), then the clock runs at 60 frames a second and a frame is read at every `shotsMs`. Nothing is timed.
   */
  async spellStrip(spec: SpellStripSpec) {
    if (!world || !selfPoint) throw new Error('spellStrip needs a world scenario');
    const worldRenderer = world;
    if (arrival) arrive(Number.POSITIVE_INFINITY);
    await settle(lastFraction);
    reset();
    if (config.weather) worldRenderer.setWeather(config.weather);
    const baseSeconds = lastFraction * config.durationSeconds;
    const clockMs = (seconds: number) => benchFrameTime(config, scene, false, seconds, 0, 0).nowMs;
    const leadMs = 3000;
    const startAt = clockMs(baseSeconds) + leadMs;
    const point = selfPoint();
    let plan: SpellVisualPlan;
    if (spec.spell !== undefined) {
      const rows = await (await checked(`${baseUrl}/dbc/spell-visuals?v=10&ids=${spec.spell}`)).json() as SpellVisualMetadata[];
      const visual = rows.find((row) => row.id === spec.spell);
      if (!visual) throw new Error(`Spell ${spec.spell} has no visual`);
      // 25.10 (6.27): from a point off to the side (`from`), the precast before the GO (`cast`), or the aura (`state`).
      const caster = spec.from ? 0n : 1n;
      const casterPoint = spec.from ? { x: point.x + spec.from.dx, y: point.y + spec.from.dy, z: point.z + 1.5 } : point;
      const castMs = spec.phase === "cast" ? spec.castMs ?? 1000 : 0;
      const cast = { caster, casterPoint, targets: [{ guid: 1n, point }] };
      if (spec.phase === "state") {
        plan = planSpellAuraState(visual, { guid: 1n, point }, startAt, startAt + 600_000);
      } else {
        plan = planSpellVisual(visual, cast, startAt + castMs);
        if (castMs > 0) {
          const precast = planSpellCastStart(visual, { ...cast, castTime: castMs }, startAt);
          // The GO ends the stance, as the packet does (CAST_END_GRACE_MS is only for a lost packet).
          for (const instance of precast.instances) instance.endsAt = Math.min(instance.endsAt, startAt + castMs);
          plan.instances.push(...precast.instances);
          plan.animations.push(...precast.animations);
        }
      }
    } else if (spec.kit !== undefined) {
      const rows = await (await checked(`${baseUrl}/dbc/spell-visual-kits?v=3&ids=${spec.kit}`)).json() as SpellVisualKitRecord[];
      const kit = rows.find((row) => row.id === spec.kit)?.kit;
      if (!kit) throw new Error(`Kit ${spec.kit} resolves to nothing`);
      plan = planSpellVisualKitEvent(kit, { guid: 1n, point }, startAt);
    } else if (spec.model !== undefined || spec.models !== undefined) {
      plan = { instances: (spec.models ?? [spec.model!]).map(({ path, dx, dy, scale }) => ({
        path, scale: scale ?? 1, attachment: -1, position: { x: point.x + dx, y: point.y + dy, z: point.z },
        startedAt: startAt, endsAt: startAt + 600_000, modelPlayback: 'hold' as const })), animations: [], sounds: [] };
    } else throw new Error('spellStrip needs spell, kit or model');
    worldRenderer.playSpellVisual(plan);
    let frame = 1;
    // Load while the clock stands before the start: at least a second of frames, then until nothing is pending.
    let stable = 0;
    for (let index = 0; index < 1200 && stable < 12; index++) {
      await nextFrame(); render(baseSeconds, 1 / 60, frame++);
      if (index >= 60) stable = readiness().pending === 0 ? stable + 1 : 0;
    }
    const shots: Array<{ atMs: number; png: string; emitters?: unknown }> = [];
    const stepMs = 1000 / 60;
    const crop = spec.crop;
    const sheet = crop ? document.createElement('canvas') : undefined;
    if (sheet && crop) { sheet.width = crop.width * spec.shotsMs.length; sheet.height = crop.height; }
    const lastShot = Math.max(...spec.shotsMs);
    let next = 0;
    // The render's CPU time and the GPU samples of the strip's frames, for a leaf-on/off comparison.
    const cpuMs: number[] = [];
    viewGpuMs.length = 0;
    viewTiming = true;
    for (let t = 0; t <= lastShot + stepMs && next < spec.shotsMs.length; t += stepMs) {
      await nextFrame();
      const at = performance.now();
      render(baseSeconds + (leadMs + t) / 1000, 1 / 60, frame++);
      cpuMs.push(performance.now() - at);
      while (next < spec.shotsMs.length && t + 1e-6 >= spec.shotsMs[next]!) {
        shots.push({ atMs: Math.round(t), png: canvas.toDataURL('image/png'),
          // 25.10 (6.27): `--effect-debug`: the held effect sets' emitters at this shot.
          ...(spec.debug ? { emitters: worldRenderer.effectEmitterStats().filter((one) => !one.key.startsWith('env:')) } : {}) });
        if (sheet && crop) {
          const context = sheet.getContext('2d')!;
          const sx = (canvas.width - crop.width) / 2;
          const sy = (canvas.height - crop.height) / 2 + (crop.dy ?? 0);
          context.drawImage(canvas, sx, sy, crop.width, crop.height, next * crop.width, 0, crop.width, crop.height);
        }
        next++;
      }
    }
    for (let wait = 0; wait < 4; wait++) await nextFrame(); // the last GPU queries resolve
    viewTiming = false;
    worldRenderer.clearSpellVisuals();
    const median = (values: number[]) => values.length ? [...values].sort((a, b) => a - b)[values.length >> 1]! : null;
    return { shots, strip: sheet?.toDataURL('image/png'), readiness: readiness(),
      timing: { frames: cpuMs.length, cpuMedianMs: median(cpuMs), gpuMedianMs: median(viewGpuMs), gpuSamples: viewGpuMs.length } };
  },
  /**
   * 23.10 (6.27): the cost of "Living spell effects" («Живые эффекты заклинаний») inside one page — the same strip with
   * the leaf on and off, alternated `rounds` times, so a machine whose speed drifts between runs (other lanes, the
   * owner's game) weighs on both sides alike. Only timings come back.
   */
  async spellCost(spec: SpellStripSpec, rounds: number) {
    if (!world) throw new Error('spellCost needs a world scenario');
    const sides: Record<'on' | 'off', Array<{ cpuMedianMs: number | null; gpuMedianMs: number | null }>> = { on: [], off: [] };
    for (let round = 0; round < rounds * 2; round++) {
      const on = round % 2 === 0;
      world.setLivingSpells(on);
      const { crop: _crop, ...uncropped } = spec;
      const result = await host.__bench!.spellStrip(uncropped) as { timing: { cpuMedianMs: number | null; gpuMedianMs: number | null } };
      sides[on ? 'on' : 'off'].push({ cpuMedianMs: result.timing.cpuMedianMs, gpuMedianMs: result.timing.gpuMedianMs });
    }
    return sides;
  },
  shadowStats: () => world ? { cascades: world.shadowCascadeStats, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
    // 22.10 (7.39): the fog range the still was drawn with, so a distance change reads in yards.
    fog: world.fogRange } : null,
  state: () => ({ scenario, fraction: lastFraction, frame: lastFrame, readiness: readiness() }),
  sceneStats: () => {
    // Diagnostic census of the scene graph the renderer last submitted: where the per-frame
    // matrix traversal and projection walk actually spend their visits.
    const scene = lastScene;
    if (!scene) return null;
    const byBranch: Record<string, Record<string, number>> = {};
    const materials = new Set<string>();
    const visibleMaterials = new Set<string>();
    const walk = (node: THREE.Object3D, branch: string, visible: boolean): void => {
      const row = byBranch[branch] ??= { nodes: 0, autoUpdate: 0, meshes: 0, visibleMeshes: 0, skinned: 0,
        instanced: 0, bones: 0, hidden: 0, frustumCulled: 0, groups: 0 };
      row.nodes!++;
      if (node.matrixAutoUpdate) row.autoUpdate!++;
      const shown = visible && node.visible;
      if (!node.visible) row.hidden!++;
      if ((node as THREE.Bone).isBone) row.bones!++;
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) {
        row.meshes!++;
        if (shown) row.visibleMeshes!++;
        if ((node as THREE.SkinnedMesh).isSkinnedMesh) row.skinned!++;
        if ((node as THREE.InstancedMesh).isInstancedMesh) row.instanced!++;
        if (mesh.frustumCulled) row.frustumCulled!++;
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of list) {
          materials.add(material.uuid);
          if (shown) visibleMaterials.add(material.uuid);
        }
        if (shown) row.groups! += Math.max(1, mesh.geometry.groups.length);
      }
      for (const child of node.children) walk(child, branch, shown);
    };
    for (const child of scene.children) walk(child, `${child.type}:${child.name || child.children.length}`, true);
    // One more frame with its main-pass submissions attributed to their scene branch.
    const draws: Record<string, { draws: number; materials: Set<string>; transparent: number; doubleSided: number;
      backPasses: number }> = {};
    const branchOf = (object: THREE.Object3D): string => {
      let node = object;
      while (node.parent && node.parent !== scene) node = node.parent;
      return `${node.type}:${node.name || node.children.length}`;
    };
    let shadowPass = false;
    const renderShadow = renderer.shadowMap.render;
    renderer.shadowMap.render = function (...args) {
      shadowPass = true;
      try { renderShadow.apply(this, args); } finally { shadowPass = false; }
    };
    // Which draws make three derive program parameters again (`setProgram` → `getProgram` →
    // `getParameters`, which ends in `material.customProgramCacheKey()`): every such derivation
    // is ~2 KB of garbage and a cache-key walk, and a material shared by objects of different
    // kinds pays it on every alternation. Counted per pass, object kind, branch and material.
    let currentDraw: { object: THREE.Object3D; material: THREE.Material; pass: string } | undefined;
    const derivations = new Map<string, number>();
    const cacheKey = THREE.Material.prototype.customProgramCacheKey;
    THREE.Material.prototype.customProgramCacheKey = function () {
      const draw = currentDraw;
      if (draw) {
        const object = draw.object as THREE.Object3D & { isSkinnedMesh?: boolean; isInstancedMesh?: boolean; instanceColor?: unknown };
        const kind = object.isInstancedMesh ? (object.instanceColor ? "instanced-colour" : "instanced")
          : object.isSkinnedMesh ? "skinned" : "mesh";
        const source = draw.material as THREE.Material & { map?: THREE.Texture | null };
        const depth = this as THREE.Material & { map?: THREE.Texture | null };
        const key = `${draw.pass}|${kind}|${branchOf(object)}|${this.type}|t${this.transparent ? 1 : 0}`
          + `|a${this.alphaTest > 0 ? 1 : 0}|m${depth.map ? 1 : 0}|${this.uuid.slice(0, 8)}`
          + `|src:${source.type}/${source.uuid.slice(0, 8)}`;
        derivations.set(key, (derivations.get(key) ?? 0) + 1);
      }
      return cacheKey.call(this);
    };
    // Shadow-pass draws by branch and object kind: what the cascades redraw, and how much of it is
    // scenery the view did not admit (shown for the shadow cameras only).
    const shadowDraws: Record<string, number> = {};
    const drawCensus = new BenchDrawCensus(); // 25.10 (12.10)
    const direct = renderer.renderBufferDirect;
    renderer.renderBufferDirect = function (...args) {
      const material = args[3] as THREE.Material, object = args[4] as THREE.Object3D;
      currentDraw = { object, material, pass: shadowPass ? "shadow" : args[1] === scene ? "main" : "other" };
      if (shadowPass || args[1] === scene) {
        drawCensus.note(object, args[2] as THREE.BufferGeometry, material, args[5] as { start: number } | null,
          shadowPass ? "shadow" : "main");
      }
      if (shadowPass) {
        const kind = (object as THREE.InstancedMesh).isInstancedMesh ? "instanced"
          : (object as THREE.SkinnedMesh).isSkinnedMesh ? "skinned" : "mesh";
        const key = `${branchOf(object)}|${kind}`;
        shadowDraws[key] = (shadowDraws[key] ?? 0) + 1;
      }
      if (!shadowPass && args[1] === scene) {
        const row = draws[branchOf(object)] ??= { draws: 0, materials: new Set(), transparent: 0,
          doubleSided: 0, backPasses: 0 };
        row.draws++;
        row.materials.add(material.uuid);
        if (material.transparent) row.transparent++;
        if (material.side === THREE.DoubleSide) row.doubleSided++;
        // Three splits a transparent two-sided draw into a back pass and a front pass.
        if (material.side === THREE.BackSide) row.backPasses++;
      }
      try { direct.apply(this, args); } finally { currentDraw = undefined; }
    };
    try { render(lastFraction * config.durationSeconds, 1 / 60, lastFrame + 1); }
    finally {
      renderer.renderBufferDirect = direct;
      renderer.shadowMap.render = renderShadow;
      THREE.Material.prototype.customProgramCacheKey = cacheKey;
    }
    const drawsByBranch = Object.fromEntries(Object.entries(draws).map(([branch, row]) =>
      [branch, { draws: row.draws, materials: row.materials.size, transparent: row.transparent, doubleSided: row.doubleSided,
        backPasses: row.backPasses }]));
    const byPass: Record<string, number> = {};
    for (const [key, count] of derivations) {
      const pass = key.slice(0, key.indexOf("|"));
      byPass[pass] = (byPass[pass] ?? 0) + count;
    }
    const parameterDerivations = {
      byPass,
      top: [...derivations.entries()].sort((left, right) => right[1] - left[1]).slice(0, 40)
        .map(([key, count]) => ({ key, count })),
    };
    // Every program three linked during the run, by its cache key: a diff of two sides' lists names
    // the variant one of them linked (a first-use link inside `submit` is a 20–40 ms frame).
    const programKeys = (renderer.info.programs ?? []).map((program) => ({
      name: program.name, usedTimes: program.usedTimes, key: (program as { cacheKey?: string }).cacheKey ?? "",
    }));
    // P2-01a: the caster list against three's own walk of the scene, cascade by cascade, as
    // that frame left them (`missing = extra = 0` is the condition for P2-01b and c1–c2).
    const shadowCasterList = world?.shadowCasterCensus() ?? null;
    const classify = world?.drawCensusClassifier();
    const drawCensusSummary = drawCensus.summarize((object) => classify?.(object), branchOf); // 25.10 (12.10)
    return { byBranch, drawsByBranch, shadowDraws, materials: materials.size, visibleMaterials: visibleMaterials.size,
      programs: renderer.info.programs?.length ?? 0, parameterDerivations, programKeys, shadowCasterList,
      drawCensus: drawCensusSummary };
  },
};
