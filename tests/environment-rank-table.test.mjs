import assert from "node:assert/strict";
import test from "node:test";
import { EnvironmentGridIndex } from "../dist/code/browser/environment/EnvironmentGridIndex.js";
import { environmentPoolParts } from "../dist/code/browser/environment/EnvironmentPoolParts.js";
import {
  ENVIRONMENT_LEASH_FIXED, ENVIRONMENT_LEASH_INTERIOR, ENVIRONMENT_LEASH_LIVE,
} from "../dist/code/browser/environment/EnvironmentRankTable.js";
import { EnvironmentSegmentIndex } from "../dist/code/browser/environment/EnvironmentSegmentIndex.js";
import {
  ENVIRONMENT_RESIDENT_HYSTERESIS, environmentDrawRange, environmentLeashClass, environmentRankInRange,
} from "../dist/code/browser/render/WorldRenderer3D.js";
import { clearDoodadModelBoxes, recordDoodadModelBox } from "../dist/code/browser/wmo/DoodadReach.js";

// 13.12 (12.11, ENV-3): a pool an index answered with is ranked from tables of numbers kept a list. The answer is
// the plain pass's over the same placements — the same records in the same order — whatever the settings, wherever
// the player stands and whatever has been built since the tables were made.

function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const MODELS = [
  "World\\Props\\Rock.m2", "World\\Trees\\Pine.m2", "World\\Azeroth\\Elwynn\\Bush.m2",
  "World\\Azeroth\\Elwynn\\PassiveDoodads\\Trees\\ElwynnTreeCanopy01.m2", "World\\Generic\\Human\\Passive Doodads\\Barrel\\Barrel01.m2",
  "World\\Expansion01\\Doodads\\Netherstorm\\Biodomes\\NS_Biodome_All_FX_Stormspire.m2", "World\\Props\\Cup.m2", "World\\Props\\Tower.m2",
];
/** Header boxes for the models above, from a cup to a dome: recorded part way through a test. */
const BOXES = [0.4, 6, 2, 18, 1.2, 370, 0.1, 60];

function world(seed) {
  const next = random(seed);
  const objects = [];
  const spread = 600 + next() * 2600;
  for (let index = 0, count = 80 + Math.floor(next() * 700); index < count; index++) {
    const kind = next() < 0.12 ? "wmo" : "m2";
    const x = (next() - 0.5) * spread, y = (next() - 0.5) * spread;
    const object = {
      id: index, kind, name: kind === "wmo" ? `World\\Wmo\\Building${index % 5}.wmo` : MODELS[Math.floor(next() * MODELS.length)],
      x, y, z: next() * 40, rotationX: 0, rotationY: next() * 360, rotationZ: 0, scale: next() < 0.03 ? 0 : 0.3 + next() * 3,
    };
    if (kind === "m2" && next() < 0.6) object.admissionRadius = next() < 0.05 ? Number.NaN : next() * 14;
    if (next() < (kind === "wmo" ? 0.8 : 0.03)) {
      // A hut, a keep, and now and then a city: the box decides the far leash and the distance.
      const half = next() < 0.15 ? 200 + next() * 600 : 4 + next() * 90;
      object.bounds = { minX: x - half, maxX: x + half, minY: y - half * next(), maxY: y + half, minZ: -10, maxZ: 40 };
    }
    if (next() < 0.2) object.interior = next() < 0.9;
    if (kind === "m2" && next() < 0.05) object.biodome = true;
    if (next() < 0.02) object.x = Number.NaN;
    if (next() < 0.01) object.y = Number.POSITIVE_INFINITY;
    objects.push(object);
  }
  // Exactly on a leash and on the resident edge (a 400-yard prop at detail 1): `<`, not `<=`, on both.
  const plain = { kind: "m2", name: MODELS[0], y: 0, z: 0, rotationX: 0, rotationY: 0, rotationZ: 0, scale: 1 };
  objects.push({ ...plain, id: "edge", x: 400 }, { ...plain, id: "band", x: 400 + ENVIRONMENT_RESIDENT_HYSTERESIS });
  return objects;
}

function cut(objects, next) {
  const runs = [];
  for (let at = 0; at < objects.length;) {
    const length = next() < 0.1 ? 1 : 1 + Math.floor(next() * 150);
    runs.push(objects.slice(at, at + length));
    at += length;
  }
  return runs;
}

function assertSameRanking(actual, expected, label) {
  for (const list of ["residents", "candidates"]) {
    assert.equal(actual[list].length, expected[list].length, `${label}: ${list}`);
    for (let index = 0; index < expected[list].length; index++) {
      const a = actual[list][index], e = expected[list][index];
      assert.strictEqual(a.object, e.object, `${label}: ${list}[${index}] is placement ${e.object.id}`);
      assert.ok(Object.is(a.distance, e.distance), `${label}: ${list}[${index}] distance ${a.distance} / ${e.distance}`);
      assert.ok(Object.is(a.range, e.range), `${label}: ${list}[${index}] leash ${a.range} / ${e.range}`);
      assert.deepEqual(Object.keys(a), ["object", "distance", "range"]);
    }
  }
  // A candidate is its resident's own record, in the residents' order.
  let at = 0;
  for (const candidate of actual.candidates) {
    while (at < actual.residents.length && actual.residents[at] !== candidate) at++;
    assert.ok(at < actual.residents.length, `${label}: a candidate is one of the residents' records`);
  }
}

/** The pass from tables against the plain pass over a copy of the pool, which no index vouches for. */
function compare(pool, player, detail, shell, faithful, slack, label) {
  assert.ok(environmentPoolParts(pool), `${label}: the index said what the pool is made of`);
  const copy = pool.slice();
  assert.equal(environmentPoolParts(copy), undefined);
  const fast = environmentRankInRange(pool, player, detail, shell, faithful, slack);
  assertSameRanking(fast, environmentRankInRange(copy, player, detail, shell, faithful, slack), label);
  return fast;
}

const SETTINGS = [
  [1, 750, false, true], [1.5, 1100, false, true], [0.5, 750, false, false], [2, 1100, false, true],
  [1, 1277, true, true], [1.5, 750, true, true], [1, 900, true, false], [Number.NaN, 1100, false, true], [1, Number.NaN, true, true],
];

test("a pool of an index is ranked as the plain pass ranks it, on 150 random worlds under every setting", () => {
  clearDoodadModelBoxes();
  let residents = 0, turnedAway = 0, band = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const next = random(seed * 7919);
    const objects = world(seed);
    const index = seed % 4 === 0
      ? new EnvironmentGridIndex(objects)
      : EnvironmentSegmentIndex.over(cut(objects, next), new WeakMap());
    for (let step = 0; step < 6; step++) {
      const [detail, shell, faithful, slack] = SETTINGS[(seed + step) % SETTINGS.length];
      const player = step === 0 ? { x: 0, y: 0 } : { x: (next() - 0.5) * 1500, y: (next() - 0.5) * 1500 };
      // The footprint the renderer asks for, a small one that cuts runs short, and one that holds everything.
      const range = [870, 870, 300, 1e9, 1160, Number.NaN][step];
      const pool = index.queryCached(player.x, player.y, range).objects;
      const ranked = compare(pool, player, detail, shell, faithful, slack, `seed ${seed} step ${step}`);
      residents += ranked.residents.length;
      turnedAway += pool.length - ranked.residents.length;
      band += ranked.residents.length - ranked.candidates.length;
    }
  }
  assert.ok(residents > 20_000 && turnedAway > 20_000 && band > 1_000, `both sides of every edge were met (${residents}, ${turnedAway}, ${band})`);
});

test("placements a hair inside and outside the resident edge fall as the plain pass has them", () => {
  // The pass turns the far ones away by their squares before taking the exact distance; at the edge itself the
  // exact distance decides, to the last bit. A 400-yard prop: the resident edge is 460 yards.
  clearDoodadModelBoxes();
  const next = random(2026);
  const edge = 400 + ENVIRONMENT_RESIDENT_HYSTERESIS;
  let inside = 0, outside = 0;
  for (let round = 0; round < 40; round++) {
    const player = round === 0 ? { x: 0, y: 0 } : { x: (next() - 0.5) * 20_000, y: (next() - 0.5) * 20_000 };
    const objects = [];
    for (let index = 0; index < 400; index++) {
      const angle = index % 8 === 0 ? (index / 8) * Math.PI / 2 : next() * Math.PI * 2;
      // Within a few units in the last place of the edge, on either side, and the edge itself.
      const distance = edge * (1 + (Math.floor(next() * 17) - 8) * 2 ** -52);
      const object = {
        id: index, kind: "m2", name: MODELS[0], x: player.x + distance * Math.cos(angle), y: player.y + distance * Math.sin(angle),
        z: 0, rotationX: 0, rotationY: 0, rotationZ: 0, scale: 1,
      };
      if (index % 5 === 0) {
        // The same hair, measured to a box's side instead of a point.
        const half = 3 + next() * 20;
        object.kind = "wmo";
        object.name = "World\\Wmo\\Hut.wmo";
        object.bounds = { minX: object.x, maxX: object.x + half, minY: object.y - half, maxY: object.y + half, minZ: 0, maxZ: 9 };
      }
      objects.push(object);
    }
    const pool = new EnvironmentGridIndex(objects).queryCached(player.x, player.y, 1e9).objects;
    const ranked = compare(pool, player, 1, 750, false, true, `round ${round}`);
    inside += ranked.residents.length;
    outside += pool.length - ranked.residents.length;
  }
  assert.ok(inside > 3000 && outside > 3000, `the edge was straddled (${inside} in, ${outside} out)`);
});

test("what is built after the tables were made is heard: a model's box moves a live leash", () => {
  clearDoodadModelBoxes();
  try {
    let moved = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const next = random(seed * 104729);
      const objects = world(seed + 500);
      const index = EnvironmentSegmentIndex.over(cut(objects, next), new WeakMap());
      const player = { x: (next() - 0.5) * 600, y: (next() - 0.5) * 600 };
      const pool = index.queryCached(player.x, player.y, 1e9).objects;
      for (const [detail, shell, faithful, slack] of [[1, 1277, true, true], [1.5, 1100, false, true]]) {
        const before = compare(pool, player, detail, shell, faithful, slack, `seed ${seed} before`);
        const leashes = new Map(before.residents.map((ranked) => [ranked.object, ranked.range]));
        // Boxes land one model at a time, as builds do; the same pool is ranked again after each.
        for (let model = 0; model < MODELS.length; model++) {
          const half = BOXES[model];
          recordDoodadModelBox(MODELS[model], { min: [-half, -half, 0], max: [half, half, half] });
          const after = compare(pool, player, detail, shell, faithful, slack, `seed ${seed} after box ${model}`);
          for (const ranked of after.residents) {
            const was = leashes.get(ranked.object);
            if (was !== undefined && !Object.is(was, ranked.range)) {
              moved++;
              assert.equal(environmentLeashClass(ranked.object, faithful), ENVIRONMENT_LEASH_LIVE, "only a live leash moves");
            }
            leashes.set(ranked.object, ranked.range);
          }
        }
        clearDoodadModelBoxes();
      }
    }
    assert.ok(moved > 500, `leashes did move under the tables (${moved})`);
  } finally {
    clearDoodadModelBoxes();
  }
});

test("a fixed leash is the placement's and the settings' alone; a live one stays under its ceiling", () => {
  clearDoodadModelBoxes();
  try {
    const counts = [0, 0, 0];
    for (let seed = 1; seed <= 30; seed++) {
      const objects = world(seed + 900);
      for (const [detail, shell, faithful] of SETTINGS) {
        const before = objects.map((object) => environmentDrawRange(object, detail, shell, faithful));
        MODELS.forEach((name, model) => recordDoodadModelBox(name, { min: [-BOXES[model], -BOXES[model], 0], max: [BOXES[model], BOXES[model], BOXES[model]] }));
        objects.forEach((object, at) => {
          const leashClass = environmentLeashClass(object, faithful);
          counts[leashClass]++;
          const after = environmentDrawRange(object, detail, shell, faithful);
          if (leashClass === ENVIRONMENT_LEASH_FIXED) {
            assert.ok(Object.is(after, before[at]), `seed ${seed}, placement ${object.id}: ${before[at]} → ${after}`);
          } else if (leashClass === ENVIRONMENT_LEASH_INTERIOR) {
            assert.equal(object.interior, true);
            assert.equal(after, 60, "no room binds a doodad here: the rooms' leash");
          } else if (object.biodome !== true) {
            // `<=` is false for a NaN leash, which is no leash at all: nothing is within it.
            for (const leash of [before[at], after]) assert.ok(leash <= shell || Number.isNaN(leash), `under the reach: ${leash} / ${shell}`);
          }
        });
        clearDoodadModelBoxes();
      }
    }
    assert.ok(counts.every((count) => count > 1000), `every class was met (${counts})`);
  } finally {
    clearDoodadModelBoxes();
  }
});

test("a walk keeps its tables; new settings and a new run make their own", () => {
  clearDoodadModelBoxes();
  const next = random(42);
  const objects = world(42);
  const runs = cut(objects, next);
  const parts = new WeakMap();
  let index = EnvironmentSegmentIndex.over(runs, parts);
  // Four yards at a time across several cell rectangles, the settings changing under way.
  for (let step = 0; step < 120; step++) {
    const player = { x: -400 + step * 4, y: 150 - step * 3 };
    const [detail, shell, faithful, slack] = SETTINGS[Math.floor(step / 25) % SETTINGS.length];
    if (step % 40 === 39) {
      // A tile lands and another leaves: one run is new, the others are the arrays they were.
      const landed = world(1000 + step).slice(0, 90).map((object) => ({ ...object, id: `landed-${step}-${object.id}` }));
      runs.splice(1 + (step % 3), 1, landed);
      index = EnvironmentSegmentIndex.over(runs, parts);
    }
    const pool = index.queryCached(player.x, player.y, 870).objects;
    compare(pool, player, detail, shell, faithful, slack, `step ${step}`);
  }
});
