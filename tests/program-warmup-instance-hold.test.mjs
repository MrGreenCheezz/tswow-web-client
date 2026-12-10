import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { ProgramWarmup } from "../dist/code/browser/render/ProgramWarmup.js";
import {
  assertOrder, blockAfter, methodHarness, rendererMember, rendererSource, withInertFields,
} from "./source-pins.mjs";

/** A renderer stand-in: `compile` gives every material one program; `ready` is what it reports. */
function fakeRenderer() {
  const records = new Map();
  const state = { ready: false, uniformFetches: 0 };
  const record = (material) => {
    if (!records.has(material)) records.set(material, {});
    return records.get(material);
  };
  const program = () => ({ program: {}, isReady: () => state.ready, getUniforms() { state.uniformFetches++; } });
  return {
    state,
    program,
    shadowMap: { enabled: false },
    extensions: { has: () => true },
    properties: { get: record },
    getRenderTarget: () => null,
    setRenderTarget() {},
    compile(scene) {
      const materials = new Set();
      scene.traverse((object) => {
        if (!object.material) return;
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          materials.add(material);
          const entry = record(material);
          if (!entry.programs) {
            const made = program();
            entry.programs = new Map([["key", made]]);
            entry.currentProgram = made;
          }
        }
      });
      return materials;
    },
  };
}

function instanced(geometry, material) {
  const mesh = new THREE.InstancedMesh(geometry, material, 2);
  mesh.setColorAt(0, new THREE.Color(1, 1, 1));
  mesh.setColorAt(1, new THREE.Color(1, 0.5, 0.5));
  return mesh;
}

test("isWarm: only this variant, compiled by the warm pass, linked and with uniforms fetched", () => {
  const renderer = fakeRenderer();
  const warmup = new ProgramWarmup(renderer, new THREE.Scene());
  const geometry = new THREE.BufferGeometry();
  const material = new THREE.MeshBasicMaterial();
  const camera = new THREE.PerspectiveCamera();
  assert.equal(warmup.isWarm(material, geometry, "instanced-colour"), false, "nothing compiled yet");
  warmup.registerObject(instanced(geometry, material));
  warmup.tick(camera);
  assert.equal(warmup.isWarm(material, geometry, "instanced-colour"), false, "compiled, still linking");
  renderer.state.ready = true;
  assert.equal(warmup.isWarm(material, geometry, "instanced-colour"), false,
    "linked, but a first draw would still fetch the uniform locations itself");
  warmup.tick(camera);
  assert.equal(renderer.state.uniformFetches, 1, "the next warm pass fetched them");
  assert.equal(warmup.isWarm(material, geometry, "instanced-colour"), true);
  assert.equal(warmup.isWarm(material, geometry, "instanced"), false, "another variant of the same material");
  warmup.reset();
  assert.equal(warmup.isWarm(material, geometry, "instanced-colour"), false, "a reset forgets it");
});

test("isWarm does not accept the programs a draw made for another variant (isLinked does)", () => {
  const renderer = fakeRenderer();
  renderer.state.ready = true;
  const warmup = new ProgramWarmup(renderer, new THREE.Scene());
  const geometry = new THREE.BufferGeometry();
  const barrel = new THREE.MeshBasicMaterial();
  // The copies drew this material as plain meshes: three holds a linked program for that variant.
  renderer.properties.get(barrel).programs = new Map([["plain", renderer.program()]]);
  assert.equal(warmup.isLinked(barrel, geometry, "instanced-colour"), true);
  assert.equal(warmup.isWarm(barrel, geometry, "instanced-colour"), false,
    "the instanced program does not exist yet: drawing the instanced mesh now would build and link it");
});

/** 13.09 (09.12): the hold's own members run as written; `isWarm` is the switch. */
async function holdHarness(warm) {
  const asked = [];
  const Harness = await methodHarness(await rendererSource(), "WorldRenderer3D",
    ["#releaseWarmInstances", "#instancedMeshWarm", "#showAsPlain"],
    { THREE, INSTANCE_WARM_HOLD_FRAMES: 3, programWarmupKind: () => "instanced-colour" });
  const h = withInertFields(new Harness());
  const registered = [];
  const held = [];
  Object.assign(h, {
    instanceWarmHolds: new Map(), plainShown: new Set(),
    programWarmup: {
      isWarm: (material, geometry, kind) => { asked.push(kind); return warm(); },
      registerObject: (object) => registered.push(object),
    },
    visualWarmHold: { hold: (visual) => held.push(visual) },
  });
  return { h, asked, registered, held };
}

test("a fresh instanced doodad mesh waits for its programs while its copies keep drawing", async () => {
  // 13.09 (09.12): the hold's release and the plain fallback are behaviour; the wiring inside `#updateInstances`,
  // `#drawFrame` and the world reset is pinned by member, block and order.
  const update = await rendererMember("#updateInstances");
  assertOrder(update, ["if (freshMesh) this.#programWarmup.registerObject(entry.mesh)",
    "if (freshMesh && !this.#instancedMeshWarm(entry.mesh))"], "held after registration, once the colours made the variant");
  assertOrder(blockAfter(update, "if (hold) {"), ["entry.mesh.visible = false", "hold.nodes = list.map(",
    "this.#showAsPlain(rendered)"],
  "while held, the mesh is hidden and every copy it stands for is drawn as its own node, plain program first");
  assertOrder(blockAfter(update, "if (list.length < INSTANCE_MINIMUM) {"), ["this.#showAsPlain(rendered)",
    "this.#dropInstance(key)"], "a copy leaving a dropped bucket goes through the same plain-program hold");

  // #showAsPlain: the copy is shown, its plain variant queued for the warm pass and held once.
  {
    const { h, registered, held } = await holdHarness(() => false);
    const visual = new THREE.Mesh();
    const rendered = { node: Object.assign(new THREE.Group(), { visible: false }) };
    rendered.node.userData.visual = visual;
    h.showAsPlain(rendered);
    h.showAsPlain(rendered);
    assert.equal(rendered.node.visible, true);
    assert.deepEqual([registered, held], [[rendered.node], [visual]],
      "the plain variant is queued for the warm pass and the mesh waits for it, once");
  }

  // #releaseWarmInstances: a warm mesh swaps in for its copies in the same frame; a cold one waits up to the cap.
  {
    let warm = false;
    const { h, asked } = await holdHarness(() => warm);
    const copies = [{ visible: true }, { visible: true }];
    const mesh = Object.assign(new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), 2),
      { visible: false });
    new THREE.Group().add(mesh);
    h.instanceWarmHolds.set(mesh, { frames: 0, nodes: copies });
    for (const node of copies) h.plainShown.add(node);
    h.releaseWarmInstances();
    assert.deepEqual([mesh.visible, copies[0].visible, h.instanceWarmHolds.get(mesh)?.frames], [false, true, 1],
      "a cold mesh stays hidden and its copies keep drawing");
    assert.deepEqual(asked, ["instanced-colour"], "the variant the colours made is the one asked about");
    warm = true;
    h.releaseWarmInstances();
    assert.deepEqual([mesh.visible, copies[0].visible, copies[1].visible], [true, false, false],
      "the swap hides the copies in the same frame the mesh appears: never both, never neither");
    assert.equal(h.instanceWarmHolds.size, 0);
    assert.equal(h.plainShown.size, 0, "the copies are hidden again");

    warm = false;
    const capped = Object.assign(new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), 2),
      { visible: false });
    new THREE.Group().add(capped);
    h.instanceWarmHolds.set(capped, { frames: 0, nodes: [] });
    for (let frame = 0; frame < 3; frame++) h.releaseWarmInstances();
    assert.equal(capped.visible, false, "waiting under the cap");
    h.releaseWarmInstances();
    assert.equal(capped.visible, true, "and let go at the cap, warm or not");

    const dropped = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), 2);
    const kept = { visible: true };
    h.instanceWarmHolds.set(dropped, { frames: 0, nodes: [kept] });
    h.releaseWarmInstances();
    assert.equal(h.instanceWarmHolds.has(dropped), false, "a mesh dropped while held is forgotten");
    assert.equal(kept.visible, true, "its copies were given back by the caller");
  }

  assertOrder(await rendererMember("#drawFrame"), ["this.#programWarmup.tick(this.#camera)", "this.#releaseWarmInstances()",
    "this.#renderer.render(this.#scene, this.#camera)"],
  "held meshes are released after the warm pass settles and before the frame is submitted");
  assert.match(await rendererSource(), /\nconst INSTANCE_WARM_HOLD_FRAMES = \d+;/);
  const reset = await rendererMember("clearWorldResources");
  for (const hold of ["this.#wmoWarmHolds.clear()", "this.#instanceWarmHolds.clear()"]) {
    assert.ok(reset.includes(hold), `a world reset drops every hold: ${hold}`);
  }
});
