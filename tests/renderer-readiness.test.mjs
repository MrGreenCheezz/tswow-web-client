import assert from "node:assert/strict";
import test from "node:test";
import { callArguments, methodHarness, rendererMember, rendererSource, withInertFields } from "./source-pins.mjs";
import * as THREE from "three";

import { ModelTextureLoader } from "../dist/code/browser/data/TextureLoad.js";

test("model texture loader exposes frozen exact pending/terminal stats", () => {
  const originalLoad = THREE.TextureLoader.prototype.load;
  const requests = new Map();
  THREE.TextureLoader.prototype.load = function (url, onLoad, _onProgress, onError) {
    const texture = new THREE.Texture();
    requests.set(url, { texture, onLoad, onError });
    return texture;
  };
  try {
    const loader = new ModelTextureLoader({ cache: true });
    const pending = loader.load("pending.blp");
    assert.deepEqual(loader.stats, { pending: 1, ready: 0, failed: 0, error: 0, generation: 0 });
    assert.ok(Object.isFrozen(loader.stats));

    requests.get("pending.blp").onLoad(pending);
    requests.get("pending.blp").onError(new Error("late failure"));
    assert.deepEqual(loader.stats, { pending: 0, ready: 1, failed: 0, error: 0, generation: 1 });

    const failed = loader.load("failed.blp");
    requests.get("failed.blp").onError(new Error("missing"));
    requests.get("failed.blp").onLoad(failed);
    assert.deepEqual(loader.stats, { pending: 0, ready: 1, failed: 1, error: 1, generation: 2 });
    assert.equal(loader.status(failed), "failed");

    const cached = loader.load("pending.blp");
    assert.strictEqual(cached, pending, "a settled cache hit does not create a request");
    assert.deepEqual(loader.stats, { pending: 0, ready: 1, failed: 1, error: 1, generation: 2 });
  } finally {
    THREE.TextureLoader.prototype.load = originalLoad;
  }
});

test("model texture loader settles synchronous throws without hiding an exact failed request", () => {
  const originalLoad = THREE.TextureLoader.prototype.load;
  let throwLoad = true;
  let callbacks;
  THREE.TextureLoader.prototype.load = function (_url, onLoad, _onProgress, onError) {
    if (throwLoad) throw new Error("sync failure");
    const texture = new THREE.Texture();
    callbacks = { texture, onLoad, onError };
    return texture;
  };
  try {
    const loader = new ModelTextureLoader();
    assert.throws(() => loader.load("sync.blp"), /sync failure/);
    assert.deepEqual(loader.stats, { pending: 0, ready: 0, failed: 1, error: 1, generation: 1 });

    throwLoad = false;
    const recovered = loader.load("sync.blp");
    assert.deepEqual(loader.stats, { pending: 1, ready: 0, failed: 1, error: 1, generation: 1 });
    callbacks.onLoad(recovered);
    assert.deepEqual(loader.stats, { pending: 0, ready: 1, failed: 1, error: 1, generation: 2 });
    assert.equal(loader.status(recovered), "ready",
      "same-URL success belongs to its own request and cannot heal the earlier failed request");
  } finally {
    THREE.TextureLoader.prototype.load = originalLoad;
  }
});

test("renderer has one generic texture entry point and a frozen readiness wiring", async () => {
  // 13.09 (09.12): the readiness record is behaviour (the getter run as written on known counts); the one entry point
  // is a call pinned by member, `callArguments` over the whole renderer asserting it is made once.
  const source = await rendererSource();
  callArguments(source, "this.#host.loadTexture");
  assert.ok((await rendererMember("#loadWorldTexture")).includes("this.#host.loadTexture("),
    "only #loadWorldTexture may call the generic texture loader directly (21.10 ARC-2 S1: the host's)");
  assert.doesNotMatch(source, /new THREE\.TextureLoader\b/);

  const Harness = await methodHarness(source, "WorldRenderer3D", ["benchmarkReadiness"]);
  const h = withInertFields(new Harness());
  Object.assign(h, {
    renderFrameDepth: 1, atlases: undefined,
    textures: { stats: { pending: 1, error: 2, generation: 3 } },
    spellTextures: { stats: { pending: 10, error: 20, generation: 30 } },
    worldMaterials: { textureReadiness: { pending: 5, error: 6, generation: 7 }, revision: 8 },
    worldTexturesPending: 4, worldTextureErrors: new Set(["a"]), worldTextureGeneration: 100,
    worldMaterialGenerationOffset: 1_000, visuals: [{ key: "state:7:1" }, { key: "cast:1" }, { key: "cast:2" }],
  });
  const readiness = h.benchmarkReadiness;
  assert.equal(Object.isFrozen(readiness), true);
  assert.equal(readiness.renderFrameActive, true);
  assert.equal(readiness.modelTexturesPending, 11, "model textures and spell textures");
  assert.equal(readiness.worldTexturesPending, 9, "world textures and the world materials' own");
  assert.equal(readiness.worldTexturesErrors, 7);
  assert.equal(readiness.worldTexturesGeneration, 1_115, "own generation + offset + materials' textures + materials' revision");
  assert.equal(readiness.persistentStateVisuals, 1);
  assert.equal(readiness.transientVisuals, 2);
  assert.deepEqual([readiness.characterAtlasPending, readiness.characterAtlasErrors, readiness.characterAtlasGeneration],
    [0, 0, 0], "no atlas yet is an idle owner");
});
