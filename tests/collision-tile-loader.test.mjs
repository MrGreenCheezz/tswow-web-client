// 13.12 (12.11, ENV-18): collision tiles come through a worker that asks the gateway itself and hands the tile
// over flat (src/browser/game/CollisionTilePack.ts, CollisionTileLoader.ts). What is held here:
//  - the flat layout gives back the objects `JSON.parse` gives, value for value and key for key, and refuses to
//    carry anything it could not give back;
//  - the gateway's own spawn records are of the shape that packs;
//  - the worker answers for a tile that came and for an authored absence, and for nothing else;
//  - whatever the worker cannot do, the page does its own way, and a tile is never lost to the worker.
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  COLLISION_TILE_NUMBERS, INVALID_COLLISION_TILE, answerCollisionTileRequest, packCollisionTile, parseCollisionTile,
  unpackCollisionTile,
} from "../dist/code/browser/game/CollisionTilePack.js";
import { CollisionTileLoader, loadCollisionTileHere } from "../dist/code/browser/game/CollisionTileLoader.js";
import { CollisionSource } from "../dist/code/browser/game/CollisionSource.js";
import { parseVMapTile } from "../dist/code/gateway/VMapProtocol.js";
import { PacketWriter } from "../dist/code/protocol/index.js";

let vmapsDirectory;
try {
  vmapsDirectory = (await import("../tools/paths.mjs")).vmapsDirectory();
} catch {
  vmapsDirectory = undefined;
}
const withDataset = { skip: vmapsDirectory && existsSync(vmapsDirectory) ? false : "no tswow dataset on this machine" };

const encoder = new TextEncoder();
const bytesOf = (value) => encoder.encode(typeof value === "string" ? value : JSON.stringify(value)).buffer;
const turn = () => new Promise((resolve) => setImmediate(resolve));

/** A placement as the gateway writes it. */
function placement(id, extra = {}) {
  return { id, kind: "m2", name: `Tree${id % 3}.m2`, x: id * 1.5, y: -id * 0.25, z: 3, rotationX: 0, rotationY: 90, rotationZ: 0.5, scale: 1, ...extra };
}
const box = { minX: -1, minY: -2, minZ: -3, maxX: 1, maxY: 2, maxZ: 3 };

/** The same keys in the same order, all the way down — `deepStrictEqual` does not look at the order. */
function assertSameKeys(actual, expected, label) {
  assert.equal(actual.length, expected.length, label);
  for (let index = 0; index < expected.length; index++) {
    assert.deepEqual(Object.keys(actual[index]), Object.keys(expected[index]), `${label}: keys of ${index}`);
    if (expected[index].bounds) assert.deepEqual(Object.keys(actual[index].bounds), Object.keys(expected[index].bounds), `${label}: box keys of ${index}`);
  }
}

test("a packed tile unpacks to the objects JSON.parse gives, value for value and key for key", () => {
  const text = `[${[
    JSON.stringify(placement(1)),
    JSON.stringify(placement(2, { kind: "wmo", name: "World\\wmo\\Inn.wmo", bounds: box })),
    // Numbers JSON can spell and a float32 cannot hold; minus zero; a number past the doubles.
    `{"id":4294967295,"kind":"m2","name":"","x":17066.666656,"y":-0,"z":1e999,"rotationX":0.1,"rotationY":-1e-320,"rotationZ":123456789.123456789,"scale":-1e999}`,
    JSON.stringify(placement(3, { name: "Дерево.m2", bounds: { minX: 0.1, minY: 0.2, minZ: 0.3, maxX: 1e300, maxY: -0, maxZ: 5 } })),
    JSON.stringify(placement(4)), JSON.stringify(placement(7)),
  ].join(",")}]`.replace('"maxY":0', '"maxY":-0');
  const parsed = JSON.parse(text);
  assert.ok(Object.is(parsed[2].y, -0) && parsed[2].z === Infinity && parsed[2].scale === -Infinity, "the fixture carries the odd numbers");
  const packed = packCollisionTile(parsed);
  assert.ok(packed, "a tile of placements packs");
  assert.equal(packed.count, 6);
  assert.equal(packed.numbers.length, 6 * COLLISION_TILE_NUMBERS);
  // Trees 1, 4 and 7 share one name: a name is listed once.
  assert.deepEqual(packed.names, ["Tree1.m2", "World\\wmo\\Inn.wmo", "", "Дерево.m2"]);
  const unpacked = unpackCollisionTile(packed);
  assert.deepStrictEqual(unpacked, parsed);
  assertSameKeys(unpacked, parsed, "the fixture");
  assert.ok(Object.is(unpacked[2].y, -0), "minus zero stays minus zero");
  // Through a real crossing: the buffers are moved, the rest is cloned.
  const crossed = structuredClone(packed, { transfer: [packed.numbers.buffer, packed.flags.buffer, packed.nameIndex.buffer] });
  assert.equal(packed.numbers.byteLength, 0, "the layout's buffers are given away");
  assert.deepStrictEqual(unpackCollisionTile(crossed), parsed);

  const empty = packCollisionTile([]);
  assert.ok(empty && empty.count === 0);
  assert.deepStrictEqual(unpackCollisionTile(empty), []);
});

test("a tile with anything the layout cannot give back is not packed at all", () => {
  const good = placement(1, { bounds: box });
  assert.ok(packCollisionTile([good]), "the base record packs");
  const without = (key) => { const copy = { ...good }; delete copy[key]; return copy; };
  const odd = {
    "a key more": { ...good, interior: true },
    "a doodad set": { ...good, doodadSet: 2 },
    "no id": without("id"), "no name": without("name"), "no kind": without("kind"), "no scale": without("scale"),
    "a null number": { ...good, z: null },
    "a number as text": { ...good, x: "1" },
    "another kind": { ...good, kind: "gameobject" },
    "a name that is not text": { ...good, name: 7 },
    "a null box": { ...good, bounds: null },
    "a box that is a list": { ...good, bounds: [0, 0, 0, 1, 1, 1] },
    "a box with a key more": { ...good, bounds: { ...box, radius: 1 } },
    "a box with a key less": { ...good, bounds: { minX: 0, minY: 0, minZ: 0, maxX: 1, maxY: 1 } },
    "a box with text in it": { ...good, bounds: { ...box, maxZ: "3" } },
    "a box key that is there and undefined": { ...placement(1), bounds: undefined },
    "null": null, "a list": [1, 2], "a number": 5, "text": "tree",
    "an own __proto__ key": JSON.parse(`{"__proto__":{"id":1},${JSON.stringify(placement(1)).slice(1)}`),
  };
  for (const [label, value] of Object.entries(odd)) {
    assert.equal(packCollisionTile([value]), undefined, label);
    assert.equal(packCollisionTile([good, value, good]), undefined, `${label}, among good ones`);
  }
  // What unpacking is handed is checked too: it came from another thread.
  const packed = packCollisionTile([good, placement(2)]);
  for (const broken of [
    { ...packed, count: 3 }, { ...packed, count: -1 }, { ...packed, count: 1.5 }, { ...packed, numbers: packed.numbers.subarray(1) },
    { ...packed, flags: new Uint8Array(1) }, { ...packed, nameIndex: new Uint32Array([0, 9]) }, { ...packed, names: "Tree1.m2" },
    { ...packed, names: [1, 2] }, { ...packed, numbers: Array.from(packed.numbers) },
  ]) assert.throws(() => unpackCollisionTile(broken), /invalid tile/);
});

test("the gateway's own spawn records are of the shape that packs", () => {
  // Two spawns as the vmap extractor writes them — one with a box, one without — read by the gateway's parser,
  // written the way its route writes them, and carried flat. A field added to the spawn record without a place in
  // the layout fails here rather than quietly sending every tile across as a structured clone.
  const WORLD_MID = 0.5 * 64 * 533.33333333;
  const tree = encoder.encode("ExampleTree.m2");
  const inn = encoder.encode("Inn.wmo\0");
  const tile = new PacketWriter().bytes(encoder.encode("VMAP_4.8")).u32(2)
    .u32(5).u16(7).u32(123).f32(WORLD_MID - 100).f32(WORLD_MID - 200).f32(3).f32(0).f32(0).f32(45).f32(1)
    .f32(WORLD_MID - 102).f32(WORLD_MID - 203).f32(1).f32(WORLD_MID - 98).f32(WORLD_MID - 197).f32(9)
    .u32(tree.byteLength).bytes(tree).u32(42)
    .u32(0).u16(0).u32(124).f32(WORLD_MID - 10).f32(WORLD_MID - 20).f32(0.1).f32(1).f32(2).f32(3).f32(0.7)
    .u32(inn.byteLength).bytes(inn).u32(43)
    .toUint8Array();
  const text = JSON.stringify(parseVMapTile(tile));
  const parsed = JSON.parse(text);
  assert.deepEqual(parsed.map((object) => [object.kind, object.name, "bounds" in object]), [["m2", "ExampleTree.m2", true], ["wmo", "Inn.wmo", false]]);
  const packed = packCollisionTile(parsed);
  assert.ok(packed, "the route's records pack");
  const unpacked = unpackCollisionTile(packed);
  assert.deepStrictEqual(unpacked, parsed);
  assertSameKeys(unpacked, parsed, "the route's records");
});

test("real tiles of the dataset pack and come back as they were read", withDataset, async () => {
  // Elwynn and Stormwind (the largest tiles there are), Orgrimmar, Dalaran, and a tile with nothing but a few trees.
  const files = ["000_32_49.vmtile", "000_31_49.vmtile", "000_31_48.vmtile", "001_40_29.vmtile", "571_20_30.vmtile", "000_32_50.vmtile"];
  let read = 0;
  let placements = 0;
  for (const file of files) {
    const path = join(vmapsDirectory, file);
    if (!existsSync(path)) continue;
    const text = JSON.stringify(parseVMapTile(new Uint8Array(await readFile(path))));
    const parsed = JSON.parse(text);
    const packed = packCollisionTile(parseCollisionTile(bytesOf(text)));
    assert.ok(packed, `${file} packs`);
    const unpacked = unpackCollisionTile(packed);
    assert.deepStrictEqual(unpacked, parsed, file);
    assertSameKeys(unpacked, parsed, file);
    assert.ok(packed.names.length <= parsed.length && new Set(packed.names).size === packed.names.length, `${file}: each name once`);
    read++;
    placements += parsed.length;
  }
  assert.ok(read >= 3 && placements > 5000, `${read} tiles, ${placements} placements`);
});

test("the worker answers for a tile that came and an authored absence, and hands everything else back", async () => {
  const tile = [placement(1), placement(2, { kind: "wmo", bounds: box })];
  const asked = [];
  const gateway = (answers) => async (url) => { asked.push(url); return answers[url](); };
  const doFetch = gateway({
    "/tile": () => new Response(JSON.stringify(tile), { status: 200 }),
    "/none": () => new Response(null, { status: 204 }),
    "/missing": () => new Response("no such tile", { status: 404 }),
    "/refused": () => new Response(JSON.stringify({ error: "patch chain changed" }), { status: 409 }),
    "/broken": () => new Response("oops", { status: 500 }),
    "/down": () => { throw new TypeError("Failed to fetch"); },
    "/garbage": () => new Response("[{", { status: 200 }),
    "/object": () => new Response(`{"objects":[]}`, { status: 200 }),
    "/odd": () => new Response(JSON.stringify([placement(1), { ...placement(2), interior: true }]), { status: 200 }),
    "/nothing": () => new Response("[]", { status: 200 }),
  });

  const came = await answerCollisionTileRequest({ id: 7, url: "/tile" }, doFetch);
  assert.equal(came.message.id, 7);
  assert.deepStrictEqual(unpackCollisionTile(came.message.packed), tile);
  const { numbers, flags, nameIndex } = came.message.packed;
  assert.deepEqual(came.transfer, [numbers.buffer, flags.buffer, nameIndex.buffer], "the three buffers are moved, not copied");

  assert.deepEqual(await answerCollisionTileRequest({ id: 1, url: "/none" }, doFetch), { message: { id: 1, empty: true }, transfer: [] });
  assert.deepEqual(await answerCollisionTileRequest({ id: 2, url: "/missing" }, doFetch), { message: { id: 2, empty: true }, transfer: [] });
  const nothing = await answerCollisionTileRequest({ id: 3, url: "/nothing" }, doFetch);
  assert.deepStrictEqual(unpackCollisionTile(nothing.message.packed), [], "an empty list is a tile, not an absence");

  // A tile the layout cannot carry crosses as it was read.
  const odd = await answerCollisionTileRequest({ id: 4, url: "/odd" }, doFetch);
  assert.deepEqual(odd, { message: { id: 4, objects: [placement(1), { ...placement(2), interior: true }] }, transfer: [] });

  for (const [url, reason] of [
    ["/refused", /returned 409/], ["/broken", /returned 500/], ["/down", /Failed to fetch/], ["/garbage", /JSON/],
    ["/object", new RegExp(INVALID_COLLISION_TILE)],
  ]) {
    const answer = await answerCollisionTileRequest({ id: 9, url }, doFetch);
    assert.deepEqual(Object.keys(answer.message), ["id", "failed"], url);
    assert.match(answer.message.failed, reason, url);
    assert.deepEqual(answer.transfer, []);
  }
  assert.equal(asked.length, 10, "one request a tile");
});

/**
 * A worker in this thread: it answers as CollisionTile.worker.ts does, through the function that file calls, and
 * every message crosses as a real one would — cloned, its buffers moved. `gateway(url)` is the worker's own
 * `fetch`; the page's is `globalThis.fetch`, so a test sees which of the two asked.
 */
function fakeWorker(gateway, options = {}) {
  const worker = {
    onmessage: null, onerror: null, onmessageerror: null, terminated: false, received: [],
    postMessage(request) {
      worker.received.push(request);
      if (options.silent) return;
      void answerCollisionTileRequest(structuredClone(request), gateway).then(({ message, transfer }) => {
        if (worker.terminated) return;
        const sent = options.rewrite ? options.rewrite(message) : message;
        worker.onmessage?.({ data: sent === message ? structuredClone(message, { transfer }) : sent });
      });
    },
    terminate() { worker.terminated = true; },
  };
  return worker;
}

/** `globalThis.fetch` replaced for one test; `calls` is what the page itself asked for. */
function pageFetch(t, answer) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input) => { calls.push(String(input)); return answer(String(input)); };
  t.after(() => { globalThis.fetch = original; });
  return calls;
}

test("with no worker to be had the page loads the tile its own way", async (t) => {
  const tile = [placement(1)];
  const calls = pageFetch(t, (url) => url.endsWith("/none") ? new Response(null, { status: 204 })
    : url.endsWith("/broken") ? new Response("oops", { status: 503 })
    : url.endsWith("/object") ? new Response("{}", { status: 200 })
    : new Response(JSON.stringify(tile), { status: 200 }));
  assert.equal(typeof Worker, "undefined", "Node has no Worker of the page's kind");
  const loader = new CollisionTileLoader();
  assert.equal(loader.offThread, false);
  assert.deepStrictEqual(await loader.load("http://gateway/tile"), tile);
  assert.equal(await loader.load("http://gateway/none"), null);
  await assert.rejects(loader.load("http://gateway/broken"), /VMAP tile gateway returned 503/);
  await assert.rejects(loader.load("http://gateway/object"), new RegExp(INVALID_COLLISION_TILE));
  assert.equal(calls.length, 4);

  // A tile nobody wants any more is not read: the answer's head is enough to know.
  let read = false;
  globalThis.fetch = async () => ({ status: 200, ok: true, json: async () => { read = true; return tile; } });
  await assert.rejects(loadCollisionTileHere("http://gateway/tile", () => true), { name: "AbortError" });
  assert.equal(read, false);
  assert.deepStrictEqual(await loadCollisionTileHere("http://gateway/tile", () => false), tile);

  // A factory that cannot make a worker, by answering nothing or by throwing, is the same case.
  for (const factory of [() => undefined, () => { throw new Error("workers are blocked"); }]) {
    let made = 0;
    const blocked = new CollisionTileLoader(() => { made++; return factory(); });
    assert.deepStrictEqual(await blocked.load("http://gateway/tile"), tile);
    assert.deepStrictEqual(await blocked.load("http://gateway/tile"), tile);
    assert.equal(made, 1, "it is not tried again for every tile");
    assert.equal(blocked.offThread, false);
  }
});

test("through a worker the page gets the same tiles and asks the gateway for none of them itself", async (t) => {
  const tiles = {
    "http://gateway/a": [placement(1), placement(2, { kind: "wmo", bounds: box })],
    "http://gateway/b": [placement(3)],
    "http://gateway/odd": [{ ...placement(4), interior: true }],
  };
  const gateway = async (url) => url in tiles ? new Response(JSON.stringify(tiles[url]), { status: 200 }) : new Response(null, { status: 404 });
  const calls = pageFetch(t, () => { throw new Error("the page must not ask"); });
  const workers = [];
  const loader = new CollisionTileLoader(() => { const worker = fakeWorker(gateway); workers.push(worker); return worker; });
  assert.equal(loader.offThread, true);
  const [a, b, odd, none] = await Promise.all([
    loader.load("http://gateway/a"), loader.load("http://gateway/b"), loader.load("http://gateway/odd"), loader.load("http://gateway/none"),
  ]);
  assert.deepStrictEqual(a, tiles["http://gateway/a"]);
  assert.deepStrictEqual(b, tiles["http://gateway/b"]);
  assert.deepStrictEqual(odd, tiles["http://gateway/odd"]);
  assert.equal(none, null);
  assert.equal(workers.length, 1, "one worker for every tile in flight");
  assert.deepEqual(workers[0].received.map((request) => request.url), Object.keys(tiles).concat("http://gateway/none"));
  assert.equal(calls.length, 0);
  // An answer nobody is waiting for is ignored.
  workers[0].onmessage({ data: { id: 999, empty: true } });
  workers[0].onmessage({ data: undefined });
  assert.equal(loader.offThread, true);
});

test("a tile the worker could not get is asked for by the page, which meets the failure as it always did", async (t) => {
  const tile = [placement(1)];
  const state = { "http://gateway/refused": 409, "http://gateway/down": "throw", "http://gateway/garbage": "[{", "http://gateway/flaky": 500 };
  const gateway = async (url) => {
    const kind = state[url];
    if (kind === "throw") throw new TypeError("Failed to fetch");
    if (typeof kind === "string") return new Response(kind, { status: 200 });
    return new Response("refused", { status: kind });
  };
  const calls = pageFetch(t, (url) => {
    if (url.endsWith("/flaky")) return new Response(JSON.stringify(tile), { status: 200 }); // It answers the second time.
    const kind = state[url];
    if (kind === "throw") throw new TypeError("Failed to fetch");
    if (typeof kind === "string") return new Response(kind, { status: 200 });
    return new Response("refused", { status: kind });
  });
  const loader = new CollisionTileLoader(() => fakeWorker(gateway));
  await assert.rejects(loader.load("http://gateway/refused"), /VMAP tile gateway returned 409/);
  assert.deepEqual(calls, ["http://gateway/refused"], "the 409 passed through the page's own fetch, where the patch watch sits");
  await assert.rejects(loader.load("http://gateway/down"), /Failed to fetch/);
  await assert.rejects(loader.load("http://gateway/garbage"), SyntaxError);
  assert.deepStrictEqual(await loader.load("http://gateway/flaky"), tile);
  assert.equal(calls.length, 4);
  assert.equal(loader.offThread, true, "a tile that failed is not the worker failing");
});

test("a worker that fails loses no tile: those in flight and every later one are loaded by the page", async (t) => {
  const tile = [placement(1), placement(2)];
  const calls = pageFetch(t, () => new Response(JSON.stringify(tile), { status: 200 }));
  for (const [label, fail] of [
    ["an error event", (worker) => worker.onerror({ message: "script failed" })],
    ["a message that cannot be read", (worker) => worker.onmessageerror({})],
    ["a tile of the wrong size", (worker) => worker.onmessage({ data: { id: 1, packed: { count: 5, numbers: new Float64Array(3), flags: new Uint8Array(5), nameIndex: new Uint32Array(5), names: [] } } })],
    ["an answer of no known kind", (worker) => worker.onmessage({ data: { id: 2, tile: [] } })],
  ]) {
    calls.length = 0;
    const workers = [];
    const loader = new CollisionTileLoader(() => { const worker = fakeWorker(undefined, { silent: true }); workers.push(worker); return worker; });
    const first = loader.load("http://gateway/a");
    const second = loader.load("http://gateway/b");
    await turn();
    assert.equal(calls.length, 0, label);
    fail(workers[0]);
    assert.deepStrictEqual(await first, tile, label);
    assert.deepStrictEqual(await second, tile, label);
    assert.deepEqual(calls.sort(), ["http://gateway/a", "http://gateway/b"], label);
    assert.equal(workers[0].terminated, true, label);
    assert.equal(loader.offThread, false, label);
    assert.deepStrictEqual(await loader.load("http://gateway/c"), tile, label);
    assert.equal(workers.length, 1, `${label}: a worker that failed is not started again`);
    assert.equal(calls.length, 3, label);
  }

  // A worker that cannot be posted to: the tile goes the page's way at once.
  calls.length = 0;
  const deaf = new CollisionTileLoader(() => ({ ...fakeWorker(undefined, { silent: true }), postMessage() { throw new Error("DataCloneError"); } }));
  assert.deepStrictEqual(await deaf.load("http://gateway/a"), tile);
  assert.deepEqual(calls, ["http://gateway/a"]);
});

test("leaving the world refuses the tiles in flight and the next world starts a worker of its own", async (t) => {
  const tile = [placement(1)];
  const calls = pageFetch(t, () => { throw new Error("the page must not ask"); });
  const workers = [];
  let silent = true;
  const loader = new CollisionTileLoader(() => {
    const worker = fakeWorker(async () => new Response(JSON.stringify(tile), { status: 200 }), { silent });
    workers.push(worker);
    return worker;
  });
  const pending = loader.load("http://gateway/a");
  loader.dispose();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(workers[0].terminated, true);
  assert.equal(workers[0].onmessage, null, "a late answer has nowhere to land");
  silent = false;
  assert.deepStrictEqual(await loader.load("http://gateway/a"), tile);
  assert.equal(workers.length, 2);
  assert.equal(loader.offThread, true);
  assert.equal(calls.length, 0);
});

/* --- The collision source over the loader ---------------------------------------------------------------------- */

test("the collision source holds the same tiles whether a worker brought them or the page did", async (t) => {
  // One tile with two placements, every other tile authored empty; the models never answer, so what the source
  // asks its model client for is exactly what the tiles told it.
  const placements = [placement(1, { name: "Inn.wmo", kind: "wmo", x: 0, y: 0 }), placement(2, { name: "Lamp.m2", x: 1, y: 1 })];
  const answer = (url) => /\/environment\/1\/3[12]\/3[12](\?|$)/.test(url)
    ? new Response(JSON.stringify(placements), { status: 200 }) : new Response(null, { status: 204 });
  const run = async (options, pageCalls) => {
    const source = new CollisionSource("ws://localhost:1234/world", options);
    const asked = new Set();
    const spelled = [];
    source.models.model = (name) => { asked.add(name); return undefined; };
    source.models.isResolved = () => false;
    source.models.preferSpelling = (name) => { spelled.push(name); };
    source.refresh(1, 0, 0);
    assert.equal(source.isReady(1, 0, 0), false, "nothing has landed yet");
    for (let wait = 0; wait < 5; wait++) await turn();
    source.refresh(1, 0, 0);
    source.isReady(1, 0, 0);
    const stats = source.stats;
    return { asked: [...asked].sort(), spelled: [...new Set(spelled)], success: stats.success, error: stats.error, pageCalls: pageCalls.length };
  };

  const calls = pageFetch(t, answer);
  const byPage = await run({}, calls);
  assert.deepEqual(byPage.asked, ["Inn.wmo", "Lamp.m2"]);
  assert.deepEqual(byPage.spelled, ["Inn.wmo"], "a building's spelling is the tile's");
  assert.ok(byPage.success >= 1 && byPage.error === 0 && byPage.pageCalls >= 1);

  calls.length = 0;
  const workers = [];
  const byWorker = await run({ tileWorker: () => { const worker = fakeWorker(async (url) => answer(url)); workers.push(worker); return worker; } }, calls);
  assert.equal(byWorker.pageCalls, 0, "the page asked the gateway for no tile");
  assert.deepEqual({ ...byWorker, pageCalls: byPage.pageCalls }, byPage);
  assert.equal(workers.length, 1);
  assert.equal(workers[0].received.length, byPage.pageCalls, "the worker was asked for the tiles the page used to ask for");
  assert.ok(workers[0].received.every((request) => request.url.startsWith("http://localhost:1234/environment/1/")));
});

test("a tile that lands after the world is left writes nothing, and leaving stops the worker", async (t) => {
  pageFetch(t, () => { throw new Error("the page must not ask"); });
  const workers = [];
  const release = [];
  const tileWorker = () => {
    const worker = fakeWorker(async () => { await new Promise((resolve) => release.push(resolve)); return new Response(JSON.stringify([placement(1)]), { status: 200 }); });
    workers.push(worker);
    return worker;
  };
  const source = new CollisionSource("ws://localhost:1234/world", { tileWorker });
  const statuses = [];
  source.onStatus = (message, error) => statuses.push([message, error]);
  source.refresh(1, 0, 0);
  assert.ok(source.stats.pending > 0);
  source.dispose();
  assert.equal(workers[0].terminated, true);
  for (const resolve of release) resolve();
  for (let wait = 0; wait < 5; wait++) await turn();
  assert.deepEqual(source.stats, { pending: 0, success: 0, error: 0, generation: source.stats.generation });
  assert.deepEqual(statuses.filter(([, error]) => error), [], "a refused tile of a world that is gone is not an error to show");
  // The same source entered again loads its tiles through a new worker.
  source.refresh(1, 0, 0);
  for (const resolve of release) resolve();
  for (let wait = 0; wait < 5; wait++) await turn();
  for (const resolve of release) resolve();
  for (let wait = 0; wait < 5; wait++) await turn();
  assert.equal(workers.length, 2);
  assert.ok(source.stats.success >= 1, "the next world's tiles land");
});
