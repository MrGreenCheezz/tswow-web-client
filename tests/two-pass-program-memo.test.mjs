// 19.12 (12.11, 12.16): the memo of a two-pass material's two programs (`render/TwoPassProgramMemo.ts`) against a model
// of the lines of three r185 it rests on. The model below is `renderObject`, `setProgram` and `getProgram` reduced to what
// decides which program a draw uses and which uniform list it uploads from; the first test pins those lines in three's
// own text, so a three that works differently fails here before it draws differently.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as THREE from "three";
import { rendererSource } from "./source-pins.mjs";
import { CONDITIONS, TwoPassProgramMemo, installTwoPassProgramMemo, twoPassFaceCandidate } from "../dist/code/browser/render/TwoPassProgramMemo.js";

test("three still draws and derives as the model below does", async () => {
  const three = await readFile(new URL("../node_modules/three/build/three.module.js", import.meta.url), "utf8");
  const flat = three.replace(/\s+/g, " ");
  for (const line of [
    // renderObject: the pair, a bump before each face, the side given back.
    "if ( material.transparent === true && material.side === DoubleSide && material.forceSinglePass === false ) { material.side = BackSide; material.needsUpdate = true; _this.renderBufferDirect( camera, scene, geometry, material, object, group ); material.side = FrontSide; material.needsUpdate = true; _this.renderBufferDirect( camera, scene, geometry, material, object, group ); material.side = DoubleSide; }",
    // setProgram: the version decides first; with it seen, three's own reasons are compared.
    "if ( material.version === materialProperties.__version ) { if ( materialProperties.needsLights && ( materialProperties.lightsStateVersion !== lights.state.version ) ) { needsProgramChange = true; }",
    "} else { needsProgramChange = true; materialProperties.__version = material.version; }",
    "let program = materialProperties.currentProgram; if ( needsProgramChange === true ) { program = getProgram( material, scene, object );",
    // getProgram: the early way out leaves the list; a compile brings a new uniform set; any other way drops the list.
    "if ( materialProperties.currentProgram === program && materialProperties.lightsStateVersion === lightsStateVersion ) { updateCommonMaterialProperties( material, parameters ); return program; }",
    "program = programCache.acquireProgram( parameters, programCacheKey ); programs.set( programCacheKey, program ); materialProperties.uniforms = parameters.uniforms;",
    "materialProperties.currentProgram = program; materialProperties.uniformsList = null; return program;",
    "if ( materialProperties.uniformsList === null ) { const progUniforms = materialProperties.currentProgram.getUniforms(); materialProperties.uniformsList = WebGLUniforms.seqWithValue( progUniforms.seq, materialProperties.uniforms ); }",
    "_this.properties = properties;",
  ]) assert.ok(flat.includes(line), `three r185 still reads: ${line.slice(0, 90)}…`);
  // Everything three compares before it trusts a program again, and everything it records beside a program, is a
  // condition the memo watches.
  const reasons = flat.slice(flat.indexOf("if ( material.version === materialProperties.__version ) {"), flat.indexOf("} else { needsProgramChange = true; materialProperties.__version = material.version; }"));
  const compared = new Set([...reasons.matchAll(/materialProperties\.(\w+)/g)].map((match) => match[1]));
  compared.delete("__version");
  assert.ok(compared.size >= 20, `${compared.size} compared fields found`);
  for (const name of compared) assert.ok(CONDITIONS.includes(name), `three compares materialProperties.${name}`);
  const common = flat.slice(flat.indexOf("function updateCommonMaterialProperties( material, parameters ) {"));
  const recorded = [...common.slice(0, common.indexOf("} function")).matchAll(/materialProperties\.(\w+) = /g)].map((match) => match[1]);
  assert.ok(recorded.length >= 16, `${recorded.length} recorded fields found`);
  for (const name of recorded) assert.ok(CONDITIONS.includes(name), `three records materialProperties.${name}`);
  const core = await readFile(new URL("../node_modules/three/build/three.core.js", import.meta.url), "utf8");
  assert.ok(core.replace(/\s+/g, " ").includes("set needsUpdate( value ) { if ( value === true ) this.version ++; }"), "needsUpdate is one version step");
});

/** One renderer of the model: its record of each material, its programs by key, and what every draw used. */
class ModelRenderer {
  constructor(world, memo) {
    this.world = world;
    this.memo = memo;
    this.properties = new WeakMap();
    this.programs = new Map();
    this.draws = [];
    this.derivations = 0;
    this.compiles = 0;
  }

  propertiesOf(material) {
    let record = this.properties.get(material);
    if (!record) this.properties.set(material, record = {});
    return record;
  }

  /** three's `renderObject`. */
  renderObject(material, object) {
    if (material.transparent === true && material.side === THREE.DoubleSide && material.forceSinglePass === false) {
      material.side = THREE.BackSide;
      material.needsUpdate = true;
      this.direct(material, object);
      material.side = THREE.FrontSide;
      material.needsUpdate = true;
      this.direct(material, object);
      material.side = THREE.DoubleSide;
    } else {
      this.direct(material, object);
    }
  }

  /** `renderBufferDirect` as the installed wrapper makes it. */
  direct(material, object) {
    if (this.memo && twoPassFaceCandidate(material)) {
      const properties = this.propertiesOf(material);
      this.memo.enter(material, properties);
      this.setProgram(material, object);
      this.memo.leave(material, properties);
    } else {
      this.setProgram(material, object);
    }
  }

  /** The parameters three would read now: everything a program of the model depends on. */
  key(material, object) {
    return [material.side, material.userData.look, object.instanced, this.world.lightShape, this.world.fogKind, this.world.toneMapping].join("|");
  }

  setProgram(material, object) {
    const properties = this.propertiesOf(material);
    let needsProgramChange = false;
    if (material.version === properties.__version) {
      if (properties.lightsStateVersion !== this.world.lightsVersion) needsProgramChange = true;
      else if (properties.instancing !== object.instanced) needsProgramChange = true;
      else if (properties.fog !== this.world.fog) needsProgramChange = true;
      else if (properties.toneMapping !== this.world.toneMapping) needsProgramChange = true;
    } else {
      needsProgramChange = true;
      properties.__version = material.version;
    }
    let program = properties.currentProgram;
    if (needsProgramChange) program = this.getProgram(material, object);
    // The uniform refresh: the list is asked for on every draw of the model (three asks when the program or the material
    // changed, which it has for each face of a pair).
    if (properties.uniformsList === null) properties.uniformsList = { program: properties.currentProgram, uniforms: properties.uniforms };
    this.draws.push(`${program.key} list:${properties.uniformsList.program.key}/${properties.uniformsList.uniforms.id} set:${properties.uniforms.id} lights:${properties.lightsWired}`);
  }

  getProgram(material, object) {
    this.derivations++;
    const properties = this.propertiesOf(material);
    const key = this.key(material, object);
    properties.fog = this.world.fog;
    properties.programs ??= new Map();
    let program = properties.programs.get(key);
    const common = () => { properties.instancing = object.instanced; properties.toneMapping = this.world.toneMapping; };
    if (program !== undefined) {
      if (properties.currentProgram === program && properties.lightsStateVersion === this.world.lightsVersion) {
        common();
        return program;
      }
    } else {
      this.compiles++;
      program = this.programs.get(key);
      if (!program) this.programs.set(key, program = { key: `${key}#${this.world.nextProgram++}` });
      properties.programs.set(key, program);
      properties.uniforms = { id: this.world.nextUniforms++ };
    }
    common();
    properties.lightsStateVersion = this.world.lightsVersion;
    properties.lightsWired = this.world.lightsVersion;
    properties.currentProgram = program;
    properties.uniformsList = null;
    return program;
  }

  /** A lost and restored context: three starts a new store and compiles every program anew. */
  restoreContext() {
    this.properties = new WeakMap();
    this.programs = new Map();
  }

  /** `WebGLRenderer.compile`'s `prepareMaterial`, as the program warm-up runs it. */
  compile(material, object) {
    if (material.transparent === true && material.side === THREE.DoubleSide && material.forceSinglePass === false) {
      material.side = THREE.BackSide;
      material.needsUpdate = true;
      this.getProgram(material, object);
      material.side = THREE.FrontSide;
      material.needsUpdate = true;
      this.getProgram(material, object);
      material.side = THREE.DoubleSide;
    } else {
      this.getProgram(material, object);
    }
  }
}

function lcg(seed) {
  let state = seed >>> 0;
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
}

function makeMaterials() {
  const make = (side, transparent, forceSinglePass = false) => {
    const material = new THREE.MeshBasicMaterial({ side, transparent });
    material.forceSinglePass = forceSinglePass;
    material.userData.look = 0;
    return material;
  };
  return [
    make(THREE.DoubleSide, true), make(THREE.DoubleSide, true), make(THREE.DoubleSide, true), // three's pairs
    make(THREE.FrontSide, true), make(THREE.BackSide, true), // one-sided blends
    make(THREE.DoubleSide, true, true), // one pass by its own flag
    make(THREE.DoubleSide, false), // opaque
  ];
}

/** The same random session on a renderer with the memo and on one without; every draw must use the same things. */
function session(seed, frames) {
  const random = lcg(seed);
  const worlds = [0, 1].map(() => ({ lightsVersion: 1, lightShape: 0, fog: { kind: 0 }, fogKind: 0, toneMapping: 0, nextUniforms: 1, nextProgram: 1 }));
  const memo = new TwoPassProgramMemo();
  const renderers = [new ModelRenderer(worlds[0], memo), new ModelRenderer(worlds[1], undefined)];
  const materials = [makeMaterials(), makeMaterials()];
  const objects = [{ instanced: false }, { instanced: true }, { instanced: false }];
  // A second renderer that draws the same materials (a portrait, a minimap): its bumps are not this renderer's.
  const others = [new ModelRenderer(worlds[0], undefined), new ModelRenderer(worlds[1], undefined)];
  const both = (act) => { for (const side of [0, 1]) act(side); };
  for (let frame = 0; frame < frames; frame++) {
    const events = random() < 0.25 ? 1 + Math.floor(random() * 3) : 0;
    for (let event = 0; event < events; event++) {
      const kind = Math.floor(random() * 9.3);
      const index = Math.floor(random() * 7);
      if (kind === 0) both((side) => { worlds[side].lightsVersion++; worlds[side].lightShape = worlds[side].lightsVersion % 3; }); // a light setup that needs other programs
      else if (kind === 1) both((side) => { worlds[side].lightsVersion++; }); // a new light state, the same programs
      else if (kind === 2) both((side) => { worlds[side].fog = { kind: worlds[side].fogKind }; }); // a new fog object of the same kind
      else if (kind === 3) both((side) => { worlds[side].fogKind = 1 - worlds[side].fogKind; worlds[side].fog = { kind: worlds[side].fogKind }; });
      else if (kind === 4) both((side) => { worlds[side].toneMapping = 1 - worlds[side].toneMapping; });
      else if (kind === 5) both((side) => { const material = materials[side][index]; material.userData.look++; material.needsUpdate = true; }); // a real change
      else if (kind === 6) both((side) => { materials[side][index].needsUpdate = true; }); // a real bump, the same look
      else if (kind === 7) both((side) => { renderers[side].compile(materials[side][index], objects[0]); }); // the warm-up
      else if (kind === 8) both((side) => { others[side].renderObject(materials[side][index], objects[0]); });
      else both((side) => { renderers[side].restoreContext(); });
    }
    const drawn = [];
    for (let index = 0; index < 7; index++) {
      if (random() < 0.8) drawn.push([index, 0]);
      if (random() < 0.3) drawn.push([index, 1 + Math.floor(random() * 2)]); // the same material on a second object
    }
    // A real change between two objects' draws of one frame, now and then.
    const midFrame = random() < 0.1 ? Math.floor(random() * 7) : -1;
    both((side) => {
      for (const [index, object] of drawn) {
        renderers[side].renderObject(materials[side][index], objects[object]);
        if (index === midFrame) { materials[side][index].userData.look++; materials[side][index].needsUpdate = true; }
      }
    });
  }
  return { memo, withMemo: renderers[0], plain: renderers[1] };
}

test("with the memo every draw uses the program, the uniform list and the light wiring three alone would", () => {
  let restored = 0, derivedWith = 0, derivedPlain = 0, draws = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const { memo, withMemo, plain } = session(seed, 60);
    assert.equal(withMemo.draws.length, plain.draws.length);
    for (let index = 0; index < plain.draws.length; index++) {
      if (withMemo.draws[index] !== plain.draws[index]) assert.fail(`seed ${seed}, draw ${index}: ${withMemo.draws[index]} instead of ${plain.draws[index]}`);
    }
    assert.equal(withMemo.compiles, plain.compiles, `seed ${seed}: the same programs were compiled`);
    restored += memo.restoredDraws; derivedWith += withMemo.derivations; derivedPlain += plain.derivations; draws += plain.draws.length;
  }
  assert.ok(draws > 150_000, `${draws} draws compared`);
  assert.ok(restored > 50_000, `${restored} draws took a remembered program`);
  // These sessions change something in every fourth frame and share materials between plain and instanced objects; the
  // steady case is the next test.
  assert.ok(derivedWith < derivedPlain * 0.7, `derivations ${derivedPlain} → ${derivedWith}`);
});

test("a steady pair derives nothing after its second frame, whatever else is drawn between", () => {
  const world = { lightsVersion: 1, lightShape: 0, fog: { kind: 0 }, fogKind: 0, toneMapping: 0, nextUniforms: 1, nextProgram: 1 };
  const memo = new TwoPassProgramMemo();
  const renderer = new ModelRenderer(world, memo);
  const [web, second, , front] = makeMaterials();
  const object = { instanced: false };
  const frame = () => { renderer.renderObject(web, object); renderer.renderObject(front, object); renderer.renderObject(second, object); renderer.renderObject(web, object); };
  frame(); frame();
  const settled = renderer.derivations;
  for (let index = 0; index < 50; index++) frame();
  assert.equal(renderer.derivations, settled, "no derivation in 50 steady frames");
  assert.equal(web.side, THREE.DoubleSide);
  // The one-sided blend between them is never given a remembered program: a real change of it is always three's to see.
  front.userData.look++;
  front.needsUpdate = true;
  frame();
  assert.equal(renderer.derivations, settled + 1);
  assert.ok(renderer.draws.at(-5).startsWith(`${THREE.FrontSide}|1|`), "the changed look is drawn at once");
});

test("the wrapper goes round renderBufferDirect once, reads three's store on every draw and leaves other draws alone", () => {
  const calls = [];
  const stores = [new Map(), new Map()];
  const renderer = {
    properties: { get: (material) => { const store = stores[renderer.generation]; if (!store.has(material)) store.set(material, {}); return store.get(material); } },
    generation: 0,
    renderBufferDirect(camera, scene, geometry, material, object, group) { calls.push([this, material, object, group]); },
  };
  const memo = installTwoPassProgramMemo(renderer);
  assert.ok(memo instanceof TwoPassProgramMemo);
  const wrapped = renderer.renderBufferDirect;
  assert.equal(installTwoPassProgramMemo(renderer), memo, "installed once");
  assert.equal(renderer.renderBufferDirect, wrapped);
  const opaque = new THREE.MeshBasicMaterial();
  const face = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.BackSide });
  renderer.renderBufferDirect(1, 2, 3, opaque, 5, 6);
  renderer.renderBufferDirect(1, 2, 3, face, 5, 6);
  assert.deepEqual(calls.map((call) => call[1]), [opaque, face]);
  assert.equal(calls[0][0], renderer, "three's `this`");
  assert.equal(stores[0].has(opaque), false, "an opaque draw is not looked up");
  assert.equal(stores[0].has(face), true);
  renderer.generation = 1; // a restored context: three made a new store
  renderer.renderBufferDirect(1, 2, 3, face, 5, 6);
  assert.equal(stores[1].has(face), true, "the store is read on every draw");
  assert.equal(installTwoPassProgramMemo({}), undefined, "no renderBufferDirect, nothing installed");
});

test("a record is put back only into the uniform set it was made from", () => {
  // three's own comparisons already refuse a stale program in every case the model above can reach (a restored context
  // starts with nothing recorded, so three derives); this is the memo's own rule, held without leaning on them.
  const memo = new TwoPassProgramMemo();
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true });
  const programs = { [THREE.BackSide]: { face: "back" }, [THREE.FrontSide]: { face: "front" } };
  let properties = { uniforms: { id: 1 } };
  const pair = (derive) => {
    const used = [];
    for (const side of [THREE.BackSide, THREE.FrontSide]) {
      material.side = side;
      material.needsUpdate = true;
      memo.enter(material, properties);
      if (properties.__version !== material.version || derive) {
        properties.__version = material.version;
        properties.currentProgram = programs[side];
        properties.uniformsList = { of: programs[side], from: properties.uniforms };
        used.push("derived");
      } else {
        used.push(properties.uniformsList.of === properties.currentProgram && properties.uniformsList.from === properties.uniforms ? "kept" : "stale");
      }
      memo.leave(material, properties);
    }
    material.side = THREE.DoubleSide;
    return used.join(",");
  };
  assert.equal(pair(), "derived,derived");
  assert.equal(pair(), "kept,kept");
  properties = { uniforms: { id: 2 } }; // three's record of the material is a new one, with another uniform set
  assert.equal(pair(), "derived,derived", "nothing remembered is put into another record");
  assert.equal(pair(), "kept,kept");
  properties.uniforms = { id: 3 }; // the set alone replaced, outside a draw
  assert.equal(pair(), "derived,derived");
});

test("the world renderer puts the memo round its draws", async () => {
  const source = await rendererSource();
  assert.match(source, /useFloatUniformSetters\(this\.#renderer\);\s*(?:\/\/[^\n]*\n\s*)*installTwoPassProgramMemo\(this\.#renderer\);/);
});
