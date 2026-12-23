import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { assertOrder, rendererMember } from "./source-pins.mjs";
import { ProgramWarmup, programWarmupKind, programWarmupProxy } from "../dist/code/browser/render/ProgramWarmup.js";
import { EFFECT_PROGRAM_GATE_FRAMES, EffectProgramGate } from "../dist/code/browser/render/EffectProgramGate.js";
import { AtmosphereEffects } from "../dist/code/browser/sky/AtmosphereEffects.js";
import { WeatherEffect } from "../dist/code/browser/sky/WeatherEffect.js";

// 12.12 (12.11): an effect of the air or the weather is built hidden and shows itself later, so the frame it
// first appeared in linked its program (100 to 112 ms for the leaves on the movement route). The gate hands the
// effect to the warm pass when it is made and keeps its material out of the draw until the program is linked.

/** A renderer stand-in: `compile` gives every material one program; `ready` is what the driver reports. */
function fakeRenderer() {
  const records = new Map();
  const state = { ready: false };
  const compiled = [];
  const record = (material) => {
    if (!records.has(material)) records.set(material, {});
    return records.get(material);
  };
  return {
    state,
    compiled,
    shadowMap: { enabled: true },
    extensions: { has: () => true },
    properties: { get: record },
    getRenderTarget: () => null,
    setRenderTarget() {},
    compile(scene) {
      const materials = new Set();
      scene.traverse((object) => {
        if (!object.material) return;
        compiled.push(object);
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          materials.add(material);
          const entry = record(material);
          if (!entry.programs) {
            const made = { program: {}, isReady: () => state.ready, getUniforms() {} };
            entry.programs = new Map([[`key-${records.size}`, made]]);
            entry.currentProgram = made;
          }
        }
      });
      return materials;
    },
  };
}

function pointCloud() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3));
  const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false });
  return new THREE.Points(geometry, material);
}

test("a point cloud is an object class of its own for the warm pass, and casts no shadow there", () => {
  const cloud = pointCloud();
  assert.equal(programWarmupKind(cloud), "points");
  const proxy = programWarmupProxy(cloud, cloud.geometry, cloud.material, "points");
  assert.equal(proxy.isPoints, true, "three keys the program by isPoints, so the stand-in is a point cloud");
  assert.equal(proxy.geometry, cloud.geometry);
  assert.equal(proxy.material, cloud.material);

  const renderer = fakeRenderer();
  const warmup = new ProgramWarmup(renderer, new THREE.Scene());
  // An opaque lit material would park a shadow depth variant for a mesh; a point cloud parks none.
  const lit = new THREE.Points(cloud.geometry, new THREE.MeshLambertMaterial());
  warmup.registerObject(lit);
  warmup.registerObject(cloud);
  const camera = new THREE.PerspectiveCamera();
  for (let pass = 0; pass < 4; pass++) warmup.tick(camera);
  assert.ok(renderer.compiled.length >= 2);
  assert.ok(renderer.compiled.every((object) => object.isPoints), "nothing but the two clouds was compiled");
});

test("an effect built hidden is compiled at once and drawn only when its program is linked", () => {
  const renderer = fakeRenderer();
  const warmup = new ProgramWarmup(renderer, new THREE.Scene());
  const gate = new EffectProgramGate(warmup);
  const camera = new THREE.PerspectiveCamera();
  // Three layers the effect shows by its own conditions, as the motes in the air are.
  const group = new THREE.Group();
  const layers = [pointCloud(), pointCloud(), pointCloud()];
  for (const [index, layer] of layers.entries()) {
    layer.material.customProgramCacheKey = () => `layer-${index}`;
    layer.visible = false;
    group.add(layer);
  }

  gate.track(group);
  assert.equal(warmup.queued, 3, "a hidden layer is registered too: that is the point");
  assert.equal(gate.size, 3);
  assert.ok(layers.every((layer) => layer.material.visible === false), "three skips a material that is not visible");
  assert.ok(layers.every((layer) => layer.visible === false), "the object's own flag stays the effect's");

  warmup.tick(camera);
  gate.release();
  assert.equal(gate.size, 3, "compiled, the driver still linking");
  layers[0].visible = true; // the effect shows a layer; its material is still held back
  assert.equal(layers[0].material.visible, false);

  renderer.state.ready = true;
  warmup.tick(camera);
  gate.release();
  assert.equal(gate.size, 0);
  assert.ok(layers.every((layer) => layer.material.visible === true));
});

test("the gate opens after its cap of passes, and leaves alone what it does not own", () => {
  const renderer = fakeRenderer();
  const warmup = new ProgramWarmup(renderer, new THREE.Scene());
  const gate = new EffectProgramGate(warmup, 2);
  const slow = pointCloud();
  const hiddenByOwner = pointCloud();
  hiddenByOwner.material.customProgramCacheKey = () => "owner-hidden";
  hiddenByOwner.material.visible = false;
  const group = new THREE.Group().add(slow, hiddenByOwner, new THREE.Group());

  gate.track(group);
  assert.equal(gate.size, 1, "a material its owner hid is not this gate's");
  gate.release();
  gate.release();
  assert.equal(slow.material.visible, false, "two passes waited");
  gate.release();
  assert.equal(slow.material.visible, true, "shown anyway: the old first-draw cost, never a missing effect");
  assert.equal(hiddenByOwner.material.visible, false);
  assert.ok(EFFECT_PROGRAM_GATE_FRAMES >= 30, "long enough for a link the driver takes a hundred milliseconds over");
});

test("the gate closes on a material once; a world reset lets it decide anew", () => {
  const renderer = fakeRenderer();
  const warmup = new ProgramWarmup(renderer, new THREE.Scene());
  const gate = new EffectProgramGate(warmup, 1);
  const camera = new THREE.PerspectiveCamera();
  const cloud = pointCloud();

  gate.track(cloud);
  gate.release();
  gate.release();
  assert.equal(cloud.material.visible, true, "shown at the cap, the driver still linking");
  gate.track(cloud); // the renewal every few seconds
  assert.equal(cloud.material.visible, true, "a material that is being drawn is never hidden by a renewal");
  assert.equal(gate.size, 0);

  gate.track(cloud);
  warmup.tick(camera);
  // The world's resources are dropped: the warm pass forgets, and so does the gate.
  const other = pointCloud();
  other.material.customProgramCacheKey = () => "other";
  gate.track(other);
  assert.equal(other.material.visible, false);
  warmup.reset();
  gate.clear();
  assert.equal(other.material.visible, true, "nothing stays hidden across a reset");
  assert.equal(gate.size, 0);
  const fresh = pointCloud();
  fresh.material.customProgramCacheKey = () => "fresh";
  gate.track(fresh);
  gate.track(other);
  assert.equal(gate.size, 2, "both are decided about again");
});

function atmosphereFrame(overrides = {}) {
  return {
    camera: new THREE.PerspectiveCamera(52, 16 / 9, 0.25, 800), feet: new THREE.Vector3(), heightAt: () => 0,
    seconds: 1, elapsed: 1 / 60, map: 0, weather: undefined, fade: { kind: "fine", density: 0, storm: 0 },
    thunder: false, indoors: false, underwater: false, sunDirection: new THREE.Vector3(0, 1, 0),
    sunColour: new THREE.Color(1, 1, 1), ambient: new THREE.Color(0.4, 0.4, 0.4), daylight: 1,
    skyColour: new THREE.Color(0.5, 0.6, 0.7), pixelScale: 600, quality: 1, meadow: 1, forest: 1, ...overrides,
  };
}

test("the atmosphere says when it made an object or swapped the cloud's material, and is quiet otherwise", () => {
  const scene = new THREE.Scene();
  const atmosphere = new AtmosphereEffects(scene, () => new THREE.Texture());
  assert.equal(atmosphere.objectsRevision, 0);
  atmosphere.setProfile({ ambientMotes: true });
  atmosphere.update(atmosphereFrame());
  const withMotes = atmosphere.objectsRevision;
  assert.ok(withMotes > 0, "the motes entered the scene");
  assert.ok(atmosphere.objects.some((object) => object.children.some((child) => child.isPoints)));
  atmosphere.update(atmosphereFrame({ seconds: 2 }));
  assert.equal(atmosphere.objectsRevision, withMotes, "a frame that makes nothing leaves the revision alone");

  // Rain: the cloud is drawn with the enhanced material, layers and splashes are added.
  const weather = new WeatherEffect(() => new THREE.Texture());
  const faithful = weather.object.material;
  weather.set({ kind: "rain", density: 1, storm: 1 }, false);
  atmosphere.setProfile({ ambientMotes: true, rainStreaks: true, rainSplashes: true, lightning: true });
  atmosphere.update(atmosphereFrame({ seconds: 3, weather, fade: { kind: "rain", density: 1, storm: 1 }, thunder: true }));
  assert.notEqual(weather.object.material, faithful);
  assert.ok(atmosphere.objectsRevision > withMotes);

  // "Zone atmosphere" («Атмосфера зон»): the mist of a swamp is made by the zone controller, which reports through its owner.
  const beforeZone = atmosphere.objectsRevision;
  atmosphere.setProfile({ ambientMotes: true, zoneAtmosphere: true, zoneStrength: 1 });
  const swamp = { groundAt: () => 10, liquidAt: () => ({ height: 11, type: 0x01 }) };
  for (let i = 0; i < 120; i++) {
    atmosphere.update(atmosphereFrame({
      seconds: 4 + i * 0.25, elapsed: 0.25, daylight: 0.5, meadow: 0, forest: 0, enhanced: true, probe: swamp, trees: 0,
      feet: new THREE.Vector3(0, 1, 0), sunDirection: new THREE.Vector3(0, 0.2, 1).normalize(),
    }));
  }
  assert.ok(scene.children.some((child) => child.name === "zone-ground-mist"));
  assert.ok(atmosphere.objectsRevision > beforeZone, "the zone's mist is reported too");

  // Everything the controller owns goes through the gate in one walk.
  const renderer = fakeRenderer();
  const warmup = new ProgramWarmup(renderer, new THREE.Scene());
  const gate = new EffectProgramGate(warmup);
  for (const object of atmosphere.objects) gate.track(object);
  gate.track(weather.object);
  assert.ok(gate.size >= 2, `gated ${gate.size}`);
  renderer.state.ready = true;
  const camera = new THREE.PerspectiveCamera();
  for (let pass = 0; pass < 12; pass++) {
    warmup.tick(camera);
    gate.release();
  }
  assert.equal(gate.size, 0);
  atmosphere.dispose();
  weather.dispose();
});

test("the renderer tracks the air's effects when they are made and releases them in the warm phase", async () => {
  assertOrder(await rendererMember("#updateAtmosphere"), ["atmosphere.update(frame)",
    "this.#trackAtmospherePrograms(atmosphere, now)"], "right after the controller's frame, before the warm pass");
  const track = await rendererMember("#trackAtmospherePrograms");
  assertOrder(track, ["atmosphere.objectsRevision", "ATMOSPHERE_PROGRAM_RENEW_MS", "return;",
    "this.#effectProgramGate.track(object)", "this.#effectProgramGate.track(this.#weather.object)"],
  "only when something was made or the renewal is due; the cloud too, whose material the atmosphere swaps");
  assert.ok((await rendererMember("#updateWeather")).includes("this.#effectProgramGate.track(this.#weather.object)"),
    "a new weather cloud is held like any other effect");
  assertOrder(await rendererMember("#drawFrame"), ["this.#programWarmup.tick(this.#camera)",
    "this.#effectProgramGate.release()", "this.#renderer.render(this.#scene"],
  "released after the frame's warm pass and before its submission");
  assertOrder(await rendererMember("clearWorldResources"), ["this.#programWarmup.reset()",
    "this.#effectProgramGate.clear()", "this.#atmosphereProgramsRevision = -1"],
  "a world reset opens the gate and has the effects handed over again");
});
