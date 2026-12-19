// 19.12 (12.16): pure edits of shader text are remembered (`render/ShaderTextMemo.ts`). The table must answer exactly as
// the edit does — keyed by every argument — and the four hooks that use it must hand three the text their pure edit gives.
import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import {
  SHADER_TEXT_MEMO_LIMIT, memoShaderEdit, resetShaderTextMemo, shaderTextMemoStats,
} from "../dist/code/browser/render/ShaderTextMemo.js";
import {
  applyHorizonAerialFog, applyWorldLight, createWorldLightUniforms, worldAerialFogTexts, worldLightFragment,
} from "../dist/code/browser/lighting/WorldLighting.js";
import { injectReliefShape, injectReliefSun, reliefChunks, reliefShapeTexts, reliefSunText } from "../dist/code/browser/relief/ReliefShader.js";
import { WMO_RELIEF_LOOK } from "../dist/code/browser/relief/WmoReliefShader.js";
import { M2_RELIEF_LOOK } from "../dist/code/browser/relief/M2Relief.js";
import { doodadFadeFragment, doodadFadeMaterial, doodadFadeVertex } from "../dist/code/browser/wmo/DoodadFadeInstances.js";
import { setTerrainWetness, terrainWetnessTexts } from "../dist/code/browser/sky/WetSurfaces.js";

test("a remembered edit answers as the edit does, keyed by every argument", () => {
  resetShaderTextMemo();
  let calls = 0;
  const edit = (text, kind, count, flag) => { calls++; return `${text}|${kind}|${count}|${flag}`; };
  const remembered = memoShaderEdit(4, edit);
  const texts = ["void main() {}", "void main() { }", ""];
  const kinds = ["surface", "terrain"];
  const counts = [0, 1, -1, 1.5];
  const flags = [false, true];
  for (let pass = 0; pass < 3; pass++) {
    for (const text of texts) for (const kind of kinds) for (const count of counts) for (const flag of flags) {
      // A string equal in content and built anew is the same key: the links of a chain hand on equal text.
      const fresh = [...text].join("");
      assert.equal(remembered(fresh, kind, count, flag), `${text}|${kind}|${count}|${flag}`);
    }
    assert.equal(calls, texts.length * kinds.length * counts.length * flags.length, `pass ${pass}: each combination edited once`);
  }
  // A number and the text of that number are different arguments.
  assert.equal(remembered("x", "surface", 1, true), "x|surface|1|true");
  assert.equal(remembered("x", "surface", "1", true), "x|surface|1|true");
  assert.equal(calls, 48 + 2);
  const stats = shaderTextMemoStats();
  assert.equal(stats.results, 50);
  assert.equal(stats.misses, 50);
  assert.equal(stats.hits, 96);
  assert.equal(stats.clears, 0);
  assert.throws(() => remembered("x", "surface", 1), /4 arguments was called with 3/);
  assert.throws(() => memoShaderEdit(0, () => ""), /at least one argument/);
});

test("answers that are null, objects or errors", () => {
  resetShaderTextMemo();
  let calls = 0;
  const remembered = memoShaderEdit(2, (vertex, fragment) => {
    calls++;
    if (fragment === "throw") throw new Error("no marker");
    return fragment === "none" ? null : { vertex: `${vertex}!`, fragment: `${fragment}!` };
  });
  assert.equal(remembered("v", "none"), null);
  assert.equal(remembered("v", "none"), null);
  assert.equal(calls, 1, "a null answer is remembered");
  const first = remembered("v", "f");
  assert.deepEqual(first, { vertex: "v!", fragment: "f!" });
  assert.equal(remembered("v", "f"), first, "the same object is handed out");
  assert.ok(Object.isFrozen(first), "which no caller can write");
  assert.equal(calls, 2);
  assert.throws(() => remembered("v", "throw"), /no marker/);
  assert.throws(() => remembered("v", "throw"), /no marker/);
  assert.equal(calls, 4, "a call that throws is made again");
});

test("at the limit every table is emptied, and the answers stay the edit's", () => {
  resetShaderTextMemo(1000);
  let calls = 0;
  const double = memoShaderEdit(1, (text) => { calls++; return text + text; });
  const other = memoShaderEdit(1, (text) => `${text}.`);
  const text = "x".repeat(300); // 300 as a key and 600 as an answer: the second different text passes 1000
  assert.equal(double(text), text + text);
  assert.equal(other("a"), "a.");
  assert.equal(shaderTextMemoStats().units, 900 + 3);
  assert.equal(shaderTextMemoStats().clears, 0);
  assert.equal(double(`y${text}`), `y${text}y${text}`);
  assert.deepEqual({ ...shaderTextMemoStats(), hits: 0, misses: 0 }, { results: 0, units: 0, hits: 0, misses: 0, clears: 1 });
  assert.equal(double(text), text + text);
  assert.equal(calls, 3, "edited again after the tables were emptied");
  assert.equal(double(text), text + text);
  assert.equal(calls, 3);
  resetShaderTextMemo();
  assert.ok(SHADER_TEXT_MEMO_LIMIT >= 8 * 1024 * 1024);
});

const LIBS = { standard: THREE.MeshStandardMaterial, lambert: THREE.MeshLambertMaterial };
const source = (lib) => ({ vertexShader: THREE.ShaderLib[lib].vertexShader, fragmentShader: THREE.ShaderLib[lib].fragmentShader, uniforms: {} });

/** Runs `compile` twice: the second run must be answered from the table alone, with the same text. */
function twice(compile) {
  const first = compile();
  const misses = shaderTextMemoStats().misses, hits = shaderTextMemoStats().hits;
  const second = compile();
  assert.deepEqual(second, first);
  assert.equal(shaderTextMemoStats().misses, misses, "nothing edited again");
  assert.ok(shaderTextMemoStats().hits > hits, "answered from the table");
  return first;
}

test("the world light's hook hands on its pure edit's text for every kind, blended or not", () => {
  resetShaderTextMemo();
  const uniforms = createWorldLightUniforms();
  const seen = new Set();
  for (const lib of ["standard", "lambert"]) for (const kind of ["surface", "terrain", "foliage"]) for (const transparent of [false, true]) {
    const text = twice(() => {
      const material = new LIBS[lib]();
      material.transparent = transparent;
      applyWorldLight(material, uniforms, kind);
      const shader = source(lib);
      material.onBeforeCompile(shader, {});
      assert.ok(shader.uniforms.wowAerialStrength && shader.uniforms.wowSunDirection, "uniforms are bound at every compile");
      return { vertex: shader.vertexShader, fragment: shader.fragmentShader };
    });
    const lit = worldLightFragment(THREE.ShaderLib[lib].fragmentShader, kind, !transparent);
    assert.deepEqual(text, worldAerialFogTexts(THREE.ShaderLib[lib].vertexShader, lit), `${lib} ${kind} ${transparent}`);
    seen.add(text.fragment);
  }
  assert.equal(seen.size, 12, "twelve different fragment texts");
  // A text without three's light block is refused, each time.
  for (let run = 0; run < 2; run++) {
    const material = new THREE.MeshStandardMaterial();
    applyWorldLight(material, uniforms, "surface");
    assert.throws(() => material.onBeforeCompile({ ...source("standard"), fragmentShader: "void main() {}" }, {}), /expected one three\.js light integration block, found 0/);
  }
  // The horizon ground: its sun declaration, then the fog.
  const horizon = twice(() => {
    const material = new THREE.MeshBasicMaterial();
    applyHorizonAerialFog(material, uniforms);
    const shader = { vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader, uniforms: {} };
    material.onBeforeCompile(shader, {});
    return { vertex: shader.vertexShader, fragment: shader.fragmentShader };
  });
  assert.deepEqual(horizon, worldAerialFogTexts(THREE.ShaderLib.basic.vertexShader, `uniform vec3 wowSunDirection;\n${THREE.ShaderLib.basic.fragmentShader}`));
  assert.equal(worldAerialFogTexts("void main() {}", THREE.ShaderLib.basic.fragmentShader), null, "no fog where its markers are missing");
});

test("the relief's two halves hand on their pure edits' texts for each look", () => {
  resetShaderTextMemo();
  const looks = { wmo: reliefChunks(WMO_RELIEF_LOOK), m2: reliefChunks(M2_RELIEF_LOOK) };
  const mapChunk = THREE.ShaderChunk.map_fragment;
  const seen = new Set();
  for (const [name, chunks] of Object.entries(looks)) for (const requireNormal of [false, true]) {
    const text = twice(() => {
      const shader = source("standard");
      assert.equal(injectReliefShape(shader, chunks, requireNormal), true);
      assert.equal(injectReliefShape(shader, chunks, requireNormal), false, "a program that has the relief is left as it is");
      shader.fragmentShader = worldLightFragment(shader.fragmentShader, "surface", true);
      assert.equal(injectReliefSun(shader, chunks), true);
      assert.equal(injectReliefSun(shader, chunks), false);
      return { vertex: shader.vertexShader, fragment: shader.fragmentShader };
    });
    const shape = reliefShapeTexts(THREE.ShaderLib.standard.vertexShader, THREE.ShaderLib.standard.fragmentShader, mapChunk,
      chunks.vertexPars, chunks.vertexBody, chunks.fragmentPars, chunks.march, chunks.shape, requireNormal);
    assert.equal(text.vertex, shape.vertex, name);
    assert.equal(text.fragment, reliefSunText(worldLightFragment(shape.fragment, "surface", true), chunks.marker, chunks.sun), name);
    seen.add(text.fragment);
  }
  assert.equal(seen.size, 2, "the two looks differ; the normal requirement only decides whether the edit applies");
  // An unlit program has no normal block: with the requirement the shape is refused, without it applied.
  const basic = () => ({ vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader, uniforms: {} });
  for (let run = 0; run < 2; run++) {
    assert.equal(injectReliefShape(basic(), looks.wmo, true), false);
    assert.equal(injectReliefShape(basic(), looks.wmo, false), true);
    assert.equal(injectReliefSun(source("standard"), looks.wmo), false, "no sun half without the shape");
  }
  // three's map chunk is an argument too: another chunk text is another answer.
  const saved = THREE.ShaderChunk.map_fragment;
  try {
    THREE.ShaderChunk.map_fragment = saved.replace("texture2D( map, vMapUv )", "texture2D( map, vMapUv ) /* edited */");
    const shader = source("standard");
    assert.equal(injectReliefShape(shader, looks.wmo, false), true);
    assert.ok(shader.fragmentShader.includes("/* edited */"), "the chunk as it is now, not as it was at the first compile");
  } finally {
    THREE.ShaderChunk.map_fragment = saved;
  }
});

test("a fade copy and a wet surface hand on their pure edits' texts", () => {
  resetShaderTextMemo();
  const fade = twice(() => {
    const copy = doodadFadeMaterial(new THREE.MeshStandardMaterial());
    const shader = source("standard");
    copy.onBeforeCompile(shader, {});
    return { vertex: shader.vertexShader, fragment: shader.fragmentShader };
  });
  assert.deepEqual(fade, { vertex: doodadFadeVertex(THREE.ShaderLib.standard.vertexShader), fragment: doodadFadeFragment(THREE.ShaderLib.standard.fragmentShader) });
  const seen = new Set();
  for (const rings of [false, true]) {
    const wet = twice(() => {
      const material = new THREE.MeshStandardMaterial();
      setTerrainWetness(material, true, rings);
      const shader = source("standard");
      material.onBeforeCompile(shader, {});
      assert.ok(shader.uniforms.uWetness, "uniforms are bound at every compile");
      return { vertex: shader.vertexShader, fragment: shader.fragmentShader };
    });
    assert.deepEqual(wet, terrainWetnessTexts(THREE.ShaderLib.standard.vertexShader, THREE.ShaderLib.standard.fragmentShader, rings));
    assert.equal(terrainWetnessTexts(wet.vertex, wet.fragment, rings), null, "a wet program is left as it is");
    seen.add(wet.fragment);
  }
  assert.equal(seen.size, 2, "with and without rings");
});
