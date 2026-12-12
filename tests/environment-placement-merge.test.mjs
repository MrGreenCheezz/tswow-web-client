import assert from "node:assert/strict";
import test from "node:test";
import {
  EnvironmentPlacementMerge,
  environmentListSegments,
  mergePlacementsFromScratch,
} from "../dist/code/browser/environment/EnvironmentPlacementMerge.js";

// 13.12 (12.11, ENV-1): the placement list is kept up to date tile by tile. Whatever comes and goes, it is the list
// the rule gives over every placement of every tile — the same objects in the same order — and it comes in runs
// that add up to it.

function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const placement = (id, extra = {}) => ({
  id, kind: "m2", name: `World\\Object${id}.m2`, x: id, y: -id, z: 0, rotationX: 0, rotationY: 0, rotationZ: 0, scale: 1, ...extra,
});

/** Tiles in footprint order: placements of their own, ids several tiles list (equal or not), tiles with nothing. */
function universe(next, count) {
  const tiles = [];
  let id = 1;
  for (let index = 0; index < count; index++) {
    const tile = [];
    for (let own = Math.floor(next() * 7); own > 0; own--) tile.push(placement(id++));
    tiles.push(tile);
  }
  for (let shared = 0; shared < count; shared++) {
    const differ = next() < 0.3;
    tiles.filter(() => next() < 0.3).forEach((tile, copy) => {
      tile.splice(Math.floor(next() * (tile.length + 1)), 0, placement(10_000 + shared, differ ? { z: copy } : {}));
    });
  }
  return tiles;
}

function assertSameList(actual, expected, label) {
  assert.equal(actual.length, expected.length, `${label}: length`);
  for (let index = 0; index < expected.length; index++) {
    assert.strictEqual(actual[index], expected[index], `${label}: the object at ${index} (id ${expected[index].id})`);
  }
}

function assertRuns(list, label) {
  const runs = environmentListSegments(list);
  assert.ok(runs, `${label}: the list came in runs`);
  assertSameList(runs.flat(), list, `${label}: the runs add up to the list`);
  assert.ok(runs.every((run) => run.length > 0), `${label}: no empty run`);
}

/** Walk: tiles come, go and are loaded again; after each step the list is compared with the rule's. */
function walk(seed, tiles, steps, check) {
  const next = random(seed);
  const merge = new EnvironmentPlacementMerge();
  const held = tiles.map(() => next() < 0.5);
  let previous;
  for (let step = 0; step < steps; step++) {
    const roll = next();
    if (roll < 0.1) {
      // The tile is loaded again: another array of equal placements.
      const at = Math.floor(next() * tiles.length);
      tiles[at] = tiles[at].map((object) => ({ ...object }));
    } else if (roll < 0.15) {
      for (let index = 0; index < tiles.length; index++) if (next() < 0.6) held[index] = !held[index];
    } else {
      for (let count = roll < 0.3 ? 2 + Math.floor(next() * 2) : 1; count > 0; count--) {
        const at = Math.floor(next() * tiles.length);
        held[at] = !held[at];
      }
    }
    const sources = tiles.filter((_, index) => held[index]);
    const list = merge.update(sources);
    previous = mergePlacementsFromScratch(sources, previous);
    assertSameList(list, [...previous.values()], `seed ${seed} step ${step}`);
    assert.strictEqual(merge.update(sources.slice()), list, `seed ${seed} step ${step}: the same tiles are the same list`);
    check?.(list, sources, `seed ${seed} step ${step}`);
  }
  return merge.counts;
}

test("whatever tiles come, go or are loaded again, the list is the rule's: the same objects in the same order", () => {
  let byTile = 0, fromScratch = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const next = random(seed * 104729);
    const counts = walk(seed, universe(next, 4 + Math.floor(next() * 22)), 250, assertRuns);
    byTile += counts.byTile;
    fromScratch += counts.fromScratch;
  }
  assert.ok(byTile > 5000, `most changes were taken tile by tile (${byTile})`);
  assert.ok(fromScratch > 500, `and the rule itself ran too (${fromScratch})`);
});

test("tiles that repeat each other by the dozen are settled the same way", () => {
  // Forty ids listed by three tiles each: more than the few a change usually has to settle.
  for (let seed = 1; seed <= 10; seed++) {
    const next = random(seed * 7919);
    const tiles = universe(next, 8);
    for (let id = 500; id < 540; id++) {
      for (const at of [1, 4, 6]) tiles[at].splice(Math.floor(next() * (tiles[at].length + 1)), 0, placement(id, id % 5 === 0 ? { z: at } : {}));
    }
    const counts = walk(seed, tiles, 200, assertRuns);
    assert.ok(counts.byTile > 50);
  }
});

test("a tile that lists an id twice is merged by the rule, and the list then has no runs", () => {
  for (let seed = 1; seed <= 10; seed++) {
    const next = random(seed * 31337);
    const tiles = universe(next, 9);
    const twice = [placement(701), placement(702), placement(701, { z: 5 }), placement(10_001)];
    tiles[3] = twice;
    let withIt = 0, without = 0;
    walk(seed, tiles, 200, (list, sources, label) => {
      // Loading the tile again keeps its shape: it is still the one with four placements, two under 701.
      const irregular = sources.some((tile) => tile.filter((object) => object.id === 701).length === 2);
      if (irregular) {
        withIt++;
        assert.equal(environmentListSegments(list), undefined, `${label}: no runs`);
      } else {
        without++;
        assertRuns(list, label);
      }
    });
    assert.ok(withIt > 20 && without > 20, `both states were walked (${withIt}, ${without})`);
  }
});

test("an equal placement keeps its object across a tile loaded again, until the list is reset", () => {
  const tile = [placement(1), placement(2)];
  const again = tile.map((object) => ({ ...object }));
  const merge = new EnvironmentPlacementMerge();
  const first = merge.update([tile]);
  assertSameList(first, tile, "first");
  assertSameList(merge.update([again]), tile, "loaded again: the objects the list had");

  merge.reset();
  assert.deepEqual(merge.update([]), []);
  assertSameList(merge.update([again]), again, "after a reset the list owes nothing to the one before");
});

test("a tile's own array is its run while no other tile lists its placements", () => {
  const a = [placement(1), placement(2)], b = [placement(3)], c = [placement(4), placement(2)];
  const merge = new EnvironmentPlacementMerge();
  merge.update([a]);
  const two = merge.update([a, b]);
  assert.deepEqual(environmentListSegments(two), [a, b]);
  assert.strictEqual(environmentListSegments(two)[0], a);
  assert.strictEqual(environmentListSegments(two)[1], b);

  // `c` lists placement 2 as well: `a` listed it first and keeps it, so the run of `c` is without it.
  const three = merge.update([a, b, c]);
  assert.deepEqual(three.map((object) => object.id), [1, 2, 3, 4]);
  const runs = environmentListSegments(three);
  assert.strictEqual(runs[0], a);
  assert.strictEqual(runs[1], b);
  assert.deepEqual(runs[2].map((object) => object.id), [4]);
  assert.strictEqual(three[1], a[1], "the placement the list had stays");

  // `a` leaves: placement 2 is now listed by `c` alone, and the list keeps the object it had for it.
  const after = merge.update([b, c]);
  assert.deepEqual(after.map((object) => object.id), [3, 4, 2]);
  assert.strictEqual(after[2], a[1]);
  assert.strictEqual(environmentListSegments(after)[0], b, "a run nothing touched is the array it was");
});

test("a run keeps its array when a tile that shared a placement with it comes or goes and the run holds the same", () => {
  // `first` lists the building before `second` and `third` do, so their runs are without it whoever else lists it.
  const building = placement(900);
  const first = [placement(1), building], second = [placement(2), { ...building }, placement(3)], third = [{ ...building }, placement(4)];
  const merge = new EnvironmentPlacementMerge();
  merge.update([first]);
  const two = merge.update([first, second]);
  const secondRun = environmentListSegments(two)[1];
  assert.deepEqual(secondRun.map((object) => object.id), [2, 3]);

  const three = merge.update([first, second, third]);
  assert.deepEqual(three.map((object) => object.id), [1, 900, 2, 3, 4]);
  assert.strictEqual(environmentListSegments(three)[0], first);
  assert.strictEqual(environmentListSegments(three)[1], secondRun, "the run of `second` holds what it held: the same array");

  const back = merge.update([first, second]);
  assert.strictEqual(environmentListSegments(back)[0], first);
  assert.strictEqual(environmentListSegments(back)[1], secondRun);
  assert.strictEqual(back[1], building);

  // The first lister leaves: the building passes to `second`, whose run is now another one, with the object kept.
  const passed = merge.update([second]);
  assert.deepEqual(passed.map((object) => object.id), [2, 900, 3]);
  assert.strictEqual(passed[1], building);
  assert.notStrictEqual(environmentListSegments(passed)[0], secondRun);
});
