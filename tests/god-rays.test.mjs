import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import * as THREE from "three";

import {
  GOD_RAY_SAMPLES, buildFullscreenGlowPasses, buildWorldCamera, glowChainSize, godRaySunDirection,
  godRayScreenSource, godRayVisibility,
} from "../dist/code/browser/render/WorldRenderer3D.js";
import {
  GOD_RAY_STRENGTH_SCALE_MAX, godRayStrengthScale, lightingProfile,
} from "../dist/code/browser/lighting/LightingQuality.js";
import {
  CAMERA_DEFAULT_DISTANCE, CAMERA_DEFAULT_PITCH, CAMERA_DEFAULT_PIVOT_HEIGHT, createCamera,
} from "../dist/code/browser/ui/SimpleScene.js";
import {
  CAMERA_FEET_CLEARANCE, CAMERA_PITCH_LIMIT, cameraFloorPitch,
} from "../dist/code/browser/game/CameraRig.js";
import {
  coerceSetting, defaultSettings, parseSettings, settingDefinition, settingNumber,
} from "../dist/code/browser/ui/SettingsModel.js";
import { SETTING_SECTIONS } from "../dist/code/browser/ui/SettingsSections.js";
import { COMPARISON_GRAPHICS_OVERRIDES } from "../dist/code/browser/ui/ComparisonProfile.js";
import { enhancedGraphicsSettings } from "../dist/code/browser/ui/EnhancedGraphics.js";
import { AtmosphereEffects } from "../dist/code/browser/sky/AtmosphereEffects.js";
import { cinematicShaftStrength } from "../dist/code/browser/sky/CinematicShaftStrength.js";
import {
  assertGuard, assertOrder, callArguments, initializerOf, readSource, rendererHarness, rendererMember, rendererSource,
  withInertFields,
} from "./source-pins.mjs";

const hour = (value) => value * 120;
const worldCameraAtPitch = (pitch, yaw = 0) => {
  const rig = createCamera(
    { x: 0, y: 0, z: 0, orientation: 0 },
    yaw,
    pitch,
    CAMERA_DEFAULT_DISTANCE,
    { pivotHeight: CAMERA_DEFAULT_PIVOT_HEIGHT },
  );
  const camera = buildWorldCamera();
  camera.position.set(rig.position.x, rig.position.z, -rig.position.y);
  camera.lookAt(
    rig.position.x + rig.forward.x * 30,
    rig.position.z + rig.forward.z * 30,
    -(rig.position.y + rig.forward.y * 30),
  );
  camera.updateMatrixWorld();
  return camera;
};

test("the visible solar source sets at night while the shaping light remains independent", () => {
  assert.ok(godRaySunDirection(hour(0)).y < 0, "midnight is below the horizon");
  assert.ok(godRaySunDirection(hour(12)).y > 0, "noon is above the horizon");
  assert.ok(Math.abs(godRaySunDirection(hour(6)).y) < 1e-12, "sunrise is on the horizon");
  assert.ok(Math.abs(godRaySunDirection(hour(18)).y) < 1e-12, "sunset is on the horizon");

  const target = new THREE.Vector3();
  assert.equal(godRaySunDirection(hour(12), target), target,
    "the frame path can reuse its projection scratch without allocating");
  for (let time = 0; time < 2880; time += 37) {
    const direction = godRaySunDirection(time, target);
    assert.ok(Math.abs(direction.length() - 1) < 1e-12, `not normalised at ${time}`);
  }
  assert.equal(godRaySunDirection(Number.NaN, target).y < 0, true,
    "a malformed clock fails to the hidden midnight source");
});

test("visibility fades at the horizon, screen edge, camera back and storm", () => {
  assert.equal(godRayVisibility(0, 0, 1, 1, 0.2, 0), 0.2);
  assert.equal(godRayVisibility(1, 0, 1, 1, 0.2, 0), 0, "exact screen edge");
  assert.equal(godRayVisibility(1.1, 0, 1, 1, 0.2, 0), 0, "outside the frame");
  assert.equal(godRayVisibility(0, 0, 0, 1, 0.2, 0), 0, "on the horizon");
  assert.equal(godRayVisibility(0, 0, -0.1, 1, 0.2, 0), 0, "night");
  assert.equal(godRayVisibility(0, 0, 1, -0.1, 0.2, 0), 0, "behind the camera");
  assert.equal(godRayVisibility(0, 0, 1, 1, 0.2, 1), 0, "full storm");
  assert.ok(godRayVisibility(0.9, 0, 1, 1, 0.2, 0) > 0
    && godRayVisibility(0.9, 0, 1, 1, 0.2, 0) < 0.2,
  "the source fades before reaching the edge instead of popping there");
  assert.equal(godRayVisibility(0, 0, 1, 1, Number.NaN, 0), 0, "NaN fails closed");
});

test("lighting quality bounds the optional contribution and keeps quality zero exact", () => {
  assert.equal(lightingProfile(0).godRayStrength, 0);
  assert.equal(lightingProfile(1).godRayStrength, 0.12);
  assert.equal(lightingProfile(2).godRayStrength, 0.2);
});

test("the account's shaft multiplier scales the visibility exactly and stays bounded", () => {
  const fixtures = [
    [0, 0, 1, 1, 0.2, 0],
    [0.9, 0, 1, 1, 0.2, 0],
    [0, 1.0, 0.5, 1, 0.12, 0.3],
    [0.3, -0.2, 0.2, 0.5, 0.2, 0.1],
  ];
  for (const fixture of fixtures) {
    const today = godRayVisibility(...fixture);
    assert.ok(today > 0, `fixture ${fixture} is visible`);
    assert.equal(godRayVisibility(...fixture, 1), today, "100 % is today's number bit for bit");
    assert.equal(godRayVisibility(...fixture, 3), today * 3, "300 % triples it");
    assert.equal(godRayVisibility(...fixture, 10), today * GOD_RAY_STRENGTH_SCALE_MAX,
      "a settings file cannot push past the bound");
    assert.equal(godRayVisibility(...fixture, 0), 0, "0 disables");
    assert.equal(godRayVisibility(...fixture, -1), 0, "a negative multiplier is 0, not a subtraction");
    assert.equal(godRayVisibility(...fixture, Number.NaN), 0, "NaN fails closed");
  }
  // The profile ceiling keeps its own clamp: the multiplier is over it, not folded into it.
  assert.equal(godRayVisibility(0, 0, 1, 1, 5, 0, 3), godRayVisibility(0, 0, 1, 1, 1, 0, 3));
  assert.equal(godRayVisibility(0, 0, 1, 1, 0, 0, 3), 0, "quality 0 stays exact at any multiplier");
  assert.equal(godRayVisibility(0, 0, 1, 1, 0.2, 1, 3), 0, "a full storm is still exact zero");
  assert.ok(godRayVisibility(0, 0, 1, 1, lightingProfile(2).godRayStrength, 0, 3) <= 1,
    "the high quality's ceiling at 300 % still fits an additive eight-bit composite");
  assert.ok(GOD_RAY_STRENGTH_SCALE_MAX >= 3, "the slider's 300 % fits under the bound");
  assert.equal(godRayStrengthScale(1), 1);
  assert.equal(godRayStrengthScale(3), 3);
  assert.equal(godRayStrengthScale("2.5"), 2.5);
  assert.equal(godRayStrengthScale(10), GOD_RAY_STRENGTH_SCALE_MAX);
  assert.equal(godRayStrengthScale(-2), 0);
  assert.equal(godRayStrengthScale(Number.NaN), 1, "garbage is the default, not off");
});

test("'Sun shaft strength' («Сила солнечных лучей») is a percentage under its leaf, pinned neutral by the comparison profile", async () => {
  const definition = settingDefinition("godRayStrength");
  assert.ok(definition);
  assert.equal(definition.kind, "number");
  assert.equal(definition.group, "Эффекты");
  assert.match(definition.label, /^Сила солнечных лучей/);
  assert.deepEqual([definition.min, definition.max, definition.step, definition.fallback], [25, 300, 25, 100]);
  assert.match(definition.hint ?? "", /100/);
  assert.match(definition.hint ?? "", /300/);
  assert.match(definition.hint ?? "", /«Солнечные лучи»/, "the hint says the leaf's own switch still decides");
  assert.equal(defaultSettings().godRayStrength, 100, "the default is today's look");
  assert.equal(coerceSetting(definition, 999), 300);
  assert.equal(coerceSetting(definition, 0), 25, "the slider cannot switch the leaf off by itself");
  assert.equal(coerceSetting(definition, "garbage"), 100);
  assert.equal(coerceSetting(definition, 137.4), 137, "an old blob keeps an off-step value; the step is the control's");
  assert.equal(settingNumber(parseSettings('{"godRayStrength":300}'), "godRayStrength"), 300);

  const light = SETTING_SECTIONS["Эффекты"].find((section) => section.title === "Свет и атмосфера").ids;
  assert.equal(light[light.indexOf("godRays") + 1], "godRayStrength", "the slider sits right under its leaf");

  assert.equal(COMPARISON_GRAPHICS_OVERRIDES.godRays, false);
  assert.equal(COMPARISON_GRAPHICS_OVERRIDES.godRayStrength, 100, "neutral: pinned with its leaf off");
  assert.equal(enhancedGraphicsSettings(defaultSettings()).godRayStrength, 100,
    "the enhanced preset's look is unchanged by the slider's arrival");

  // Both appliers push the multiplier right after the leaf: the page and the bench draw the same.
  const page = await readFile(new URL("../src/browser/ui/Settings.ts", import.meta.url), "utf8");
  const helper = await readSource("browser/render/RendererGraphicsSettings.ts");
  for (const [source, receiver] of [[page, "game\\.renderer\\?"], [helper, "renderer"]]) {
    const leaf = source.search(new RegExp(`${receiver}\\.setGodRays\\?\\.\\(settingBoolean\\(values, "godRays"\\)\\)`));
    const slider = source.search(
      new RegExp(`${receiver}\\.setGodRayStrength\\?\\.\\(settingNumber\\(values, "godRayStrength"\\) / 100\\)`));
    assert.ok(leaf >= 0 && slider > leaf, "the multiplier follows its leaf");
  }
});

// 13.09 (pins9): the cinematic strength is a function of its own (CinematicShaftStrength.ts), checked by value; the
// renderer's wiring stays pinned by member and by the arguments it passes, not by whole lines.
test("cinematic shafts: the quality's share of the full strength, held to 1, times the multiplier and the canopy boost", () => {
  const full = lightingProfile(2).godRayStrength;
  assert.equal(cinematicShaftStrength(full, full, 1, 1), 1, "the high quality at 100 % is the full march");
  assert.ok(Math.abs(cinematicShaftStrength(lightingProfile(1).godRayStrength, full, 1, 1) - 0.6) < 1e-12, "0.12 of 0.2");
  assert.equal(cinematicShaftStrength(full * 2, full, 1, 1), 1, "a share above the full strength is held to 1");
  assert.equal(cinematicShaftStrength(full, full, 3, 1), 3, "the multiplier over the share (CinematicPost bounds it)");
  assert.equal(cinematicShaftStrength(full, full, 1, 1.5), 1.5, "7.40: the canopy boost scales the strength only");
  assert.equal(cinematicShaftStrength(lightingProfile(0).godRayStrength, full, 3, 1.5), 0, "quality 0 stays exact");
});

// 13.09 (09.12, lane look): the switch, the setter, the classic pass's early outs and arguments, and the release run on
// the renderer's own text (`rendererHarness`, tests/source-pins.mjs).
const shaftHarness = async () => {
  const Harness = await rendererHarness(
    ["#godRaysActive", "setGodRayStrength", "#prepareGodRays", "#disposeFullscreenGlowTargets"], { godRayStrengthScale });
  const h = withInertFields(new Harness());
  Object.assign(h, { godRaysEnabled: true, lightingProfile: { godRayStrength: 0.2 }, godRayStrengthScale: 1 });
  // Wrapped: an inert-field proxy answers `then`, so an async function must not resolve to it directly.
  return { h };
};

test("the multiplier enters both shaft paths without touching what enables them", async () => {
  assert.equal(initializerOf(await rendererSource(), "#godRayStrengthScale"), "1", "a renderer starts at 100 %"); // 13.09 (09.12, lane look)
  const { h } = await shaftHarness();
  const calls = [];
  h.syncFullscreenGlowTargets = () => calls.push("sync");
  h.disposeFullscreenGlowTargets = () => calls.push("dispose");
  assert.equal(h.godRaysActive(), true);
  for (const scale of [0, 3]) {
    h.setGodRayStrength(scale);
    assert.equal(h.godRayStrengthScale, scale);
    assert.equal(h.godRaysActive(), true, "the switch and the quality alone decide; the slider never enables the depth pass");
  }
  h.setGodRayStrength(Number.NaN);
  assert.equal(h.godRayStrengthScale, 1, "the setter stores the bounded number (godRayStrengthScale)");
  assert.deepEqual(calls, [], "no target rebuild: a stored number only");
  h.godRaysEnabled = false;
  assert.equal(h.godRaysActive(), false);
  h.godRaysEnabled = true;
  h.lightingProfile = { godRayStrength: 0 };
  assert.equal(h.godRaysActive(), false, "quality 0 has no shafts");
  // Classic: the last factor of the visibility product, after the storm fade (the pass itself is run below).
  // Cinematic: the same multiplier and the canopy boost reach the strength function.
  assert.deepEqual(callArguments(await rendererMember("#composeFullscreenGlow"), "cinematicShaftStrength"), [
    "this.#lightingProfile.godRayStrength", "GOD_RAY_FULL_STRENGTH", "this.#godRayStrengthScale", "this.#atmosphere?.shaftBoost ?? 1",
  ]);
});

test("7.40: the zone atmosphere's shaft boost is exactly 1 while 'Zone atmosphere' («Атмосфера зон») is off", () => {
  const scene = new THREE.Scene();
  const atmosphere = new AtmosphereEffects(scene, () => undefined);
  assert.equal(atmosphere.shaftBoost, 1, "before any profile");
  atmosphere.setProfile({ zoneAtmosphere: false, zoneStrength: 2 });
  assert.equal(atmosphere.shaftBoost, 1, "the setting off leaves the cinematic shafts as they were");
  atmosphere.dispose();
});

test("enabling the sole god-rays switch is visible with default graphics settings", () => {
  const defaults = defaultSettings();
  const strength = lightingProfile(defaults.lightingQuality).godRayStrength;
  assert.equal(defaults.godRays, false, "the feature stays opt-in");
  assert.ok(strength > 0,
    "once the user enables the sole switch, the default quality must not silently gate it off");
  assert.ok(godRayVisibility(0, 0, 1, 1, strength, 0) > 0,
    "a centred noon sun in clear weather must reach the composite");
});

test("a legal ground camera receives clear-noon shafts from above the viewport", () => {
  const pitch = cameraFloorPitch(
    CAMERA_PITCH_LIMIT,
    CAMERA_DEFAULT_PIVOT_HEIGHT,
    CAMERA_DEFAULT_DISTANCE,
    CAMERA_FEET_CLEARANCE,
  );
  const camera = worldCameraAtPitch(pitch);

  const sun = godRaySunDirection(hour(12));
  const elevation = sun.y;
  const projected = sun.clone()
    .multiplyScalar(Math.max(1, camera.far * 0.9))
    .add(camera.position)
    .project(camera);
  assert.ok(projected.y > 1, "the physical noon sun is above the legal camera's viewport");
  const source = godRayScreenSource(camera, sun);
  assert.ok(Math.abs(source.ndcY - 1.24) < 1e-12,
    "the shader source is tangent outside the top edge");
  assert.ok(Math.abs(source.visibilityY - projected.y) < 1e-9,
    "the physical projection still owns the continuous upper-edge fade");
  assert.ok(godRayVisibility(
    source.ndcX,
    source.visibilityY,
    elevation,
    source.facing,
    lightingProfile(2).godRayStrength,
    0,
  ) > 0, "off-screen sunlight should still cast visible shafts into the top of the frame");
});

test("the default downward camera pins a vertically overhead source outside the top edge", () => {
  const camera = worldCameraAtPitch(CAMERA_DEFAULT_PITCH);
  const sun = godRaySunDirection(hour(12));
  const forward = camera.getWorldDirection(new THREE.Vector3());
  assert.ok(forward.dot(sun) < 0,
    "the physical noon source is vertically behind the ordinary downward camera");

  const source = godRayScreenSource(camera, sun);
  assert.ok(Math.abs(source.ndcX) < 1e-12, "the aligned solar azimuth stays centred");
  assert.ok(Math.abs(source.ndcY - 1.24) < 1e-12,
    "the synthetic disc is tangent outside the top edge at UV 1.12");
  assert.ok(Math.abs(source.visibilityY - 1.24) < 1e-12,
    "a vertically-behind source has settled to the bounded off-screen carry");
  assert.ok(Math.abs(source.facing - 1) < 1e-12,
    "vertical camera limits do not pretend the player turned away horizontally");
  assert.ok(Math.abs(godRayVisibility(
    source.ndcX,
    source.visibilityY,
    sun.y,
    source.facing,
    lightingProfile(2).godRayStrength,
    0,
  ) - (0.2 / 3)) < 1e-12, "off-screen noon carry is visible and strictly bounded");
});

test("screen-source projection preserves direct views and crosses the upper plane continuously", () => {
  const sun = godRaySunDirection(hour(12));
  const aimed = buildWorldCamera();
  aimed.position.set(0, 0, 0);
  aimed.lookAt(sun);
  aimed.updateMatrixWorld();
  const direct = godRayScreenSource(aimed, sun);
  assert.ok(Math.abs(direct.ndcX) < 1e-12 && Math.abs(direct.ndcY) < 1e-12);
  assert.ok(Math.abs(direct.visibilityY) < 1e-12);

  const below = godRayScreenSource(worldCameraAtPitch(THREE.MathUtils.degToRad(45)), sun);
  const above = godRayScreenSource(worldCameraAtPitch(THREE.MathUtils.degToRad(44)), sun);
  assert.ok(below.ndcY < 1, "the direct source remains inside immediately below the upper plane");
  assert.ok(Math.abs(above.ndcY - 1.24) < 1e-12,
    "only the shader coordinate is pinned after crossing the plane");
  const visible = (source, physicalSun = sun) => godRayVisibility(
    source.ndcX,
    source.visibilityY,
    physicalSun.y,
    source.facing,
    lightingProfile(2).godRayStrength,
    0,
  );
  assert.ok(Math.abs(visible(below) - visible(above)) < 0.03,
    "crossing the upper plane must not halve the contribution in one camera step");

  const angledYaw = 0.658407;
  const angledSun = godRaySunDirection(hour(11.6));
  const angledAbove = godRayScreenSource(
    worldCameraAtPitch(THREE.MathUtils.degToRad(52), angledYaw),
    angledSun,
  );
  const angledBelow = godRayScreenSource(
    worldCameraAtPitch(THREE.MathUtils.degToRad(52.05), angledYaw),
    angledSun,
  );
  assert.ok(Math.abs(angledAbove.ndcY - 1.24) < 1e-12 && angledBelow.ndcY < 1,
    "the angled fixture straddles the same upper plane");
  assert.ok(Math.abs(angledAbove.ndcX - angledBelow.ndcX) < 0.02,
    "a still-front physical X survives the upper-plane crossing");
  assert.ok(Math.abs(visible(angledAbove, angledSun) - visible(angledBelow, angledSun)) < 0.03,
    "nonzero yaw cannot turn the smooth upper fade into an on/off jump");
});

test("screen-source projection fails closed away from the sun and reuses caller scratch", () => {
  const camera = worldCameraAtPitch(CAMERA_DEFAULT_PITCH, Math.PI / 2);
  const noon = godRaySunDirection(hour(12));
  const target = { ndcX: 0, ndcY: 0, visibilityY: 0, facing: 0 };
  const projection = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const up = new THREE.Vector3();
  assert.equal(godRayScreenSource(camera, noon, target, projection, forward, up), target);
  assert.equal(godRayVisibility(
    target.ndcX, target.visibilityY, noon.y, target.facing, 0.2, 0,
  ), 0, "turning ninety degrees away removes the shafts");

  const midnight = godRaySunDirection(hour(0));
  const night = godRayScreenSource(camera, midnight, target, projection, forward, up);
  assert.equal(godRayVisibility(
    night.ndcX, night.visibilityY, midnight.y, night.facing, 0.2, 0,
  ), 0, "night remains exact zero");
  assert.equal(godRayVisibility(0, 0, 1, 1, 0.2, 1), 0, "storm remains exact zero");

  const flat = godRayScreenSource(
    camera, new THREE.Vector3(0, 1, 0), target, projection, forward, up,
  );
  assert.equal(godRayVisibility(
    flat.ndcX, flat.visibilityY, 1, flat.facing, 0.2, 0,
  ), 0, "a vertical vector has no invented solar azimuth");
  const invalid = godRayScreenSource(
    camera, new THREE.Vector3(Number.NaN, 0, 0), target, projection, forward, up,
  );
  assert.equal(godRayVisibility(
    invalid.ndcX, invalid.visibilityY, 1, invalid.facing, 0.2, 0,
  ), 0, "non-finite projection state fails closed before the composite");
});

test("the radial pass is fixed-cost, depth-aware and display-referred", () => {
  const passes = buildFullscreenGlowPasses();
  assert.equal(GOD_RAY_SAMPLES, 24);
  assert.match(passes.godRays.fragmentShader, /uniform sampler2D depth;/);
  assert.match(passes.godRays.fragmentShader,
    new RegExp(`for \\(int i = 0; i < ${GOD_RAY_SAMPLES}; i\\+\\+\\)`),
  "a compile-time loop avoids ANGLE dynamic indexing and a per-frame sample-count branch");
  assert.match(passes.godRays.fragmentShader, /step\(1\.0, texture2D\(depth, uv\)\.r\)/,
    "only clear sky emits; scene geometry occludes the source and march");
  assert.match(passes.godRays.fragmentShader, /transmittance \*= mix\(0\.72, 1\.0, sky\);/,
    "an occluder between the pixel and source compounds across the whole radial path");
  assert.match(passes.godRays.fragmentShader, /scattered \+= sky \* source \* decay \* transmittance;/);
  assert.match(passes.godRays.fragmentShader, /min\(scattered \* 0\.70, 1\.0\)/,
    "the off-screen source survives an eight-bit composite without raising its bounded peak");
  assert.match(passes.godRays.fragmentShader, /rayColour \* shaft/);
  assert.match(passes.composite.fragmentShader,
    /texture2D\(rays, vUV\)\.rgb \* rayStrength/);
  assert.equal(passes.godRays.uniforms.depth, passes.uniforms.depth);
  assert.equal(passes.composite.uniforms.rays, passes.uniforms.rays);
  for (const material of [passes.godRays, passes.composite]) {
    assert.equal(material.toneMapped, false);
    assert.equal(material.depthTest, false);
    assert.equal(material.depthWrite, false);
    assert.equal(material.fragmentShader.includes("colorspace_fragment"), false,
      "the captured frame is already display-referred; no second encode is allowed");
  }
});

test("three r185 resolves multisample depth only behind the target flag", async () => {
  const textures = await readFile(
    new URL(import.meta.resolve("three/src/renderers/webgl/WebGLTextures.js")), "utf8");
  assert.match(textures,
    /if \( renderTarget\.resolveDepthBuffer \) \{\s*if \( renderTarget\.depthBuffer \) mask \|= _gl\.DEPTH_BUFFER_BIT;/,
  "the sampled DepthTexture depends on the exact flag the shared target toggles around world draw");
  assert.match(textures,
    /_gl\.blitFramebuffer\( 0, 0, width, height, 0, 0, width, height, mask, _gl\.NEAREST \);/,
  "the multisample attachment is copied into the texture the radial shader samples");
});

test("the opt-in leaf shares capture with glow and pays depth only while active", async () => {
  const model = await readFile(new URL("../src/browser/ui/SettingsModel.ts", import.meta.url), "utf8");
  const settings = await readFile(new URL("../src/browser/ui/Settings.ts", import.meta.url), "utf8");
  const definition = settingDefinition("godRays");
  assert.ok(definition);
  assert.equal(definition.kind, "boolean");
  assert.equal(definition.fallback, false);
  assert.equal(defaultSettings().godRays, false);
  assert.match(model, /id: "godRays", label: "Солнечные лучи"/);
  assert.match(settings, /setGodRays\?\.\(settingBoolean\(values, "godRays"\)\)/);

  // 13.09 (09.12): OFF/OFF (and no cinematic post leaf) keeping the direct path, the depth texture and resolve only
  // while shafts are on, and blurB's reuse after the vertical blur are run in tests/fullscreen-glow.
  assert.equal(initializerOf(await rendererSource(), "#godRaysEnabled"), "false", "the leaf starts off"); // 13.09 (09.12, lane look)

  // Changing the depth topology invalidates an otherwise same-sized target.
  const Sync = await rendererHarness(["#syncFullscreenGlowTargets"], { glowChainSize });
  const sync = withInertFields(new Sync());
  const made = [];
  let shafts = false;
  Object.assign(sync, {
    fullscreenGlowEnabled: true, godRaysActive: () => shafts, cinematic: { active: false, needsDepth: false },
    canvas: { width: 640, height: 360 }, webGlContextGeneration: 1, glowTargets: undefined,
    disposeFullscreenGlowTargets: () => { sync.glowTargets = undefined; },
    createFullscreenGlowTargets: (size, godRays) => { const t = { ...size, godRays, contextGeneration: 1 }; made.push(t); return t; },
  });
  sync.syncFullscreenGlowTargets();
  shafts = true;
  sync.syncFullscreenGlowTargets();
  sync.syncFullscreenGlowTargets();
  assert.deepEqual(made.map((t) => t.godRays), [false, true], "the shafts rebuild the capture with depth, once");

  // Sky skips the depth resolve; the world and a rare overlay draw keep depth for the radial pass.
  const draw = await rendererMember("#drawFrame");
  assertGuard(draw, "glow.scene.resolveDepthBuffer = true", ["glow?.godRays"], "the resolve is switched on for shafts only");
  assertGuard(draw, "glow.scene.resolveDepthBuffer = false", ["glow?.godRays"], "and off again");
  assertOrder(draw, ["glow.scene.resolveDepthBuffer = true", "this.#renderer.render(this.#scene, this.#camera)",
    "this.#drawUnderwaterOverlay(now)", "glow.scene.resolveDepthBuffer = false"],
  "sky skips depth resolve; world and a rare overlay draw preserve depth before the radial pass");

  // No authored sky and underwater views stay free of synthetic shafts; the storm fade and the multiplier are the
  // visibility's last two factors.
  const asked = [];
  const passes = buildFullscreenGlowPasses();
  const Pass = await rendererHarness(["#prepareGodRays"], {
    godRayScreenSource: () => ({ ndcX: 0, ndcY: 0.5, visibilityY: 0.5, facing: 1 }),
    godRayVisibility: (...args) => { asked.push(args); return 0.7; },
  });
  const pass = Object.assign(withInertFields(new Pass()), {
    lightSample: {}, underwater: false, weatherFade: { storm: 0.25 }, godRayStrengthScale: 2, glowPasses: passes,
    visibleSun: () => new THREE.Vector3(0, 0.5, -1), worldLight: { wowDiffuse: { value: { r: 1, g: 0.5, b: 0.25 } } },
    godRaysActive: () => true, lightingProfile: { godRayStrength: 0.2 },
  });
  const depth = new THREE.DepthTexture(4, 4);
  const targets = { godRays: true, scene: { depthTexture: depth }, width: 4, height: 2 };
  assert.equal(pass.prepareGodRays(targets), 0.7);
  assert.deepEqual(asked[0].slice(-3), [0.2, 0.25, 2], "quality's strength, the storm fade, then the multiplier");
  assert.equal(passes.uniforms.depth.value, depth, "the radial pass samples the resolved depth");
  pass.lightSample = undefined;
  assert.equal(pass.prepareGodRays(targets), 0, "no authored sky, no shafts");
  pass.lightSample = {};
  pass.underwater = true;
  assert.equal(pass.prepareGodRays(targets), 0, "no shafts under water");
  pass.underwater = false;
  assert.equal(pass.prepareGodRays({ ...targets, godRays: false }), 0, "a capture without depth draws none");
  assert.equal(asked.length, 1, "none of the early outs reached the visibility");
});

test("depth samplers and the fourth material are released with the shared chain", async () => {
  assert.ok((await rendererMember("dispose")).includes("this.#glowPasses.godRays,"));
  const { h } = await shaftHarness();
  const passes = buildFullscreenGlowPasses();
  const disposed = [];
  const target = (name) => ({ dispose: () => disposed.push(name) });
  h.glowPasses = passes;
  h.glowTargets = { scene: target("scene"), blurA: target("blurA"), blurB: target("blurB") };
  passes.uniforms.depth.value = new THREE.DepthTexture(4, 4);
  passes.uniforms.rays.value = new THREE.Texture();
  passes.uniforms.rayStrength.value = 0.5;
  h.disposeFullscreenGlowTargets();
  assert.equal(passes.uniforms.depth.value, null);
  assert.equal(passes.uniforms.rays.value, null);
  assert.equal(passes.uniforms.rayStrength.value, 0);
  assert.deepEqual(disposed, ["scene", "blurA", "blurB"]);
  assert.equal(h.glowTargets, undefined);
});
