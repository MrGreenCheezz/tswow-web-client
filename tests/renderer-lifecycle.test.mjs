import assert from "node:assert/strict";
import test from "node:test";
import {
  assertOrder, callArguments, functionSource, readSource, rendererMember, rendererSource,
} from "./source-pins.mjs";
import * as THREE from "three";

import {
  disposeSkinnedInstance,
} from "../dist/code/browser/models/AnimatedModel.js";
import { ModelTextureLoader } from "../dist/code/browser/data/TextureLoad.js";
import {
  worldBuiltModelCacheKey,
  worldResourceCacheKey,
} from "../dist/code/browser/render/WorldRenderer3D.js";

test("skinned instance disposal is exactly once and leaves shared model resources alone", () => {
  let stopped = 0;
  let uncached = 0;
  let skeletonDisposals = 0;
  let geometryDisposals = 0;
  let materialDisposals = 0;
  const root = {};
  const instance = {
    root,
    mesh: {
      geometry: { dispose: () => { geometryDisposals++; } },
      material: { dispose: () => { materialDisposals++; } },
    },
    mixer: {
      stopAllAction: () => { stopped++; },
      uncacheRoot: (value) => {
        assert.strictEqual(value, root);
        uncached++;
      },
    },
    skeleton: { dispose: () => { skeletonDisposals++; } },
  };

  disposeSkinnedInstance(instance);
  disposeSkinnedInstance(instance);

  assert.deepEqual({ stopped, uncached, skeletonDisposals }, {
    stopped: 1, uncached: 1, skeletonDisposals: 1,
  });
  assert.deepEqual({ geometryDisposals, materialDisposals }, {
    geometryDisposals: 0, materialDisposals: 0,
  });
});

test("texture cache clear is idempotent and ignores old-session completion", () => {
  const originalLoad = THREE.TextureLoader.prototype.load;
  const requests = [];
  THREE.TextureLoader.prototype.load = function (_url, onLoad, _onProgress, onError) {
    const texture = new THREE.Texture();
    requests.push({ texture, onLoad, onError });
    return texture;
  };
  try {
    const loader = new ModelTextureLoader({ cache: true });
    const oldTexture = loader.load("same-key.png");
    let oldDisposals = 0;
    oldTexture.addEventListener("dispose", () => { oldDisposals++; });

    loader.clear();
    loader.clear();
    assert.equal(oldDisposals, 1, "repeated clear does not dispose an old entry twice");

    const newTexture = loader.load("same-key.png");
    assert.notStrictEqual(newTexture, oldTexture, "a new session rebuilds the same logical key");
    requests[0].onLoad?.(oldTexture);
    assert.deepEqual(loader.stats, {
      pending: 1, ready: 0, failed: 0, error: 0, generation: 2,
    }, "the old completion cannot settle the new session request");

    requests[1].onLoad?.(newTexture);
    assert.deepEqual(loader.stats, {
      pending: 0, ready: 1, failed: 0, error: 0, generation: 3,
    });
    let newDisposals = 0;
    newTexture.addEventListener("dispose", () => { newDisposals++; });
    loader.clear();
    loader.clear();
    assert.equal(newDisposals, 1);
  } finally {
    THREE.TextureLoader.prototype.load = originalLoad;
  }
});

test("renderer world cache keys include the monotonic session epoch", () => {
  assert.equal(worldResourceCacheKey(7, "Creature/Horse.m2"), "7|Creature/Horse.m2");
  assert.notEqual(
    worldResourceCacheKey(7, "Creature/Horse.m2"),
    worldResourceCacheKey(8, "Creature/Horse.m2"),
  );
  assert.notEqual(
    worldBuiltModelCacheKey(7, "model", "shared"),
    worldBuiltModelCacheKey(7, "unit", "shared"),
    "model and unit templates have disjoint ownership namespaces",
  );
});

test("renderer lifecycle routes realm and full teardown through one world clear", async () => {
  // 13.09 (09.12): each check reads its own member (`rendererMember`, `functionSource`) instead of a window between
  // two neighbouring declarations; orders by `assertOrder`.
  const [renderer, context, portrait] = await Promise.all([
    rendererSource(), readSource("browser/game/Context.ts"), readSource("browser/portrait/PortraitRenderer.ts"),
  ]);

  const clear = await rendererMember("clearWorldResources");
  for (const expected of [
    "this.#disposeEnvironment(rendered)",
    "this.#disposeGameObject(rendered)",
    "this.#clearUnitNode(unit)",
    "this.#builtModels.clear()",
    "this.#builtUnits.clear()",
    "this.#skinnedTemplates.clear()",
    "this.#baseUrl = \"\"",
    "this.#worldResourceEpoch++",
  ]) assert.ok(clear.includes(expected), `world clear must contain ${expected}`);
  assertOrder(await rendererMember("#wvmBuild"), ["const cacheKey = this.#builtCacheKey(cache, key)", "cache.get(cacheKey)"],
    "built-model lookup uses the session-qualified key");
  assertOrder(await rendererMember("#loadWorldTexture"), ["const epoch = this.#worldResourceEpoch",
    "epoch !== this.#worldResourceEpoch"], "generic texture callbacks are guarded by the captured world epoch");

  // The atlas pins themselves run in built-model-cache.test.mjs (the `#evictBuiltModelCaches` harness).
  const eviction = await rendererMember("#evictBuiltModelCaches");
  assert.deepEqual(callArguments(eviction, "atlases?.commitPins"), ["liveAtlases", "activeAtlases"],
    "character atlases retain their raw appearance keys rather than epoch-qualified build keys");
  assert.ok(!eviction.includes("worldResourceCacheKey"));

  assertOrder(await rendererMember("dispose"), ["if (this.#disposed) return", "this.clearWorldResources()",
    "this.#renderer.dispose()"]);

  assertOrder(functionSource(context, "clearWorldContext"), ["game.renderer?.clearWorldResources()",
    "game.terrainSplat?.dispose()"], "renderer releases all world users before realm-owned clients are disposed");
  assertOrder(functionSource(context, "clearWorldContext"), ["game.renderer?.clearWorldResources()",
    "game.environment?.dispose()"], "old decoded model sources are detached only after renderer instances and builds are gone");

  assert.equal((renderer.match(/\.mixer\.uncacheRoot\(/g) ?? []).length, 0,
    "WorldRenderer3D uses the shared instance disposer on every removal path");
  assert.equal((portrait.match(/\.mixer\.uncacheRoot\(/g) ?? []).length, 0,
    "portraits use the shared instance disposer too");
});
