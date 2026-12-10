// P4/P4b — the classic 3.3.5 full-screen glow (ffxGlow).
//
// What is worth a test here is not the pass count. It is that the offscreen frame is the same
// frame the canvas would have held — P4b makes three grade and encode into the render target rather
// than putting the curve back afterwards — that the authored strength travels from
// `LightParams.Glow` to the uniform without being invented anywhere along the way, and that the
// leaf, not the data, decides which of the two pipelines a frame takes.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import * as THREE from "three";

import {
  GLOW_BLUR_SPREAD, GLOW_BRIGHT_HEADROOM, GLOW_BRIGHT_KNEE, GLOW_BRIGHT_KNEE_DISPLAY, GLOW_MAX_STRENGTH,
  buildFullscreenGlowPasses, glowAddStrength, glowChainSize,
} from "../dist/code/browser/render/WorldRenderer3D.js";
import { benchmarkMetadataSettings } from "../dist/code/browser/bench/BenchmarkMetadataSettings.js";
import { cinematicShaftStrength } from "../dist/code/browser/sky/CinematicShaftStrength.js";
import { TONE_SHOULDER_GLSL, toneShoulder } from "../dist/code/browser/lighting/LightingQuality.js";
import { resolveLighting } from "../dist/code/browser/lighting/LightClient.js";
import { assertOrder, readSource, rendererHarness, rendererMember, withInertFields } from "./source-pins.mjs";

/**
 * 13.09 (09.12, lane look; moved here by lane helpers, its only user): a stand-in for `THREE.WebGLRenderer` that records
 * each `render` as `[the quad's material, target]`: the order of a pass chain is then the list of what was drawn into
 * what. `quad` is the full-screen mesh whose material the chain re-dresses between draws.
 */
function recordingRenderer(quad, extra = {}) {
  const draws = [];
  const binds = [];
  let target = null;
  return Object.assign({
    draws,
    binds,
    setRenderTarget(next) { target = next; binds.push(next); },
    getRenderTarget() { return target; },
    render() { draws.push([quad.material, target]); },
  }, extra);
}

/** three's own encode, transcribed in `tests/tone-mapping.test.mjs` from the same chunk. */
const linearToSrgb = (c) => (c < 0.0031308 ? c * 12.92 : 1.055 * c ** 0.41666 - 0.055);

test("the authored strength is clamped to the range the artists actually used", () => {
  // Measured over this dataset's 850 LightParams rows: every Glow is in [0, 1]. The clamp therefore
  // cannot move a single shipped zone, and exists for a hand-edited table.
  assert.equal(GLOW_MAX_STRENGTH, 1);
  assert.equal(glowAddStrength(0), 0, "Ironforge and Dalaran author exactly no glow");
  assert.equal(glowAddStrength(0.3), 0.3, "Stormwind");
  assert.equal(glowAddStrength(0.65), 0.65, "Elwynn, and the global default Light row 1");
  assert.equal(glowAddStrength(1), 1, "Darnassus");

  // Absent is not zero by accident: a gateway older than P4 answers a light table with no glow at
  // all, and the browser has to read that as "no glow" rather than as NaN in a uniform.
  assert.equal(glowAddStrength(undefined), 0);
  assert.equal(glowAddStrength(Number.NaN), 0);
  // Infinity is a broken table too, not "as much glow as possible".
  assert.equal(glowAddStrength(Number.POSITIVE_INFINITY), 0);
  assert.equal(glowAddStrength(-2), 0);
  assert.equal(glowAddStrength(4), 1);
});

test("the bright-pass knee is the tone shoulder's own knee, not a chosen number", () => {
  // Below the knee the curve is exactly the identity; above it, it bends. That is what makes 0.9
  // the value at which this client declares a channel to be a white core, and the glow blooms
  // precisely what the shoulder is already compressing.
  assert.equal(GLOW_BRIGHT_KNEE, 0.9);
  assert.equal(toneShoulder(GLOW_BRIGHT_KNEE), GLOW_BRIGHT_KNEE);
  assert.equal(toneShoulder(GLOW_BRIGHT_KNEE - 0.1), GLOW_BRIGHT_KNEE - 0.1);
  assert.ok(toneShoulder(GLOW_BRIGHT_KNEE + 0.05) < GLOW_BRIGHT_KNEE + 0.05,
    "anything above the knee is compressed, which is what makes it the knee");
});

test("P4b: the knee is carried into display space rather than reused as if nothing moved", () => {
  // The buffer the bright pass samples holds screen values now, so the same 0.9 read there would
  // be a different pixel entirely — exactly the trap `tests/tone-mapping.test.mjs` names when it
  // shows the reference reading its own 0.9 as a screen value.
  assert.ok(Math.abs(GLOW_BRIGHT_KNEE_DISPLAY - linearToSrgb(toneShoulder(GLOW_BRIGHT_KNEE))) < 1e-12,
    "the display knee is the linear knee through the curve and then through three's own encode");
  assert.equal(GLOW_BRIGHT_KNEE_DISPLAY.toFixed(6), "0.954688");
  assert.equal(Math.round(GLOW_BRIGHT_KNEE_DISPLAY * 255), 243,
    "sRGB 243 — the same byte tone-mapping's own table calls the first level the shoulder reaches");

  // And the size of the mistake that was avoided, in the units the shader works in.
  const wouldHaveBloomedFrom = ((GLOW_BRIGHT_KNEE + 0.055) / 1.055) ** 2.4;
  assert.ok(Math.abs(wouldHaveBloomedFrom - 0.78741) < 1e-4,
    `reusing the linear knee would start the bloom at linear ${wouldHaveBloomedFrom}`);
  assert.ok(wouldHaveBloomedFrom < GLOW_BRIGHT_KNEE,
    "that is below the knee, where the curve is still the identity and nothing is over-bright");

  // The white core is a *narrow* band on screen, and that is what the normalisation answers: the
  // shoulder's asymptote is 1.0, so every linear value from the knee upwards is folded into these
  // twelve levels. Measured on a hard-edged quad: raw excess gave a 4-byte halo, this one 90.
  assert.ok(Math.abs(GLOW_BRIGHT_HEADROOM - (1 - GLOW_BRIGHT_KNEE_DISPLAY)) < 1e-12);
  assert.equal(GLOW_BRIGHT_HEADROOM.toFixed(6), "0.045312");
  assert.equal(Math.round(GLOW_BRIGHT_HEADROOM * 255), 12,
    "twelve of 255 levels hold everything the curve calls over-bright");
  // A pixel exactly at the knee contributes nothing; one at screen white contributes all of it.
  const contribution = (display) => Math.max(display - GLOW_BRIGHT_KNEE_DISPLAY, 0) / GLOW_BRIGHT_HEADROOM;
  assert.equal(contribution(GLOW_BRIGHT_KNEE_DISPLAY), 0);
  assert.ok(Math.abs(contribution(1) - 1) < 1e-12);
  assert.equal(contribution(0.5), 0, "and nothing under the knee moves at all, as in P4");
});

test("the chain's buffers halve without ever asking for a zero-sized target", () => {
  assert.deepEqual({ ...glowChainSize(1280, 720) },
    { width: 1280, height: 720, halfWidth: 640, halfHeight: 360 });
  // An odd dimension halves down, so the blur never samples past the frame it came from.
  assert.deepEqual({ ...glowChainSize(1281, 721) },
    { width: 1281, height: 721, halfWidth: 640, halfHeight: 360 });
  // One pixel would halve to zero, and a zero-sized render target is one the driver refuses.
  assert.deepEqual({ ...glowChainSize(1, 1) },
    { width: 1, height: 1, halfWidth: 1, halfHeight: 1 });
  // A fractional drawing buffer floors the way `setSize` does.
  assert.deepEqual({ ...glowChainSize(1279.6, 719.2) },
    { width: 1279, height: 719, halfWidth: 639, halfHeight: 359 });
  for (const bad of [[0, 720], [1280, 0], [-4, 4], [Number.NaN, 8], [8, Number.POSITIVE_INFINITY]]) {
    assert.equal(glowChainSize(bad[0], bad[1]), undefined, `expected no chain for ${bad.join("x")}`);
  }
});

test("P4b: the composite only adds, because nothing was taken away to put back", () => {
  const passes = buildFullscreenGlowPasses();

  // P4 put the curve and the encode back here by hand, and paid for it: blending moved into linear
  // space and an additive card came out `208,201,251` where the direct path drew `255,255,255`.
  // P4b makes the render target display-referred instead, so re-applying either would be a second
  // grade on an already-graded frame.
  assert.equal(passes.composite.fragmentShader.includes(TONE_SHOULDER_GLSL), false,
    "the shoulder has already run, per material, on its way into the buffer");
  assert.equal(passes.composite.fragmentShader.includes("CustomToneMapping"), false);
  assert.equal(passes.composite.fragmentShader.includes("colorspace_fragment"), false,
    "the sRGB encode has already run too; a second one would gamma the frame twice");
  assert.equal(passes.composite.fragmentShader.includes("toneMappingExposure"), false,
    "no curve here means no exposure to declare for three to write");
  assert.match(passes.composite.fragmentShader,
    /texture2D\(source, vUV\)\.rgb\s*\+ texture2D\(glow, vUV\)\.rgb \* strength/,
    "the authored glow remains a display-space add");
  assert.match(passes.composite.fragmentShader,
    /\+ texture2D\(rays, vUV\)\.rgb \* rayStrength/,
    "the optional shafts share the same already-encoded additive composite");

  // Nothing in the chain may be tone mapped or re-encoded by three on the way to the canvas.
  for (const [name, material] of Object.entries({
    extract: passes.extract, blur: passes.blur, godRays: passes.godRays, composite: passes.composite,
  })) {
    assert.equal(material.toneMapped, false, `${name} must not let three apply the curve as well`);
    assert.equal(material.depthTest, false, `${name} tests no depth`);
    assert.equal(material.depthWrite, false, `${name} writes no depth`);
    assert.equal(material.transparent, false, `${name} covers every pixel it is drawn over`);
    assert.equal(material.fragmentShader.includes("colorspace_fragment"), false,
      `${name} writes the bytes it computed`);
  }

  // The bright pass is the difference between a glow and a veil: without it, Darnassus's authored
  // 1.0 would add the whole blurred frame back and double the picture. It reads the display knee,
  // because what it samples is display-referred.
  assert.match(passes.extract.fragmentShader,
    new RegExp(`max\\(colour - ${GLOW_BRIGHT_KNEE_DISPLAY.toFixed(6)}, 0\\.0\\) / ${GLOW_BRIGHT_HEADROOM.toFixed(6)}`),
    "the extract pass subtracts the display knee rather than scaling the whole frame");
  assert.equal(passes.extract.fragmentShader.includes(GLOW_BRIGHT_KNEE.toFixed(4)), false,
    "and never the linear one, which in this buffer would be a different pixel");

  // One geometry, four materials, one scene: the quad is re-dressed between passes.
  assert.equal(passes.quad.geometry.getAttribute("position").count, 3, "one full-screen triangle");
  assert.equal(passes.quad.frustumCulled, false, "the triangle reaches outside the ortho box");
  assert.equal(passes.scene.children.length, 1);
  assert.equal(passes.extract.uniforms.source, passes.blur.uniforms.source,
    "the passes share one source slot, which the chain rebinds before each draw");
  assert.equal(passes.godRays.uniforms.depth, passes.uniforms.depth,
    "the radial pass samples the resolved scene depth rather than a copied colour mask");
});

test("P4b: three 0.185.1 still treats a flagged render target as the canvas — the tripwire", async () => {
  // The whole slice rests on one internal flag, so it is asserted against the real three in
  // node_modules rather than against a quotation of it. A version that renames or drops either
  // expression fails here, loudly, instead of quietly handing the world back linear and un-curved
  // with no composite left to correct it. Precedent: `tests/tone-mapping.test.mjs`.
  const programs = await readFile(new URL(import.meta.resolve("three/src/renderers/webgl/WebGLPrograms.js")), "utf8");
  assert.match(programs, /if \( material\.toneMapped \)\s*\{\s*if \( currentRenderTarget === null \|\| currentRenderTarget\.isXRRenderTarget === true \)/,
    "the custom shoulder still compiles into a pass drawn into a flagged target");
  assert.match(programs, /outputColorSpace: \( currentRenderTarget === null \) \? renderer\.outputColorSpace : \( currentRenderTarget\.isXRRenderTarget === true \? currentRenderTarget\.texture\.colorSpace : ColorManagement\.workingColorSpace \),/,
    "and the sRGB encode still follows the flagged target's own texture colour space");

  // The other half: an sRGB byte target would otherwise be allocated SRGB8_ALPHA8 and the hardware
  // would encode a second time on store. `internalFormat` is the documented way out, and it is
  // honoured ahead of everything else.
  const textures = await readFile(new URL(import.meta.resolve("three/src/renderers/webgl/WebGLTextures.js")), "utf8");
  assert.match(textures, /function getInternalFormat\( internalFormatName, glFormat, glType, normalized, colorSpace, forceLinearTransfer = false \) \{\s*if \( internalFormatName !== null \) \{\s*if \( _gl\[ internalFormatName \] !== undefined \) return _gl\[ internalFormatName \];/,
    "an explicit internal format still wins over the colour-space inference");
  assert.match(textures, /if \( glType === _gl\.UNSIGNED_BYTE \) internalFormat = \( transfer === SRGBTransfer \) \? _gl\.SRGB8_ALPHA8 : _gl\.RGBA8;/,
    "which is what it is winning over, and why the option is not decoration");

  // And the flag survives being set on the object three hands back, in this three.
  const probe = new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.UnsignedByteType,
    colorSpace: THREE.SRGBColorSpace,
    internalFormat: "RGBA8",
  });
  probe.isXRRenderTarget = true;
  assert.equal(probe.isXRRenderTarget, true, "the flag sticks; the renderer asserts this too");
  assert.equal(probe.texture.colorSpace, THREE.SRGBColorSpace,
    "colorSpace is a RenderTarget option and reaches the texture the program reads it from");
  assert.equal(probe.texture.internalFormat, "RGBA8");
  assert.equal(probe.texture.type, THREE.UnsignedByteType);
  probe.dispose();
});

// 13.09 (09.12, lane look): the allocator, the entry, the composite, the sync and the setters below run their own
// text (`rendererHarness`, tests/source-pins.mjs) on a recording renderer; only the visit and the two releases are
// still pinned as calls inside their members.
const createTargets = async (capabilities = { maxSamples: 8 }, dependencies = {}) => {
  const Harness = await rendererHarness(["#createFullscreenGlowTargets"], dependencies);
  const h = withInertFields(new Harness());
  h.renderer = { capabilities };
  h.webGlContextGeneration = 7;
  return (godRays) => h.createFullscreenGlowTargets(glowChainSize(1280, 720), godRays);
};

test("P4b: the scene target is display-referred and every buffer is eight-bit", async () => {
  const create = await createTargets();
  const glow = create(false);
  const shafts = create(true);
  for (const targets of [glow, shafts]) {
    // The flagged target's texture colour space is what three encodes the world into, and RGBA8 makes the hardware
    // store the bytes the shader wrote instead of encoding them again.
    assert.equal(targets.scene.texture.colorSpace, THREE.SRGBColorSpace);
    assert.equal(targets.scene.texture.internalFormat, "RGBA8");
    assert.equal(targets.scene.isXRRenderTarget, true, "the flag three's programs read the canvas path from");
    // Eight bits everywhere: display-referred eight bits is the canvas's own precision.
    for (const target of [targets.scene, targets.blurA, targets.blurB]) {
      assert.equal(target.texture.type, THREE.UnsignedByteType, "no half-float intermediate is left");
    }
    // The halves hold raw display-space excess written by shaders with no colorspace chunk: neither sRGB nor RGBA8.
    for (const target of [targets.blurA, targets.blurB]) {
      assert.notEqual(target.texture.colorSpace, THREE.SRGBColorSpace);
      assert.equal(target.texture.internalFormat, null);
      assert.equal(target.depthBuffer, false);
    }
    assert.deepEqual([targets.width, targets.height, targets.blurA.width, targets.blurA.height], [1280, 720, 640, 360]);
    assert.equal(targets.contextGeneration, 7, "the targets remember the context they were made for");
    // Multisampling stays P4's: four, clamped to what the driver gives.
    assert.equal(targets.samples, 4);
    assert.equal(targets.scene.samples, 4);
  }
  // Depth resolution is absent for glow alone and paid only by the depth-aware shafts.
  assert.equal(glow.scene.depthTexture, null);
  assert.equal(glow.scene.resolveDepthBuffer, false);
  assert.ok(shafts.scene.depthTexture instanceof THREE.DepthTexture);
  assert.equal(shafts.scene.depthTexture.type, THREE.UnsignedIntType);
  assert.deepEqual([shafts.scene.depthTexture.image.width, shafts.scene.depthTexture.image.height], [1280, 720]);
  assert.equal(shafts.scene.resolveDepthBuffer, true);
  assert.equal((await createTargets({ maxSamples: 2 }))(false).samples, 2, "a driver with two samples gets two");
  assert.equal((await createTargets({ get maxSamples() { throw new Error("lost"); } }))(false).samples, 0,
    "a context that cannot answer gets the single-sample chain");

  // A three that refuses the flag gets no chain rather than a wrong one, and nothing it made is left behind.
  const disposed = [];
  class RefusingTarget extends THREE.WebGLRenderTarget {
    get isXRRenderTarget() { return false; }
    set isXRRenderTarget(_value) {}
    dispose() { disposed.push(this); super.dispose(); }
  }
  const refusing = await createTargets({ maxSamples: 8 }, { THREE: { ...THREE, WebGLRenderTarget: RefusingTarget } });
  assert.equal(refusing(true), undefined);
  assert.equal(disposed.length, 1, "the scene target made before the check is released");
});

const glowPassesHarness = async () => {
  const Harness = await rendererHarness(["#beginFullscreenGlow", "#composeFullscreenGlow", "setFullscreenGlow"], {
    GLOW_BLUR_SPREAD, GOD_RAY_FULL_STRENGTH: 1, cinematicShaftStrength,
  });
  const h = withInertFields(new Harness());
  const passes = buildFullscreenGlowPasses();
  const half = (name) => ({ name, texture: { name: `${name}-texture` } });
  const targets = {
    scene: { name: "scene", texture: { name: "scene-texture" }, depthTexture: null },
    blurA: half("blurA"), blurB: half("blurB"), width: 1280, height: 720, halfWidth: 640, halfHeight: 360, godRays: false,
  };
  Object.assign(h, {
    glowPasses: passes, glowTargets: targets, renderer: recordingRenderer(passes.quad),
    fullscreenGlowEnabled: true, glowStrength: 0.3, cinematic: { active: false }, lightPools: { count: 0 },
    lateGlows: false, underwater: false, godRaysActive: () => false, prepareGodRays: () => 0,
  });
  return { h, passes, targets };
};

test("the post-process leaves decide the path, and OFF/OFF releases the buffers", async () => {
  // Binary on purpose. A zone that authors no glow still pays the chain while the leaf is on:
  // dropping to the direct path whenever the strength rounds to zero would swap the whole colour
  // pipeline as the player walks into Ironforge.
  const { h, passes, targets } = await glowPassesHarness();
  h.fullscreenGlowEnabled = false;
  assert.equal(h.beginFullscreenGlow(), undefined, "every post leaf off is the direct path");
  assert.deepEqual(h.renderer.binds, [], "no render target is bound at all on the direct path");
  for (const [leaf, set] of [["glow", () => { h.fullscreenGlowEnabled = true; }],
    ["shafts", () => { h.godRaysActive = () => true; }], ["cinematic", () => { h.cinematic = { active: true }; }]]) {
    h.fullscreenGlowEnabled = false;
    h.godRaysActive = () => false;
    h.cinematic = { active: false };
    h.glowStrength = 0;
    set();
    h.renderer.binds.length = 0;
    assert.equal(h.beginFullscreenGlow(), targets, `${leaf} alone takes the chain, even where the zone authors no glow`);
    assert.deepEqual(h.renderer.binds, [targets.scene], `${leaf}: the frame is pointed at the capture`);
  }
  h.glowTargets = undefined;
  h.renderer.binds.length = 0;
  assert.equal(h.beginFullscreenGlow(), undefined, "a frame with no buffers is drawn the direct way");
  assert.deepEqual(h.renderer.binds, []);

  // Turning glow off gives the video memory back unless the shafts still own the shared capture.
  const calls = [];
  h.disposeFullscreenGlowTargets = () => calls.push("dispose");
  h.syncFullscreenGlowTargets = () => calls.push("sync");
  h.cinematic = { active: false };
  h.godRaysActive = () => false;
  h.fullscreenGlowEnabled = true;
  h.setFullscreenGlow(false);
  h.setFullscreenGlow(false);
  h.setFullscreenGlow(true);
  h.godRaysActive = () => true;
  h.setFullscreenGlow(false);
  assert.deepEqual(calls, ["dispose", "sync", "sync"], "off releases, a repeat does nothing, shafts keep the capture");

  // Glow keeps its three submissions in the one order that works; the optional radial pass then reuses blurB after
  // the vertical result is safe in blurA, before the one final composite. A direct frame never reaches a pass.
  const chain = await glowPassesHarness();
  chain.h.composeFullscreenGlow(undefined);
  assert.deepEqual(chain.h.renderer.draws, []);
  chain.h.godRaysActive = () => true;
  chain.h.prepareGodRays = () => 0.4;
  const directions = [];
  const direction = chain.passes.uniforms.direction.value;
  const set = direction.set.bind(direction);
  direction.set = (x, y) => { directions.push([x, y]); return set(x, y); };
  chain.h.composeFullscreenGlow(chain.targets);
  const t = chain.targets;
  assert.deepEqual(chain.h.renderer.draws, [
    [chain.passes.extract, t.blurA],
    [chain.passes.blur, t.blurB],
    [chain.passes.blur, t.blurA],
    [chain.passes.godRays, t.blurB],
    [chain.passes.composite, null],
  ], "bright pass, two blurs, the radial pass and one composite onto the canvas");
  assert.deepEqual(directions, [[GLOW_BLUR_SPREAD / 640, 0], [0, GLOW_BLUR_SPREAD / 360]], "horizontal, then vertical");
  const u = chain.passes.uniforms;
  assert.equal(u.strength.value, 0.3, "the authored strength only sets the add");
  assert.equal(u.glow.value, t.blurA.texture);
  assert.equal(u.rays.value, t.blurB.texture);
  assert.equal(u.rayStrength.value, 0.4);
  assert.equal(u.source.value, t.scene.texture);

  // Glow off with shafts on: no bright pass, the composite adds no glow.
  const rays = await glowPassesHarness();
  rays.h.fullscreenGlowEnabled = false;
  rays.h.prepareGodRays = () => 0.4;
  rays.h.composeFullscreenGlow(rays.targets);
  assert.deepEqual(rays.h.renderer.draws.map(([material]) => material),
    [rays.passes.godRays, rays.passes.composite]);
  assert.equal(rays.passes.uniforms.strength.value, 0);
});

test("under the cinematic chain the classic radial pass is skipped and CinematicPost composes the frame", async () => {
  // 13.09 (09.12): was three text pins in cinematic-post.test.mjs (the `rayStrength` ternary, `shafts:
  // cinematicShafts,`, the depth handed over under `if (this.#cinematic.active)`).
  const { h, passes, targets } = await glowPassesHarness();
  const frames = [];
  let asked = 0;
  h.cinematic = { active: true, render: (_renderer, frame) => frames.push(frame) };
  h.godRaysActive = () => true;
  h.prepareGodRays = () => { asked++; return 0.4; };
  h.lightSample = {};
  h.lightingProfile = { godRayStrength: 0.6 };
  h.godRayStrengthScale = 1;
  h.atmosphere = undefined;
  targets.godRays = true;
  targets.scene.depthTexture = new THREE.DepthTexture(4, 4);
  const real = h;
  real.composeFullscreenGlow(targets);
  assert.equal(asked, 0, "the classic radial pass is not prepared");
  assert.deepEqual(real.renderer.draws.map(([material]) => material), [passes.extract, passes.blur, passes.blur],
    "only the glow's own passes; no radial pass and no classic composite");
  assert.equal(frames.length, 1);
  assert.equal(frames[0].rayStrength, 0);
  assert.equal(frames[0].shafts, cinematicShaftStrength(0.6, 1, 1, 1), "the march gets the quality's shaft share");
  assert.equal(frames[0].depth, targets.scene.depthTexture, "and the resolved depth");
  assert.equal(frames[0].glowStrength, 0.3);
  real.underwater = true;
  real.composeFullscreenGlow(targets);
  assert.equal(frames[1].depth, null, "no depth and no shafts under water");
  assert.equal(frames[1].shafts, 0);
});

test("every buffer the chain owns is visited, resized and released", async () => {
  const visit = await rendererMember("visitRetainedResources");
  assert.ok(visit.includes("this.#glowPasses.scene.traverse(visit)"), "the fourth live scene is traversed beside the other three");
  assertOrder(visit, ["[glow.scene, glow.blurA, glow.blurB]", "visitor.referenceGpuRenderTarget(this, target)"],
    "all three render targets are registered, by the shadow map's precedent");

  // The drawing buffer is not the only thing that invalidates them: a lost and restored context leaves every
  // dimension exactly where it was and every GL object behind them gone. The chain is sized in drawing-buffer pixels.
  const Harness = await rendererHarness(["#syncFullscreenGlowTargets", "setRenderScale", "#resize"], { glowChainSize });
  const h = withInertFields(new Harness());
  const made = [];
  let released = 0;
  Object.assign(h, {
    fullscreenGlowEnabled: true, godRaysActive: () => false, cinematic: { active: false, needsDepth: false },
    canvas: { width: 1000, height: 500 }, webGlContextGeneration: 1, glowTargets: undefined,
    createFullscreenGlowTargets: (size, godRays) => { const t = { ...size, godRays, contextGeneration: h.webGlContextGeneration }; made.push(t); return t; },
    disposeFullscreenGlowTargets: () => { released++; h.glowTargets = undefined; },
  });
  h.syncFullscreenGlowTargets();
  h.syncFullscreenGlowTargets();
  assert.equal(made.length, 1, "an unchanged frame keeps its buffers");
  assert.deepEqual([made[0].width, made[0].height], [1000, 500]);
  h.webGlContextGeneration = 2;
  h.syncFullscreenGlowTargets();
  assert.equal(made.length, 2, "a restored context rebuilds at the same size");
  h.canvas = { width: 800, height: 500 };
  h.syncFullscreenGlowTargets();
  assert.equal(made.length, 3);
  h.fullscreenGlowEnabled = false;
  const before = released;
  h.syncFullscreenGlowTargets();
  assert.equal(released, before + 1, "no leaf on: released");
  assert.equal(h.glowTargets, undefined);

  // The sync runs outside the resize branch (or a restored context would never rebuild), and `setRenderScale` reaches
  // it when the ratio it is handed is the one it already holds — the ordinary settings apply.
  let synced = 0;
  const sizes = [];
  h.syncFullscreenGlowTargets = () => synced++;
  h.renderer = { getPixelRatio: () => 1, setPixelRatio() {}, setSize: (...args) => sizes.push(args) };
  h.host = { devicePixelRatio: () => 1, canvasCssSize: () => ({ width: 1000, height: 500 }) };
  h.canvasCssSize = () => ({ width: 1000, height: 500 });
  h.camera = { updateProjectionMatrix() {} };
  h.canvas = { width: 1000, height: 500 };
  h.resize();
  h.setRenderScale(1);
  assert.deepEqual(sizes, [], "nothing changed size");
  assert.equal(synced, 2, "both still reach the sync");

  for (const name of ["clearWorldResources", "dispose"]) {
    assert.ok((await rendererMember(name)).includes("this.#disposeFullscreenGlowTargets()"), `${name} releases the chain's buffers`);
  }
  const dispose = await rendererMember("dispose");
  for (const pass of ["extract", "blur", "composite"]) {
    assert.ok(dispose.includes(`this.#glowPasses.${pass},`), `dispose releases the ${pass} pass material by name`);
  }
});

test("LightParams.Glow reaches the browser through the gateway extractor", async (t) => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { loadLightMetadata } = await import("../dist/code/gateway/LightMetadata.js");

  const directory = await mkdtemp(join(tmpdir(), "webclient-glow-"));
  t.after(() => rm(directory, { recursive: true, force: true }));

  const dbc = (fields, rows) => {
    const result = new Uint8Array(20 + rows.length * fields * 4 + 1);
    result.set(new TextEncoder().encode("WDBC"));
    const view = new DataView(result.buffer);
    view.setUint32(4, rows.length, true);
    view.setUint32(8, fields, true);
    view.setUint32(12, fields * 4, true);
    view.setUint32(16, 1, true);
    for (let row = 0; row < rows.length; row++) {
      for (let field = 0; field < fields; field++) {
        const value = rows[row][field] ?? 0;
        const at = 20 + (row * fields + field) * 4;
        if (typeof value === "object") view.setFloat32(at, value.f, true);
        else view.setInt32(at, value, true);
      }
    }
    return result;
  };

  // One map default naming parameter set 1 and one volume naming set 2.
  const stored = (yards) => ({ f: yards * 36 });
  const ZEROPOINT = 32 * 533.3333333333334;
  await writeFile(join(directory, "Light.dbc"), dbc(15, [
    [1, 0, 0, 0, 0, 0, 0, 1],
    [2, 0, stored(ZEROPOINT - 250), stored(80), stored(ZEROPOINT + 9000), stored(100), stored(200), 2],
  ]));
  // Field 4 is Glow. 0.65 is what the real Light row 1 resolves to (LightParams 12) and 0.30 is
  // Stormwind's own (LightParams 79); the third row proves a NaN cannot reach a uniform.
  await writeFile(join(directory, "LightParams.dbc"), dbc(9, [
    [1, 0, 0, 0, { f: 0.65 }],
    [2, 0, 0, 0, { f: 0.3 }],
    [3, 0, 0, 0, { f: Number.NaN }],
  ]));
  const bandRow = (id) => {
    const row = new Array(34).fill(0);
    row[0] = id;
    row[1] = 1;
    return row;
  };
  const ints = [];
  for (let id = 1; id <= 36; id++) ints.push(bandRow(id));
  await writeFile(join(directory, "LightIntBand.dbc"), dbc(34, ints));
  const floats = [];
  for (let id = 1; id <= 12; id++) floats.push(bandRow(id));
  await writeFile(join(directory, "LightFloatBand.dbc"), dbc(34, floats));

  const azeroth = (await loadLightMetadata(directory)).get(0);
  assert.ok(Math.abs(azeroth.params[1].glow - 0.65) < 1e-6,
    `expected the map default to carry 0.65, got ${azeroth.params[1].glow}`);
  assert.ok(Math.abs(azeroth.params[2].glow - 0.3) < 1e-6,
    `expected the volume to carry 0.30, got ${azeroth.params[2].glow}`);
});

test("the glow blends across a volume edge instead of stepping at it", () => {
  // The same slot/time logic as the four water alphas: not a band, one number per parameter set,
  // blended by the volume's own falloff weight. A step here would pop the whole screen as the
  // player walks out of Stormwind's 0.30 into Elwynn's 0.65.
  const channels = ["diffuse", "ambient", "skyTop", "skyUpper", "skyMiddle", "skyLower",
    "skyHorizon", "fog", "oceanClose", "oceanFar", "riverClose", "riverFar"];
  const set = (glow) => {
    const colours = {};
    for (const channel of channels) colours[channel] = { times: [0], values: [0x808080] };
    return {
      colours,
      fogEnd: { times: [0], values: [500] },
      fogScale: { times: [0], values: [0.25] },
      waterShallowAlpha: 0.5, waterDeepAlpha: 1, oceanShallowAlpha: 0.5, oceanDeepAlpha: 1,
      ...(glow === undefined ? {} : { glow }),
    };
  };
  const entry = {
    fallback: 1,
    fallbackLightId: 1,
    params: { 1: set(0.65), 2: set(0.3) },
    volumes: [{ id: 7, x: 100, y: 0, z: 0, innerRadius: 10, outerRadius: 50, params: 2 }],
    lights: {},
  };
  assert.equal(resolveLighting(entry, 0, 0, 720).glow, 0.65, "outside every volume, the map default");
  assert.equal(resolveLighting(entry, 100, 0, 720).glow, 0.3, "inside the inner radius, the volume");
  // Exactly half way along the falloff the smoothstep weight is 0.5, so the strength is too.
  const middle = resolveLighting(entry, 130, 0, 720).glow;
  assert.ok(Math.abs(middle - (0.65 + (0.3 - 0.65) * 0.5)) < 1e-9,
    `expected the midpoint of 0.65 and 0.30, got ${middle}`);
  assert.ok(middle < 0.65 && middle > 0.3, "and it is genuinely between the two");

  // A gateway older than P4 sends no glow at all. That has to read as no glow rather than as NaN
  // in a uniform — the same tolerance the browser gave the character-creation route.
  const old = {
    ...entry,
    params: { 1: set(undefined), 2: set(undefined) },
  };
  assert.equal(resolveLighting(old, 0, 0, 720).glow, 0);
  assert.equal(resolveLighting(old, 130, 0, 720).glow, 0);
});

test("the reversibility checklist is wired end to end", async () => {
  const read = (path) => readSource(`browser/${path}`);
  const [model, settings, host, console_] = await Promise.all([
    read("ui/SettingsModel.ts"), read("ui/Settings.ts"),
    read("bench/LiveFormalRenderBenchmarkHost.ts"), read("bench/FormalRenderBenchmarkConsole.ts"),
  ]);

  assert.match(model, /id: "fullscreenGlow", label: "Полноэкранное свечение", group: "Эффекты", kind: "boolean", fallback: true,/,
    "the leaf exists and is ON by default — the owner asked for the WoW look");
  assert.match(settings, /setFullscreenGlow\?\.\(settingBoolean\(values, "fullscreenGlow"\)\)/,
    "the account's value is pushed into the renderer like every other graphics leaf");
  const Readback = await rendererHarness(["benchmarkGraphicsConfiguration"]);
  const readback = withInertFields(new Readback());
  readback.lightingProfile = { quality: 1 };
  for (const applied of [true, false]) {
    readback.fullscreenGlowEnabled = applied;
    assert.equal(readback.benchmarkGraphicsConfiguration.fullscreenGlow, applied, "the renderer reads its own applied value back");
  }

  assert.match(host, /"setUnderwaterOverlay", "setFullscreenGlow",/,
    "the setter is an intercepted mutator, so an external call is drift and not a surprise");
  assert.match(host, /"setFullscreenGlow", \(\) => setFullscreenGlow\.call\(renderer, user\.fullscreenGlow\)/,
    "releasing the lease restores the account's value");
  assert.match(host, /fullscreenGlow: optionalBooleanSetting\(configuration, "fullscreenGlow"\)/,
    "a run measures the chain only where its own variant asked for it");
  assert.match(host, /setFullscreenGlow: "fullscreenGlow",/, "drift is reported by leaf name");
  assert.match(host, /fullscreenGlow: \(actual as unknown as Record<string, unknown>\)\.fullscreenGlow === true,/,
    "an absent readback reads as OFF, the same tolerance the experimental leaves get");
  assert.match(host, /fullscreenGlow: settingsModel!\.settingBoolean\(values, "fullscreenGlow"\)/);

  assert.match(console_, /base\.fullscreenGlow = false;/,
    "formal variants compare one pipeline against itself");
  // 09.12: the page's metadata merge is BenchmarkMetadataSettings.ts; the rule is checked on its answer.
  assert.equal(benchmarkMetadataSettings({ fullscreenGlow: true }, { fullscreenGlow: false }).fullscreenGlow, false,
    "the run's metadata records what the renderer did, not what was asked of it");
  assert.equal(benchmarkMetadataSettings({ fullscreenGlow: true }, undefined).fullscreenGlow, true,
    "with no readback the request stands");
});
