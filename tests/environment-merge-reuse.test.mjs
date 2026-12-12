import assert from "node:assert/strict";
import test from "node:test";
import {
  ENVIRONMENT_RANGE,
  EnvironmentClient,
  TERRAIN_GRID_SIZE,
  terrainGridFootprint,
} from "../dist/code/browser/terrain/Terrain.js";
import { sameEnvironmentPlacement } from "../dist/code/browser/environment/EnvironmentPlacementIdentity.js";

// 13.12 (12.11): the renderer rebuilds its index and reselects whenever `objectsAround` hands it another array. The
// array is merged from the tiles that hold placements, so it is handed over anew only when one of those tiles came
// or went: not when a tile enters the footprint and has not landed, lands empty, or is evicted elsewhere.

const MAP = 7;
const tileCentre = (grid) => (31.5 - grid) * TERRAIN_GRID_SIZE;
const keysOf = (x, y) => terrainGridFootprint(x, y, ENVIRONMENT_RANGE).map(({ x: gx, y: gy }) => `${gx}/${gy}`);
const tree = (id, extra = {}) => ({
  id, kind: "m2", name: "World\\Azeroth\\Elwynn\\PassiveDoodads\\Trees\\ElwynnTree01.m2",
  x: 10 + id, y: 20 + id, z: 40, rotationX: 0, rotationY: 90, rotationZ: 0, scale: 1, ...extra,
});

/** A gateway whose every tile answers only when released: with its body, or with an empty list. */
function gatedGateway(bodies) {
  const waiting = new Map();
  const landed = new Set();
  return {
    landed,
    fetch: async (url) => {
      const key = new URL(String(url)).pathname.split("/").slice(-2).join("/");
      await new Promise((resolve) => waiting.set(key, resolve));
      return new Response(JSON.stringify(bodies.get(key) ?? []), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
    waiting: () => [...waiting.keys()],
    release(key) {
      const go = waiting.get(key);
      assert.ok(go, `tile ${key} was not asked for`);
      waiting.delete(key);
      landed.add(key);
      go();
    },
  };
}

/** A client that counts the tiles it has taken in, so a test can wait for a landing rather than for time. */
function countingClient(tileLimit) {
  const client = tileLimit === undefined
    ? new EnvironmentClient("ws://example.test:1234/world")
    : new EnvironmentClient("ws://example.test:1234/world", Date.now, tileLimit);
  const counter = { client, taken: 0 };
  client.onStatus = (message) => { if (message.startsWith("VMAP tiles:")) counter.taken++; };
  return counter;
}

async function until(done, what) {
  for (let turn = 0; turn < 400; turn++) {
    if (done()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.fail(`${what} did not happen`);
}

async function land(gateway, counter, keys) {
  for (const key of keys) {
    const before = counter.taken;
    gateway.release(key);
    await until(() => counter.taken > before, `tile ${key} landing`);
  }
}

/** A point whose footprint is six of the nine tiles around the middle of tile 32/32, and that middle. */
function sixAndNine() {
  const nine = { x: tileCentre(32), y: tileCentre(32) };
  const nineKeys = keysOf(nine.x, nine.y);
  assert.equal(nineKeys.length, 9);
  for (const [dx, dy] of [[140, 0], [-140, 0], [0, 140], [0, -140]]) {
    const six = { x: nine.x + dx, y: nine.y + dy };
    const sixKeys = keysOf(six.x, six.y);
    if (sixKeys.length === 6 && sixKeys.every((key) => nineKeys.includes(key))) {
      return { six, nine, sixKeys, entering: nineKeys.filter((key) => !sixKeys.includes(key)) };
    }
  }
  return assert.fail("no point near the middle of the tile has a six-tile footprint inside the nine");
}

test("a tile that enters the footprint changes the list only when it lands with placements", async () => {
  const originalFetch = globalThis.fetch;
  const { six, nine, sixKeys, entering } = sixAndNine();
  const [empty, late, never] = entering;
  const bodies = new Map([
    [sixKeys[0], [tree(1), tree(2)]],
    [sixKeys[3], [tree(3)]],
    [sixKeys[5], [tree(4), tree(5)]],
    [late, [tree(6), tree(7)]],
  ]);
  const gateway = gatedGateway(bodies);
  globalThis.fetch = gateway.fetch;
  try {
    const counter = countingClient();
    const { client } = counter;
    assert.deepEqual(client.objectsAround(MAP, six.x, six.y), []);
    await land(gateway, counter, sixKeys);
    const before = client.objectsAround(MAP, six.x, six.y);
    assert.deepEqual(before.map((object) => object.id), [1, 2, 3, 4, 5]);
    assert.strictEqual(client.objectsAround(MAP, six.x, six.y), before, "nothing happened: the same list");

    // Three more tiles are in the footprint now and asked for; none has answered.
    assert.strictEqual(client.objectsAround(MAP, nine.x, nine.y), before, "a tile on its way adds nothing");
    assert.deepEqual(gateway.waiting().sort(), [...entering].sort());

    await land(gateway, counter, [empty]);
    assert.strictEqual(client.objectsAround(MAP, nine.x, nine.y), before, "a tile with no placements adds nothing");

    await land(gateway, counter, [late]);
    const after = client.objectsAround(MAP, nine.x, nine.y);
    assert.notStrictEqual(after, before, "a tile with placements is a new list");
    // The list follows the footprint's order, so where the two new placements stand depends on the tile's cell.
    const order = keysOf(nine.x, nine.y).flatMap((key) => (key === never ? [] : bodies.get(key) ?? [])).map((object) => object.id);
    assert.deepEqual(after.map((object) => object.id), order);
    for (const object of before) assert.strictEqual(after.find((entry) => entry.id === object.id), object);
    assert.strictEqual(client.objectsAround(MAP, nine.x, nine.y), after);

    // Stepping back drops that tile from the footprint: its placements leave, the rest keep their objects.
    const back = client.objectsAround(MAP, six.x, six.y);
    assert.notStrictEqual(back, after);
    assert.deepEqual(back, before);
    for (let index = 0; index < before.length; index++) assert.strictEqual(back[index], before[index]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a tile evicted outside the footprint leaves the list as it was", async () => {
  const originalFetch = globalThis.fetch;
  const { six, nine, sixKeys, entering } = sixAndNine();
  const bodies = new Map([[sixKeys[1], [tree(1)]], [sixKeys[4], [tree(2), tree(3)]], [entering[0], [tree(4)]]]);
  const gateway = gatedGateway(bodies);
  globalThis.fetch = gateway.fetch;
  try {
    // Room for the six tiles of the footprint and no more: whatever lands outside it is dropped at once.
    const counter = countingClient(6);
    const { client } = counter;
    client.objectsAround(MAP, six.x, six.y);
    await land(gateway, counter, sixKeys);
    const before = client.objectsAround(MAP, six.x, six.y);
    assert.deepEqual(before.map((object) => object.id), [1, 2, 3]);

    // Ask for the three tiles beyond, step back, and only then let them answer.
    assert.strictEqual(client.objectsAround(MAP, nine.x, nine.y), before);
    assert.strictEqual(client.objectsAround(MAP, six.x, six.y), before);
    await land(gateway, counter, entering);
    assert.equal(client.stats.residentTiles, 6, "the three late tiles were evicted as they landed");
    assert.strictEqual(client.objectsAround(MAP, six.x, six.y), before, "an eviction elsewhere is not a new list");

    // They really are gone: walking back asks the gateway for them again, and the one with a placement shows.
    assert.strictEqual(client.objectsAround(MAP, nine.x, nine.y), before);
    assert.deepEqual(gateway.waiting().sort(), [...entering].sort());
    await land(gateway, counter, [entering[0]]);
    const after = client.objectsAround(MAP, nine.x, nine.y);
    assert.deepEqual(after.map((object) => object.id).sort(), [1, 2, 3, 4]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("on a walk with tiles landing in any order the list is the merge from scratch", async () => {
  const originalFetch = globalThis.fetch;
  let seed = 20261213;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  // Tiles 30…34 both ways: a walk inside 31…33 never asks for another. A fifth of them hold nothing.
  const bodies = new Map();
  let nextId = 1;
  for (let gx = 30; gx <= 34; gx++) {
    for (let gy = 30; gy <= 34; gy++) {
      const list = [];
      if (random() >= 0.2) for (let count = 1 + Math.floor(random() * 4); count > 0; count--) list.push(tree(nextId++));
      bodies.set(`${gx}/${gy}`, list);
    }
  }
  // Placements listed by several tiles under one id: equal copies (a building across a border), and one whose
  // copies differ (an id used again), where the last tile of the footprint speaks.
  for (const [id, keys, differ] of [
    [9001, ["31/31", "32/31", "32/32"], false], [9002, ["32/32", "33/32"], false], [9003, ["31/33", "32/33", "33/33", "32/32"], false],
    [9004, ["32/31", "33/31"], true], [9005, ["31/32", "32/32", "33/32"], true],
  ]) {
    keys.forEach((key, index) => bodies.get(key).splice(Math.floor(random() * (bodies.get(key).length + 1)), 0,
      tree(id, differ ? { z: 40 + index } : {})));
  }
  const gateway = gatedGateway(bodies);
  globalThis.fetch = gateway.fetch;
  try {
    const counter = countingClient();
    const { client } = counter;
    let at = { x: tileCentre(32), y: tileCentre(32) };
    let previousList;
    let previousSources = [];
    let reused = 0, merged = 0;
    for (let step = 0; step < 160; step++) {
      const pending = gateway.waiting();
      if (pending.length > 0 && random() < 0.5) await land(gateway, counter, [pending[Math.floor(random() * pending.length)]]);
      else at = { x: tileCentre(31 + Math.floor(random() * 3)) + (random() - 0.5) * 520, y: tileCentre(31 + Math.floor(random() * 3)) + (random() - 0.5) * 520 };
      const list = client.objectsAround(MAP, at.x, at.y);

      // From scratch: the landed tiles of the footprint in its order; an id stands where it was first listed and
      // carries what the last tile listing it says.
      const sources = keysOf(at.x, at.y).filter((key) => gateway.landed.has(key) && bodies.get(key).length > 0);
      const expected = new Map();
      for (const key of sources) for (const object of bodies.get(key)) expected.set(object.id, object);
      assert.deepEqual(list, [...expected.values()], `step ${step}`);
      // 22.10 (7.34): a placement the list before held under this id with equal fields is that same object.
      if (previousList) {
        const before = new Map(previousList.map((object) => [object.id, object]));
        for (const object of list) {
          const earlier = before.get(object.id);
          if (earlier && sameEnvironmentPlacement(earlier, object)) assert.strictEqual(object, earlier, `step ${step}, id ${object.id}`);
        }
      }
      const same = previousList !== undefined && sources.length === previousSources.length
        && sources.every((key, index) => key === previousSources[index]);
      if (same) {
        assert.strictEqual(list, previousList, `step ${step}: the same tiles are the same list`);
        reused++;
      } else if (previousList !== undefined) {
        assert.notStrictEqual(list, previousList, `step ${step}: other tiles are another list`);
        merged++;
      }
      previousList = list;
      previousSources = sources;
    }
    assert.ok(reused >= 30 && merged >= 30, `the walk exercised both: ${reused} kept, ${merged} merged`);
    assert.ok(gateway.landed.size >= 20, `most tiles landed: ${gateway.landed.size}`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
