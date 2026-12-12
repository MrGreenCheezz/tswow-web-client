import assert from "node:assert/strict";
import test from "node:test";
import { EnvironmentGridIndex } from "../dist/code/browser/environment/EnvironmentGridIndex.js";
import { EnvironmentSegmentIndex } from "../dist/code/browser/environment/EnvironmentSegmentIndex.js";
import {
  ENVIRONMENT_SPATIAL_MAX_CELLS_PER_OBJECT,
  ENVIRONMENT_SPATIAL_MAX_INDEX_ENTRIES,
} from "../dist/code/browser/environment/EnvironmentSpatialIndex.js";

// 13.12 (12.11, ENV-1): the index over a list that came in runs keeps a grid index a run. Its answers are those of
// one grid index over the whole list: the same pool in the same order, the same visit counts, the same frozen
// result while the query's cell rectangle holds.

function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function placement(id, x, y, extra = {}) {
  return { id, kind: "m2", name: `World\\Object${id}.m2`, x, y, z: 0, rotationX: 0, rotationY: 0, rotationZ: 0, scale: 1, ...extra };
}

/** Points, boxes, boxes too wide for the cells, boxes inside out and placements without a place. */
function world(seed) {
  const next = random(seed);
  const objects = [];
  const spread = next() < 0.2 ? 5e8 : 3000; // a fifth of the worlds reach past the packed cell keys
  for (let index = 0, count = 20 + Math.floor(next() * 600); index < count; index++) {
    const x = (next() - 0.5) * spread, y = (next() - 0.5) * spread;
    const roll = next();
    if (roll < 0.04) objects.push(placement(index, Number.NaN, y));
    else if (roll < 0.25) {
      const w = next() < 0.1 ? 128 * 40 : next() * 400, h = next() < 0.1 ? 128 * 40 : next() * 400;
      objects.push(placement(index, x, y, { bounds: { minX: x - w, maxX: x + w, minY: y - h, maxY: y + h, minZ: 0, maxZ: 1 } }));
    } else if (roll < 0.28) {
      objects.push(placement(index, x, y, { bounds: { minX: x + 1, maxX: x, minY: y, maxY: y + 1, minZ: 0, maxZ: 1 } }));
    } else objects.push(placement(index, x, y));
  }
  return objects;
}

/** The list cut into runs at random places; now and then a run of one, or an empty one. */
function cut(objects, next) {
  const runs = [];
  for (let at = 0; at < objects.length;) {
    const length = next() < 0.15 ? 1 : 1 + Math.floor(next() * 120);
    runs.push(objects.slice(at, at + length));
    at += length;
    if (next() < 0.1) runs.push([]);
  }
  return runs;
}

function same(actual, expected, label) {
  assert.equal(actual.visitedCells, expected.visitedCells, `${label}: visitedCells`);
  assert.equal(actual.visitedEntries, expected.visitedEntries, `${label}: visitedEntries`);
  assert.equal(actual.objects.length, expected.objects.length, `${label}: pool size`);
  for (let index = 0; index < expected.objects.length; index++) {
    assert.equal(actual.objects[index], expected.objects[index], `${label}: pool order at ${index}`);
  }
  assert.ok(Object.isFrozen(actual) && Object.isFrozen(actual.objects), `${label}: frozen`);
}

test("every query equals one grid index over the whole list, over 200 random lists cut into runs", () => {
  let narrowed = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const next = random(seed * 7919);
    const objects = world(seed);
    const whole = new EnvironmentGridIndex(objects);
    const index = EnvironmentSegmentIndex.over(cut(objects, next), new WeakMap());
    assert.ok(index, `seed ${seed}: far from the cap`);
    for (let query = 0; query < 25; query++) {
      const x = query === 0 ? Number.NaN : (next() - 0.5) * (seed % 5 === 0 ? 5e8 : 3000);
      const y = (next() - 0.5) * 3000;
      const range = [0, 10, 400, 810, -1, 1e9, Number.POSITIVE_INFINITY][query % 7];
      const expected = whole.queryCached(x, y, range);
      same(index.queryCached(x, y, range), expected, `seed ${seed} query ${query}`);
      if (expected.objects.length > 0 && expected.objects.length < objects.length) narrowed++;
    }
  }
  assert.ok(narrowed > 1000, `real narrowing occurs (${narrowed} partial pools)`);
});

test("the result is kept while the cell rectangle holds; a query answered with everything is not kept", () => {
  const objects = world(42).filter((object) => Math.abs(object.x) < 3000);
  const whole = new EnvironmentGridIndex(objects);
  const index = EnvironmentSegmentIndex.over(cut(objects, random(5)), new WeakMap());
  const first = index.queryCached(100, 100, 400);
  assert.equal(index.queryCached(101, 99, 400), first, "same rectangle: the same result object");
  same(first, whole.queryCached(100, 100, 400), "kept pool");
  const moved = index.queryCached(100 + 128, 100, 400);
  assert.notEqual(moved, first, "another rectangle: another result");
  same(moved, whole.queryCached(100 + 128, 100, 400), "moved pool");

  const everything = index.queryCached(Number.NaN, 0, 400);
  same(everything, whole.queryCached(Number.NaN, 0, 400), "bad query");
  assert.equal(everything.objects.length, objects.length);
  assert.notEqual(index.queryCached(Number.NaN, 0, 400), everything, "answered anew each time, as the grid index does");
  same(index.queryCached(100 + 128, 100, 400), moved, "and the rectangle after it is answered from scratch, equal");
});

test("an index over mostly the same runs builds a part only for the run that is new", () => {
  const next = random(77);
  const objects = world(77).filter((object) => Math.abs(object.x) < 3000);
  const runs = cut(objects, next).filter((run) => run.length > 0);
  assert.ok(runs.length >= 4);
  const parts = new WeakMap();
  const before = EnvironmentSegmentIndex.over(runs, parts);
  before.queryCached(0, 0, 810);
  const kept = runs.map((run) => parts.get(run));
  assert.ok(kept.every((part) => part instanceof EnvironmentGridIndex));

  // One run goes, one comes: a tile left the footprint and another landed.
  const landed = [placement("new-1", 10, 10), placement("new-2", -700, 300, { bounds: { minX: -900, maxX: -500, minY: 100, maxY: 500, minZ: 0, maxZ: 1 } })];
  const after = [...runs.slice(0, 2), landed, ...runs.slice(3)];
  const index = EnvironmentSegmentIndex.over(after, parts);
  after.forEach((run, at) => {
    if (run !== landed) assert.strictEqual(parts.get(run), kept[runs.indexOf(run)], `run ${at} kept its part`);
  });
  assert.ok(parts.get(landed) instanceof EnvironmentGridIndex);
  const whole = new EnvironmentGridIndex(after.flat());
  for (const [x, y, range] of [[0, 0, 810], [0, 0, 400], [-600, 250, 100], [2000, -2000, 810]]) {
    same(index.queryCached(x, y, range), whole.queryCached(x, y, range), `after the change ${x},${y},${range}`);
  }
});

test("near the cap on entries the list is left to one index", () => {
  // Cell-aligned boxes of exactly the per-object limit: the entries are a known number.
  const span = Math.sqrt(ENVIRONMENT_SPATIAL_MAX_CELLS_PER_OBJECT) * 128;
  const box = (index) => {
    const x = (index % 7) * 128, y = Math.floor(index / 7) * 128;
    return placement(index, x, y, { bounds: { minX: x, maxX: x + span - 1, minY: y, maxY: y + span - 1, minZ: 0, maxZ: 1 } });
  };
  const fits = ENVIRONMENT_SPATIAL_MAX_INDEX_ENTRIES / ENVIRONMENT_SPATIAL_MAX_CELLS_PER_OBJECT - 1;
  const under = Array.from({ length: fits }, (_, index) => box(index));
  const runs = [under.slice(0, 300), under.slice(300, 301), under.slice(301)];
  const index = EnvironmentSegmentIndex.over(runs, new WeakMap());
  assert.ok(index, "a whole placement's cells under the cap: the parts answer");
  const whole = new EnvironmentGridIndex(under);
  for (const [x, y, range] of [[0, 0, 1], [3000, 3000, 2000], [1e6, 1e6, 1]]) {
    same(index.queryCached(x, y, range), whole.queryCached(x, y, range), `under the cap ${x},${y},${range}`);
  }

  // One box more and an index over the whole list could reach the cap, where what falls back depends on the order
  // along the list: the parts do not answer.
  const over = [...runs, [box(fits)]];
  assert.equal(EnvironmentSegmentIndex.over(over, new WeakMap()), undefined);
});
