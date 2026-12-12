// 12.12 (ENV-6): ground cover kept as instance matrices by cell (GroundCoverMatrixField.ts). The field a rebuild
// copies together has to be, byte for byte and in the same order, what the scatter and the matrix writer gave.
// The second step: a model that need not keep the walk's order leaves its tufts in their slots between rebuilds
// (GroundCoverSlots.ts); its buffer then has to hold the same tufts, byte for byte, in whatever order.
import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { assertOrder, methodHarness, rendererMember, rendererSource, withInertFields } from "./source-pins.mjs";
import {
  createGroundCoverCellCache, scatterGroundCover, writeGroundCoverInstanceMatrices,
} from "../dist/code/browser/terrain/GroundCover.js";
import { GROUND_COVER_UPDATE_RANGES, scatterGroundCoverMatrices } from "../dist/code/browser/terrain/GroundCoverMatrixField.js";
import { instanceableBuild } from "../dist/code/browser/render/WorldRenderer3D.js";

/** mulberry32: a walk that fails can be replayed from its seed. */
function generator(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A few tiles around the world's centre, each with its own effects, so that walking across a tile edge makes models
 * appear, vanish and change the order they are first met in; two tiles are missing. Slot 7 names no model, effect 3's
 * weights are all zero, effect 5 has no density and effect 6 no doodads.
 */
const table = {
  models: ["A.m2", "B.m2", "C.m2", "D.m2", "E.m2", "F.m2", "G.m2", undefined, "H.m2"],
  effects: {
    1: { density: 3, terrain: 0, doodads: [[0, 3], [1, 1]] },
    2: { density: 2, terrain: 0, doodads: [[2, 1], [3, 1], [7, 1]] },
    3: { density: 4, terrain: 0, doodads: [[4, 0], [5, 0]] },
    4: { density: 1, terrain: 0, doodads: [[6, 2], [8, 1]] },
    5: { density: 0, terrain: 0, doodads: [[0, 1]] },
    6: { density: 5, terrain: 0, doodads: [] },
  },
};
const tilePools = {
  "32/32": [1, 2, 3, 9], "31/32": [4, 1], "32/31": [3, 4, 5], "33/32": [2, 6, 1],
  "32/33": [4], "33/33": [1, 2, 3, 4], "33/31": [5, 6], "31/33": [4, 2],
};
const recipes = new Map();
{
  const random = generator(0x636f7672);
  for (const [tile, pool] of Object.entries(tilePools)) {
    const effects = new Uint32Array(1024);
    const winner = new Uint16Array(2048);
    const noDoodad = new Uint8Array(2048);
    for (let chunk = 0; chunk < 256; chunk++) {
      for (let slot = 0; slot < 4; slot++) effects[chunk * 4 + slot] = pool[Math.floor(random() * pool.length)];
      for (let row = 0; row < 8; row++) {
        winner[chunk * 8 + row] = Math.floor(random() * 65536);
        let mask = 0;
        for (let column = 0; column < 8; column++) if (random() < 0.08) mask |= 1 << column;
        noDoodad[chunk * 8 + row] = mask;
      }
    }
    recipes.set(tile, { effects, winner, noDoodad });
  }
}
const recipeOf = (grid) => recipes.get(`${grid.x}/${grid.y}`);
const bytes = (array, floats = array.length) => Buffer.from(array.buffer, array.byteOffset, floats * array.BYTES_PER_ELEMENT);

/**
 * What the renderer did before: the scatter with the distance fade left to the shader, then the matrix writer for
 * every model, each into a buffer of its own.
 */
function reference(options, reuse) {
  const field = scatterGroundCover({
    ...options, drawRadius: options.radius - 4, deferDistanceFade: true, ...(reuse ? { reuse } : {}),
  });
  const models = new Map();
  for (const [path, batch] of field.models) {
    const floats = new Float32Array(batch.x.length * 16);
    assert.equal(writeGroundCoverInstanceMatrices(batch, floats), batch.x.length);
    models.set(path, floats);
  }
  return { field, models };
}

function assertSameField(mine, expected, label) {
  assert.deepStrictEqual([...mine.models.keys()], [...expected.models.keys()], `${label}: models and their order`);
  for (const [path, floats] of expected.models) {
    const batch = mine.models.get(path);
    assert.equal(batch.count, floats.length / 16, `${label}: tufts of ${path}`);
    assert.ok(batch.matrices.length >= floats.length, `${label}: ${path} fits its buffer`);
    assert.ok(Buffer.compare(bytes(batch.matrices, floats.length), bytes(floats)) === 0, `${label}: floats of ${path}`);
    const capacity = batch.matrices.length / 16;
    assert.ok(Number.isInteger(Math.log2(capacity)) && capacity >= 2, `${label}: ${path} holds a power of two (${capacity})`);
  }
  assert.equal(mine.total, expected.field.total, `${label}: total`);
  assert.equal(mine.cellsDropped, expected.field.cellsDropped, `${label}: cells dropped`);
  assert.equal(mine.withoutHeight, expected.field.withoutHeight, `${label}: tufts without a height`);
}

function assertSameCells(actual, expected, label) {
  assert.equal(actual.size, expected.size, `${label}: cached cells`);
  for (const [key, cell] of expected) {
    assert.ok(actual.has(key), `${label}: cell ${key} was forgotten`);
    const mine = actual.get(key);
    if (cell === null || mine === null) {
      assert.equal(mine, cell, `${label}: cell ${key}`);
      continue;
    }
    for (const name of ["x", "y", "z", "yaw", "scale"]) {
      assert.ok(Buffer.compare(bytes(mine[name]), bytes(cell[name])) === 0, `${label}: cell ${key} ${name}`);
    }
    assert.deepStrictEqual(mine.paths, cell.paths, `${label}: cell ${key} paths`);
  }
}

/** How the window's clip meets the cells this scatter kept matrices for: whole, cut, or left out entirely. */
function clipClasses(cells, centre, radius, seen) {
  for (const cell of cells.values()) {
    if (!cell?.matrices) continue;
    let inside = 0;
    for (let index = 0; index < cell.x.length; index++) {
      const dx = cell.x[index] - centre.x;
      const dy = cell.y[index] - centre.y;
      if (!(dx * dx + dy * dy > radius * radius)) inside++;
    }
    if (inside === cell.x.length) seen.whole++;
    else if (inside === 0) seen.outside++;
    else seen.cut++;
  }
}

/**
 * Fifty windows each, walked in four-yard steps as the renderer rebuilds: the owner's kind of field with a binding
 * cap, an open field whose edge cuts cells, a diagonal walk whose centre keeps x = y so that mirrored cells tie to the
 * last bit, the per-chunk reading, heights landing mid-walk with a jump and a shrinking radius, and the degenerate
 * options in between.
 */
const scenarios = [
  {
    name: "binding cap",
    seed: 1,
    options: (step, walk) => ({
      centre: walk(4), radius: 48, perCell: true, densityScale: 2,
      cap: [1200, 7, 777.5, 13, 500][step % 5], heightAt: (x, y) => Math.sin(x * 0.05) * 3 + y * 0.01,
    }),
  },
  {
    name: "open field",
    seed: 6,
    options: (step, walk) => ({
      centre: walk(4), radius: 44, perCell: true, densityScale: 4, cap: 1e9, heightAt: (x, y) => x * 0.02 - y * 0.01,
    }),
  },
  {
    name: "diagonal walk with ties",
    seed: 2,
    start: { x: -100.25, y: -100.25 },
    straight: true,
    options: (step, walk) => ({
      centre: walk(4), radius: 40, perCell: true, densityScale: 3, cap: 1e9, heightAt: (x, y) => x * 0.02 - y * 0.01,
    }),
  },
  {
    name: "per-chunk reading",
    seed: 3,
    options: (step, walk) => ({
      centre: walk(4), radius: 60, perCell: false, densityScale: 64, cap: 1e9, heightAt: () => 1,
    }),
  },
  {
    name: "heights landing, a jump, a shrinking radius",
    seed: 4,
    options: (step, walk) => ({
      centre: step === 25 ? walk(140) : walk(4),
      radius: step >= 30 && step < 35 ? 24 : 48, perCell: true, densityScale: 1.5, cap: step % 3 === 0 ? 500 : 1e9,
      // A half-plane every starting window reaches into, whose tile lands at step 20.
      heightAt: (x, y) => (step < 20 && x + y < 0 ? undefined : Math.cos(y * 0.1)),
    }),
  },
  {
    name: "degenerate options",
    seed: 5,
    options: (step, walk) => {
      const centre = walk(4);
      const odd = [
        { radius: 0 }, { cap: 0 }, { cap: Number.NaN }, { radius: Number.NaN }, { radius: -3 },
        { centre: { x: Number.NaN, y: centre.y } }, { densityScale: -2 }, { cap: 777.5 }, { cap: Infinity },
      ][step % 12];
      return {
        centre, radius: 36, perCell: true, densityScale: Number.NaN, cap: 1500, heightAt: () => 0, ...(odd ?? {}),
      };
    },
  },
];

/** A scenario's walk: each call moves the centre on and returns it. */
function walker(scenario) {
  const random = generator(scenario.seed);
  let heading = random() * Math.PI * 2;
  const at = { ...(scenario.start ?? { x: -30 + random() * 60, y: -30 + random() * 60 }) };
  return (distance) => {
    if (scenario.straight) {
      // The same addend on equal coordinates keeps them equal.
      at.x += distance * Math.SQRT1_2;
      at.y += distance * Math.SQRT1_2;
    } else {
      heading += (random() - 0.5) * 0.8;
      at.x += Math.cos(heading) * distance;
      at.y += Math.sin(heading) * distance;
    }
    return { x: at.x, y: at.y };
  };
}

test("a walked rebuild copies together exactly the matrices the scatter and the matrix writer gave", () => {
  const seen = {
    whole: 0, cut: 0, outside: 0, capped: 0, dropped: 0, withoutHeight: 0, vanished: 0, orderChanged: 0, grown: 0,
    missing: 0, empty: 0,
  };
  for (const scenario of scenarios) {
    const walk = walker(scenario);
    const referenceCells = createGroundCoverCellCache();
    const freshCells = createGroundCoverCellCache();
    const reuseCells = createGroundCoverCellCache();
    let reused;
    let referenceField;
    for (let step = 0; step < 50; step++) {
      const options = { table, ...scenario.options(step, walk) };
      const label = `${scenario.name}, step ${step}`;
      const asked = { reference: [], fresh: [], reuse: [] };
      const recipe = (log) => (grid) => {
        log.push(`${grid.x}/${grid.y}`);
        return recipeOf(grid);
      };
      const expected = reference({ ...options, recipe: recipe(asked.reference), cells: referenceCells }, referenceField);
      referenceField = expected.field;
      const fresh = scatterGroundCoverMatrices({ ...options, recipe: recipe(asked.fresh), cells: freshCells });
      const before = reused && new Map([...reused.models].map(([path, batch]) => [path, batch.matrices]));
      const next = scatterGroundCoverMatrices({ ...options, recipe: recipe(asked.reuse), cells: reuseCells }, reused);
      if (reused) assert.strictEqual(next, reused, `${label}: the reused field is the field returned`);

      assertSameField(fresh, expected, label);
      assertSameField(next, expected, `${label}, reused`);
      assert.deepStrictEqual(asked.fresh, asked.reference, `${label}: recipes asked`);
      assert.deepStrictEqual(asked.reuse, asked.reference, `${label}, reused: recipes asked`);
      assertSameCells(freshCells.cells, referenceCells.cells, label);
      assertSameCells(reuseCells.cells, referenceCells.cells, `${label}, reused`);

      if (before) {
        const keys = [...next.models.keys()];
        const kept = [...before.keys()].filter((path) => next.models.has(path));
        if (kept.length < before.size) seen.vanished++;
        if (kept.join() !== keys.filter((path) => before.has(path)).join()) seen.orderChanged++;
        if (kept.some((path) => next.models.get(path).matrices !== before.get(path))) seen.grown++;
      }
      if (Number.isFinite(options.centre.x) && options.radius > 0) {
        clipClasses(reuseCells.cells, options.centre, options.radius, seen);
      }
      // The budget ran out inside a cell: the field holds exactly the cap, and cells were left over.
      if (expected.field.cellsDropped > 0 && expected.field.total === Math.ceil(options.cap)) seen.capped++;
      if (expected.field.cellsDropped > 0) seen.dropped++;
      if (expected.field.withoutHeight > 0) seen.withoutHeight++;
      if (expected.field.total === 0) seen.empty++;
      if (asked.reference.some((tile) => !recipes.has(tile))) seen.missing++;
      reused = next;
    }
  }
  // Each way the copy could part from the scatter was actually taken by some step.
  for (const [what, count] of Object.entries(seen)) assert.ok(count > 0, `no step exercised ${what}`);
});

test("a tuft exactly on the window's edge is kept, and one a hair beyond is not, as the scatter decides", () => {
  const cells = createGroundCoverCellCache();
  const base = { recipe: recipeOf, table, perCell: true, densityScale: 3, cap: 1e9, heightAt: () => 2 };
  const centre = { x: 11.5, y: -7.25 };
  scatterGroundCoverMatrices({ ...base, centre, radius: 40, cells });
  const random = generator(77);
  const grown = [...cells.cells.values()].filter((cell) => cell !== null);
  let onEdge = 0;
  for (let round = 0; round < 60; round++) {
    const cell = grown[Math.floor(random() * grown.length)];
    const index = Math.floor(random() * cell.x.length);
    const squared = (cell.x[index] - centre.x) ** 2 + (cell.y[index] - centre.y) ** 2;
    // Radii around the tuft's own distance, a few representable steps either way.
    const float = new Float64Array([Math.sqrt(squared)]);
    const bits = new BigInt64Array(float.buffer);
    bits[0] -= 3n;
    for (let ulp = -3; ulp <= 3; ulp++, bits[0] += 1n) {
      const radius = float[0];
      if (radius * radius === squared) onEdge++;
      const expected = reference({ ...base, centre, radius, cells: createGroundCoverCellCache() });
      const mine = scatterGroundCoverMatrices({ ...base, centre, radius, cells: createGroundCoverCellCache() });
      assertSameField(mine, expected, `round ${round}, ${ulp} steps from the tuft`);
    }
  }
  assert.ok(onEdge > 0, "some radius squared to a tuft's own distance exactly");
});

test("a cell composes its matrices once and a rebuild only copies them", () => {
  const cells = createGroundCoverCellCache();
  const options = (centre) => ({
    recipe: recipeOf, table, centre, radius: 40, perCell: true, densityScale: 2, cap: 1e9, heightAt: () => 0, cells,
  });
  const field = scatterGroundCoverMatrices(options({ x: 5, y: 5 }));
  const kept = new Map([...cells.cells].filter(([, cell]) => cell?.matrices).map(([key, cell]) => [key, cell.matrices]));
  assert.ok(kept.size > 100, `${kept.size} cells kept their matrices`);
  for (const [key, matrices] of kept) {
    const cell = cells.cells.get(key);
    assert.equal(matrices.complete, true, "a cached cell has every height");
    assert.equal(matrices.tufts, cell.paths.filter((path) => path !== undefined).length);
    assert.equal(matrices.blocks.reduce((sum, block) => sum + block.length, 0), matrices.tufts * 16);
    assert.equal(matrices.minX, Math.min(...cell.x));
    assert.equal(matrices.maxX, Math.max(...cell.x));
    assert.equal(matrices.minY, Math.min(...cell.y));
    assert.equal(matrices.maxY, Math.max(...cell.y));
    // Each tuft's sixteen floats are the matrix writer's own.
    for (let index = 0; index < cell.x.length; index++) {
      const local = matrices.places[index * 2];
      if (cell.paths[index] === undefined) {
        assert.equal(local, -1);
        continue;
      }
      const one = new Float32Array(16);
      writeGroundCoverInstanceMatrices({
        x: [cell.x[index]], y: [cell.y[index]], z: [cell.z[index]], yaw: [cell.yaw[index]], scale: [cell.scale[index]],
      }, one);
      const from = matrices.places[index * 2 + 1] * 16;
      assert.ok(Buffer.compare(bytes(matrices.blocks[local].subarray(from, from + 16)), bytes(one)) === 0);
    }
  }
  // Four yards on, the cells still in the window keep the very objects.
  scatterGroundCoverMatrices(options({ x: 9, y: 5 }), field);
  let shared = 0;
  for (const [key, matrices] of kept) {
    const cell = cells.cells.get(key);
    if (!cell) continue;
    assert.strictEqual(cell.matrices, matrices, `cell ${key} composed its matrices again`);
    shared++;
  }
  assert.ok(shared > 100 && shared < kept.size, `${shared} of ${kept.size} cells stayed in the window`);
  // A cell on ground without a height is neither cached nor kept.
  const waiting = createGroundCoverCellCache();
  const without = scatterGroundCoverMatrices({ ...options({ x: 5, y: 5 }), heightAt: () => undefined, cells: waiting });
  assert.equal(without.total, 0);
  assert.equal(without.models.size, 0);
  assert.ok(without.withoutHeight > 100, `${without.withoutHeight} tufts wait for their ground`);
  assert.equal(without.withoutHeight,
    reference({ ...options({ x: 5, y: 5 }), heightAt: () => undefined, cells: createGroundCoverCellCache() }).field.withoutHeight);
  assert.ok([...waiting.cells.values()].every((cell) => cell === null), "only the cells that grow nothing are remembered");
});

test("a reused field keeps its buffers, grows them in powers of two and lets go of a model that stops growing", () => {
  const cells = createGroundCoverCellCache();
  const options = (centre, radius = 30) => ({
    recipe: recipeOf, table, centre, radius, perCell: true, densityScale: 2, cap: 1e9, heightAt: () => 0, cells,
  });
  const field = scatterGroundCoverMatrices(options({ x: 5, y: 5 }));
  const first = new Map([...field.models].map(([path, batch]) => [path, { batch, matrices: batch.matrices, count: batch.count }]));
  assert.ok(first.size >= 2);
  // A smaller window: every model shrinks, none needs a new buffer.
  assert.strictEqual(scatterGroundCoverMatrices(options({ x: 5, y: 5 }, 12), field), field);
  assert.ok(field.models.size >= 2);
  for (const [path, batch] of field.models) {
    assert.strictEqual(batch, first.get(path).batch, `${path}: the batch object`);
    assert.strictEqual(batch.matrices, first.get(path).matrices, `${path}: its buffer`);
    assert.ok(batch.count < first.get(path).count);
  }
  const stayed = new Set(field.models.keys());
  // A much larger one: some buffer is replaced by a larger power of two, and the tufts before it are kept.
  scatterGroundCoverMatrices(options({ x: 5, y: 5 }, 90), field);
  const outgrew = [...field.models].filter(([path, batch]) => stayed.has(path) && batch.matrices !== first.get(path).matrices);
  assert.ok(outgrew.length > 0, "a model outgrew its buffer");
  for (const [path, batch] of outgrew) {
    assert.strictEqual(batch, first.get(path).batch, `${path}: still the same batch`);
    assert.ok(batch.matrices.length > first.get(path).matrices.length);
    assert.ok(Number.isInteger(Math.log2(batch.matrices.length / 16)));
  }
  assertSameField(field, reference(options({ x: 5, y: 5 }, 90)), "after growing");
  // Deep inside tile 32/33, whose one effect names two models: the others stop growing and leave the field.
  const far = { x: -266, y: -800 };
  scatterGroundCoverMatrices(options(far), field);
  const gone = [...first.keys()].filter((path) => !field.models.has(path));
  assert.ok(gone.length > 0, "a model stopped growing");
  assertSameField(field, reference(options(far)), "on the other tile");
  // Back again, the model starts from a new batch.
  scatterGroundCoverMatrices(options({ x: 5, y: 5 }), field);
  for (const path of gone) assert.notStrictEqual(field.models.get(path), first.get(path).batch, `${path}: a new batch`);
  assertSameField(field, reference(options({ x: 5, y: 5 })), "back on the first tile");
});

test("a scatter that throws empties the field it was reusing, and the next one is whole", () => {
  const cells = createGroundCoverCellCache();
  const options = { recipe: recipeOf, table, centre: { x: 5, y: 5 }, radius: 30, perCell: true, densityScale: 2, cap: 1e9 };
  const field = scatterGroundCoverMatrices({ ...options, heightAt: () => 0, cells });
  assert.ok(field.total > 0);
  let calls = 0;
  assert.throws(() => scatterGroundCoverMatrices({
    ...options, centre: { x: 60, y: 5 }, cells,
    heightAt: () => {
      if (++calls > 40) throw new Error("the height field went away");
      return 0;
    },
  }, field), /went away/);
  assert.deepStrictEqual({ models: field.models.size, total: field.total, dropped: field.cellsDropped, without: field.withoutHeight },
    { models: 0, total: 0, dropped: 0, without: 0 });
  const whole = { ...options, centre: { x: 60, y: 5 }, heightAt: () => 0 };
  assert.strictEqual(scatterGroundCoverMatrices({ ...whole, cells }, field), field);
  assertSameField(field, reference({ ...whole, cells: createGroundCoverCellCache() }), "after the throw");
});

/* --- Tufts that keep their slots -------------------------------------------------------------------------------- */

/** A model's tufts as sorted keys of their sixty-four bytes, for a buffer that holds them in another order. */
function tuftKeys(floats, count) {
  const raw = bytes(floats, count * 16);
  const keys = [];
  for (let tuft = 0; tuft < count; tuft++) keys.push(raw.toString("latin1", tuft * 64, tuft * 64 + 64));
  return keys.sort().join("");
}

/** As `assertSameField`, but a model that keeps slots has to hold the same tufts, not the same order of them. */
function assertSameTufts(mine, expected, keepsOrder, label) {
  assert.deepStrictEqual([...mine.models.keys()], [...expected.models.keys()], `${label}: models and their order`);
  for (const [path, floats] of expected.models) {
    const batch = mine.models.get(path);
    assert.equal(batch.count, floats.length / 16, `${label}: tufts of ${path}`);
    assert.ok(batch.matrices.length >= floats.length, `${label}: ${path} fits its buffer`);
    if (keepsOrder(path)) {
      assert.ok(Buffer.compare(bytes(batch.matrices, floats.length), bytes(floats)) === 0, `${label}: floats of ${path} in walk order`);
    } else {
      assert.ok(tuftKeys(batch.matrices, batch.count) === tuftKeys(floats, batch.count), `${label}: the tufts of ${path}`);
    }
    const capacity = batch.matrices.length / 16;
    assert.ok(Number.isInteger(Math.log2(capacity)) && capacity >= 2, `${label}: ${path} holds a power of two (${capacity})`);
  }
  assert.equal(mine.total, expected.field.total, `${label}: total`);
  assert.equal(mine.cellsDropped, expected.field.cellsDropped, `${label}: cells dropped`);
  assert.equal(mine.withoutHeight, expected.field.withoutHeight, `${label}: tufts without a height`);
}

/**
 * What a draw has been sent of each model's buffer, as the renderer sends it: all of a new array, the written
 * span of one it knows, and the span is then cleared. A rebuild that is not sent on leaves its span to the next.
 */
class SentBuffers {
  constructor() {
    this.byModel = new Map();
    this.spans = 0;
    this.wholes = 0;
  }

  take(field, label) {
    for (const path of [...this.byModel.keys()]) if (!field.models.has(path)) this.byModel.delete(path);
    for (const [path, batch] of field.models) {
      let sent = this.byModel.get(path);
      if (sent === undefined || sent.array !== batch.matrices) {
        sent = { array: batch.matrices, copy: batch.matrices.slice() };
        this.byModel.set(path, sent);
        this.wholes++;
      } else if (batch.dirtyTo > batch.dirtyFrom) {
        assert.ok(batch.dirtyFrom >= 0 && batch.dirtyTo <= batch.matrices.length / 16, `${label}: ${path}'s span lies in its buffer`);
        sent.copy.set(batch.matrices.subarray(batch.dirtyFrom * 16, batch.dirtyTo * 16), batch.dirtyFrom * 16);
        this.spans++;
      }
      batch.dirtyFrom = 0;
      batch.dirtyTo = 0;
      assert.ok(Buffer.compare(bytes(sent.copy, batch.count * 16), bytes(batch.matrices, batch.count * 16)) === 0,
        `${label}: what was sent of ${path} is its field`);
    }
  }
}

/** Which models are written over in walk order, by step: none, some, and an answer that changes as the walk goes. */
const orderPolicies = [
  { name: "no model in walk order", keeps: () => () => false, sendEvery: 1 },
  { name: "three models in walk order", keeps: () => (path) => path === "B.m2" || path === "D.m2" || path === "G.m2", sendEvery: 3 },
  { name: "models turning", keeps: (step) => (path) => (Math.floor(step / 3) + path.charCodeAt(0)) % 5 < 2, sendEvery: 2 },
];

test("models that keep slots hold the tufts the scatter gave, and models in walk order hold them in that order", () => {
  const seen = {
    kept: 0, allWritten: 0, capped: 0, withoutHeight: 0, vanished: 0, grown: 0, toSlots: 0, toWalkOrder: 0, empty: 0,
  };
  for (const scenario of scenarios) {
    for (const policy of orderPolicies) {
      const walk = walker(scenario);
      const referenceCells = createGroundCoverCellCache();
      const cells = createGroundCoverCellCache();
      const sent = new SentBuffers();
      let field;
      let referenceField;
      let before;
      let answers = new Map();
      for (let step = 0; step < 50; step++) {
        const options = { table, ...scenario.options(step, walk) };
        const label = `${scenario.name}, ${policy.name}, step ${step}`;
        const keepsOrder = policy.keeps(step);
        const expected = reference({ ...options, recipe: recipeOf, cells: referenceCells }, referenceField);
        referenceField = expected.field;
        const next = scatterGroundCoverMatrices({ ...options, recipe: recipeOf, cells }, field, keepsOrder);
        if (field) assert.strictEqual(next, field, `${label}: the reused field is the field returned`);
        field = next;

        assertSameTufts(field, expected, keepsOrder, label);
        assertSameCells(cells.cells, referenceCells.cells, label);
        let ordered = 0;
        for (const [path, batch] of field.models) if (keepsOrder(path)) ordered += batch.count;
        assert.ok(field.written >= ordered && field.written <= field.total, `${label}: wrote ${field.written} of ${field.total}`);

        if (field.total > 0 && field.written < field.total) seen.kept++;
        if (field.total > 0 && field.written === field.total && ordered < field.total) seen.allWritten++;
        if (expected.field.cellsDropped > 0 && expected.field.total === Math.ceil(options.cap)) seen.capped++;
        if (expected.field.withoutHeight > 0) seen.withoutHeight++;
        if (expected.field.total === 0) seen.empty++;
        const now = new Map([...field.models].map(([path, batch]) => [path, batch.matrices]));
        const nowAnswers = new Map([...field.models.keys()].map((path) => [path, keepsOrder(path)]));
        if (before) {
          for (const [path, matrices] of before) {
            if (!now.has(path)) seen.vanished++;
            else if (now.get(path) !== matrices) seen.grown++;
            if (now.has(path) && answers.get(path) !== nowAnswers.get(path)) seen[nowAnswers.get(path) ? "toWalkOrder" : "toSlots"]++;
          }
        }
        before = now;
        answers = nowAnswers;
        if (step % policy.sendEvery === 0) sent.take(field, label);
      }
      assert.ok(sent.spans > 0 && sent.wholes > 0, `${scenario.name}, ${policy.name}: ${sent.spans} spans, ${sent.wholes} whole buffers`);
    }
  }
  for (const [what, count] of Object.entries(seen)) assert.ok(count > 0, `no step exercised ${what}`);
});

test("a rebuild four yards on writes the cells that came and went, not the field", () => {
  for (const { name, cap, share, still: stillShare } of [
    // Measured: 10.6 % of the tufts over the twenty rebuilds of the open field (its edge cuts cells, and those are
    // written every time), 9.5 % where the budget ends the field.
    { name: "an open field", cap: 1e9, share: 0.2, still: 0.1 },
    { name: "a field the budget ends", cap: 900, share: 0.2, still: 0.01 },
  ]) {
    const cells = createGroundCoverCellCache();
    const options = (centre) => ({
      recipe: recipeOf, table, centre, radius: 60, perCell: true, densityScale: 2, cap, heightAt: () => 0, cells,
    });
    const field = scatterGroundCoverMatrices(options({ x: -40, y: -30 }), undefined, () => false);
    assert.equal(field.written, field.total, `${name}: the first field is written whole`);
    let written = 0;
    let total = 0;
    for (let step = 1; step <= 20; step++) {
      const centre = { x: -40 - step * 4, y: -30 - step * 0.7 };
      scatterGroundCoverMatrices(options(centre), field, () => false);
      assertSameTufts(field, reference({ ...options(centre), cells: createGroundCoverCellCache() }), () => false, `${name}, step ${step}`);
      assert.ok(field.total >= 900, `${name}, step ${step}: ${field.total} tufts`);
      written += field.written;
      total += field.total;
    }
    assert.ok(written < total * share, `${name}: wrote ${written} of ${total} tufts over twenty rebuilds`);
    // Standing still writes nothing but the cells the edge or the budget cut.
    const still = { x: -120, y: -44 };
    scatterGroundCoverMatrices(options(still), field, () => false);
    scatterGroundCoverMatrices(options(still), field, () => false);
    assert.ok(field.written < field.total * stillShare, `${name}: standing still wrote ${field.written} of ${field.total}`);
    // In walk order every rebuild writes every tuft.
    scatterGroundCoverMatrices(options(still), field);
    assert.equal(field.written, field.total);
    assertSameField(field, reference({ ...options(still), cells: createGroundCoverCellCache() }), `${name}, back in walk order`);
  }
});

test("two fields over one cell cache each hold their own tufts, and a new cache or a throw leaves no cell behind", () => {
  const cells = createGroundCoverCellCache();
  const options = (centre, extra = {}) => ({
    recipe: recipeOf, table, centre, radius: 36, perCell: true, densityScale: 2, cap: 1e9, heightAt: () => 0, cells, ...extra,
  });
  const slots = () => false;
  const check = (field, centre, label, extra) => assertSameTufts(
    field, reference({ ...options(centre, extra), cells: createGroundCoverCellCache() }), slots, label);
  // The cell points at one field's slots only; the other finds its own again by holding them anew.
  let one;
  let two;
  for (let step = 0; step < 8; step++) {
    const first = { x: step * 4, y: 2 };
    const second = { x: 6 + step * 3, y: 8 - step };
    one = scatterGroundCoverMatrices(options(first), one, slots);
    two = scatterGroundCoverMatrices(options(second), two, slots);
    check(one, first, `first field, step ${step}`);
    check(two, second, `second field, step ${step}`);
  }
  // A field walked on alone again goes back to writing little.
  for (let step = 8; step < 11; step++) one = scatterGroundCoverMatrices(options({ x: step * 4, y: 2 }), one, slots);
  check(one, { x: 40, y: 2 }, "the first field alone");
  assert.ok(one.written < one.total * 0.5, `alone again it wrote ${one.written} of ${one.total}`);

  // A cache made anew (a recipe landed): every cell is another object, and the field holds only the new ones.
  const old = [...cells.cells.values()].filter((cell) => cell?.matrices);
  assert.ok(old.some((cell) => cell.matrices.placed !== undefined), "cells of the field point at their slots");
  const anew = createGroundCoverCellCache();
  one = scatterGroundCoverMatrices(options({ x: 40, y: 2 }, { cells: anew }), one, slots);
  check(one, { x: 40, y: 2 }, "over a new cache");
  assert.equal(one.written, one.total, "every tuft came with a new cell");
  const owner = [...anew.cells.values()].find((cell) => cell?.matrices?.placed)?.matrices.placed.owner;
  assert.ok(owner !== undefined, "cells of the new cache point at this field's slots");
  assert.ok(old.every((cell) => cell.matrices.placed?.owner !== owner), "and no cell of the old cache does");
  one = scatterGroundCoverMatrices(options({ x: 44, y: 2 }, { cells: anew }), one, slots);
  check(one, { x: 44, y: 2 }, "a step on over the new cache");
  assert.ok(one.written < one.total * 0.5);

  // A scatter that throws empties the field; its cells point nowhere, and the next scatter is whole.
  let calls = 0;
  assert.throws(() => scatterGroundCoverMatrices(options({ x: 120, y: 2 }, {
    cells: anew,
    heightAt: () => {
      if (++calls > 40) throw new Error("the height field went away");
      return 0;
    },
  }), one, slots), /went away/);
  assert.deepStrictEqual({ models: one.models.size, total: one.total, written: one.written }, { models: 0, total: 0, written: 0 });
  assert.ok([...anew.cells.values()].every((cell) => !cell?.matrices || cell.matrices.placed === undefined), "its cells point nowhere");
  one = scatterGroundCoverMatrices(options({ x: 44, y: 2 }, { cells: anew }), one, slots);
  check(one, { x: 44, y: 2 }, "after the throw");
  assert.equal(one.written, one.total, "nothing was left standing from before the throw");
  one = scatterGroundCoverMatrices(options({ x: 48, y: 2 }, { cells: anew }), one, slots);
  check(one, { x: 48, y: 2 }, "a step on after the throw");
});

test("a recipe that lands mid-walk adds its tile's cells to a kept cache and changes none of the others", () => {
  // The walk starts on tile 32/32 near the edge of 31/32, whose recipe is asked for from the first rebuild and
  // lands at the sixth. The renderer keeps its cells over the landing; a cache made anew is the reference.
  const kept = createGroundCoverCellCache();
  let landed = false;
  const recipe = (grid) => (!landed && grid.x === 31 && grid.y === 32 ? undefined : recipeOf(grid));
  const options = (centre, cells) => ({
    recipe, table, centre, radius: 40, perCell: true, densityScale: 2, cap: 1e9, heightAt: () => 0, cells,
  });
  let field;
  let before;
  let seen = { waited: 0, added: 0, same: 0 };
  for (let step = 0; step < 12; step++) {
    const centre = { x: -30 + step * 4, y: -20 };
    if (step === 6) landed = true;
    if (step === 6) before = new Map(kept.cells);
    field = scatterGroundCoverMatrices(options(centre, kept), field, () => false);
    const fresh = createGroundCoverCellCache();
    assertSameTufts(field, reference(options(centre, fresh)), () => false, `step ${step}`);
    assertSameCells(kept.cells, fresh.cells, `step ${step}`);
    // Tile 31 holds x > 0 (rows below 4096): while its recipe is away, none of its cells is known.
    const ofTile = [...kept.cells.keys()].filter((key) => Math.floor(key / 8192) < 4096).length;
    if (!landed) {
      assert.equal(ofTile, 0, `step ${step}: a tile without a recipe has no cells in the cache`);
      seen.waited++;
    } else if (step === 6) {
      assert.ok(ofTile > 20, `the landing rebuild grew ${ofTile} cells of the tile`);
      seen.added += ofTile;
      for (const [key, cell] of before) {
        if (!kept.cells.has(key)) continue;
        assert.strictEqual(kept.cells.get(key), cell, `cell ${key} was grown again by the landing`);
        seen.same++;
      }
    }
  }
  assert.ok(seen.waited === 6 && seen.added > 0 && seen.same > 100, JSON.stringify(seen));
});

/* --- The renderer: one instanced draw per model over the field's own buffer ------------------------------------ */

async function placeHarness(materials) {
  const Harness = await methodHarness(await rendererSource(), "WorldRenderer3D", ["#placeGroundCover", "#dropGroundCoverMesh"],
    { THREE, instanceableBuild, GROUND_COVER_UPDATE_RANGES });
  const h = withInertFields(new Harness());
  const built = { geometry: new THREE.BufferGeometry(), materials };
  built.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  const registered = [];
  Object.assign(h, {
    groundCoverMeshes: new Map(), groundCoverPending: new Set(), groundCoverGroup: new THREE.Group(),
    sceneryShadowsApplied: true,
    programWarmup: {
      registerObject: (mesh) => registered.push(mesh),
      unregisterObject: (mesh) => registered.splice(registered.indexOf(mesh), 1),
    },
    vegetationBuildKey: (path) => path, wvmBuild: () => built,
  });
  return { h, built, registered };
}
const client = { model: () => ({ wvm: {} }) };

test("the renderer draws a model's tufts from the field's own buffer and sends on only what a rebuild wrote", async () => {
  const { h, registered } = await placeHarness([new THREE.MeshBasicMaterial()]);
  const matrices = new Float32Array(8 * 16);
  for (let tuft = 0; tuft < 8; tuft++) new THREE.Matrix4().makeTranslation(tuft * 3, 0, 0).toArray(matrices, tuft * 16);
  const batch = { matrices, count: 5, dirtyFrom: 0, dirtyTo: 5 };

  h.placeGroundCover("A.m2", batch, { model: () => undefined });
  assert.deepStrictEqual([...h.groundCoverPending], ["A.m2"], "a model that has not arrived is asked for again");
  assert.equal(h.groundCoverMeshes.size, 0);
  assert.deepStrictEqual([batch.dirtyFrom, batch.dirtyTo], [0, 5], "and what was written waits for its draw");

  h.placeGroundCover("A.m2", batch, client);
  assert.equal(h.groundCoverPending.size, 0);
  const { mesh } = h.groundCoverMeshes.get("A.m2");
  assert.strictEqual(mesh.instanceMatrix.array, matrices, "the draw's buffer is the field's");
  assert.equal(mesh.instanceMatrix.itemSize, 16);
  assert.equal(mesh.instanceMatrix.usage, THREE.DynamicDrawUsage);
  assert.equal(mesh.count, 5);
  assert.equal(mesh.frustumCulled, false);
  assert.equal(mesh.receiveShadow, true);
  // three sends a new buffer whole when it first draws the mesh; nothing is listed on top of that.
  assert.deepStrictEqual(mesh.instanceMatrix.updateRanges, []);
  assert.deepStrictEqual([batch.dirtyFrom, batch.dirtyTo], [0, 0]);
  assert.deepStrictEqual(registered, [mesh]);
  assert.deepStrictEqual(h.groundCoverGroup.children, [mesh]);

  // The next field: the same buffer, two tufts written. The draw stays, their span is listed, the buffer is marked.
  let version = mesh.instanceMatrix.version;
  Object.assign(batch, { count: 7, dirtyFrom: 5, dirtyTo: 7 });
  h.placeGroundCover("A.m2", batch, client);
  assert.strictEqual(h.groundCoverMeshes.get("A.m2").mesh, mesh);
  assert.equal(mesh.count, 7);
  assert.deepStrictEqual(mesh.instanceMatrix.updateRanges, [{ start: 80, count: 32 }], "two tufts, not the field's seven");
  assert.equal(mesh.instanceMatrix.version, version + 1);
  assert.deepStrictEqual([batch.dirtyFrom, batch.dirtyTo], [0, 0], "the span was taken");

  // A rebuild that wrote nothing: fewer tufts drawn, nothing sent.
  version = mesh.instanceMatrix.version;
  batch.count = 6;
  h.placeGroundCover("A.m2", batch, client);
  assert.equal(mesh.count, 6);
  assert.deepStrictEqual(mesh.instanceMatrix.updateRanges, [{ start: 80, count: 32 }]);
  assert.equal(mesh.instanceMatrix.version, version);

  // The mesh is not drawn for a while (three would have emptied the list): the spans wait in it, up to a point,
  // and then the field goes whole — every slot below the count is in that one range.
  assert.equal(GROUND_COVER_UPDATE_RANGES, 8);
  for (let rebuild = 0; rebuild < 7; rebuild++) {
    Object.assign(batch, { dirtyFrom: rebuild, dirtyTo: rebuild + 1 });
    h.placeGroundCover("A.m2", batch, client);
  }
  assert.equal(mesh.instanceMatrix.updateRanges.length, 8);
  assert.deepStrictEqual(mesh.instanceMatrix.updateRanges[7], { start: 96, count: 16 });
  Object.assign(batch, { dirtyFrom: 2, dirtyTo: 3 });
  h.placeGroundCover("A.m2", batch, client);
  assert.deepStrictEqual(mesh.instanceMatrix.updateRanges, [{ start: 0, count: 96 }]);
  // Drawn: three sent the ranges and emptied the list. The next span starts it again.
  mesh.instanceMatrix.clearUpdateRanges();
  Object.assign(batch, { dirtyFrom: 1, dirtyTo: 4 });
  h.placeGroundCover("A.m2", batch, client);
  assert.deepStrictEqual(mesh.instanceMatrix.updateRanges, [{ start: 16, count: 48 }]);

  // The model outgrew its buffer and the field gave it a larger one: a new draw over that one.
  let disposed = 0;
  mesh.addEventListener("dispose", () => { disposed++; });
  const larger = { matrices: new Float32Array(16 * 16), count: 9, dirtyFrom: 0, dirtyTo: 9 };
  h.placeGroundCover("A.m2", larger, client);
  const next = h.groundCoverMeshes.get("A.m2").mesh;
  assert.notStrictEqual(next, mesh);
  assert.strictEqual(next.instanceMatrix.array, larger.matrices);
  assert.equal(next.count, 9);
  assert.deepStrictEqual(next.instanceMatrix.updateRanges, []);
  assert.equal(disposed, 1, "the old draw let go of its buffer");
  assert.deepStrictEqual(registered, [next]);
  assert.deepStrictEqual(h.groundCoverGroup.children, [next]);

  // What the list relies on: three sends the ranges of a known buffer and empties the list, and sends a new one whole.
  const attributes = await import("node:fs/promises").then((fs) => fs.readFile(
    new URL("../node_modules/three/src/renderers/webgl/WebGLAttributes.js", import.meta.url), "utf8"));
  const create = attributes.slice(attributes.indexOf("function createBuffer"), attributes.indexOf("function updateBuffer"));
  assert.ok(create.includes("gl.bufferData( bufferType, array, usage )") && !create.includes("updateRanges"));
  const send = attributes.slice(attributes.indexOf("function updateBuffer"), attributes.indexOf("function get("));
  assertOrder(send, ["const updateRanges = attribute.updateRanges", "if ( updateRanges.length === 0 )",
    "gl.bufferSubData( bufferType, range.start * array.BYTES_PER_ELEMENT", "array, range.start, range.count )",
    "attribute.clearUpdateRanges()"], "three sends the listed ranges and clears the list");
});

test("only a model drawn without blending lets its tufts keep their slots", async () => {
  const Harness = await methodHarness(await rendererSource(), "WorldRenderer3D", ["#groundCoverKeepsOrder"], { instanceableBuild });
  const h = withInertFields(new Harness());
  h.groundCoverMeshes = new Map([
    ["Opaque.m2", { built: { materials: [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial({ alphaTest: 0.5 })] } }],
    ["Blended.m2", { built: { materials: [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial({ transparent: true })] } }],
  ]);
  assert.equal(h.groundCoverKeepsOrder("Opaque.m2"), false, "the depth test decides its picture");
  assert.equal(h.groundCoverKeepsOrder("Blended.m2"), true, "instances blend in buffer order");
  assert.equal(h.groundCoverKeepsOrder("NotDrawnYet.m2"), true, "not known to be either yet");
});

test("an opaque model keeps its first sphere over rebuilds; a blended one has three compute it from each field", async () => {
  const matrices = new Float32Array(4 * 16);
  for (let tuft = 0; tuft < 4; tuft++) new THREE.Matrix4().makeTranslation(tuft * 10, 0, 0).toArray(matrices, tuft * 16);
  const moved = () => {
    for (let tuft = 0; tuft < 4; tuft++) new THREE.Matrix4().makeTranslation(500 + tuft * 10, 0, 0).toArray(matrices, tuft * 16);
  };

  const opaque = await placeHarness([new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial({ alphaTest: 0.5 })]);
  opaque.h.placeGroundCover("A.m2", { matrices, count: 4, dirtyFrom: 0, dirtyTo: 4 }, client);
  const solid = opaque.h.groundCoverMeshes.get("A.m2").mesh;
  assert.equal(solid.boundingSphere, null, "three computes the first one when it first sorts the draw");
  solid.computeBoundingSphere();
  const first = solid.boundingSphere;
  moved();
  opaque.h.placeGroundCover("A.m2", { matrices, count: 4, dirtyFrom: 0, dirtyTo: 4 }, client);
  assert.strictEqual(solid.boundingSphere, first, "no walk over every tuft on a rebuild");

  const blended = await placeHarness([new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial({ transparent: true })]);
  blended.h.placeGroundCover("B.m2", { matrices, count: 4, dirtyFrom: 0, dirtyTo: 4 }, client);
  const mesh = blended.h.groundCoverMeshes.get("B.m2").mesh;
  mesh.computeBoundingSphere();
  moved();
  blended.h.placeGroundCover("B.m2", { matrices, count: 4, dirtyFrom: 0, dirtyTo: 4 }, client);
  assert.equal(mesh.boundingSphere, null, "its depth among the blended draws follows the field");

  // Why an opaque draw's depth does not matter: three orders opaque draws by material before depth, and these
  // materials are built for ground cover alone.
  const place = await rendererMember("#placeGroundCover");
  assertOrder(place, ["const buildKey = \"ground-cover|\" + this.#vegetationBuildKey(path)", "this.#wvmBuild(",
    "this.#builtModels, buildKey", "entry.mesh.instanceMatrix.array !== batch.matrices",
    "new THREE.InstancedMesh(built.geometry, built.materials, 0)",
    "mesh.instanceMatrix = new THREE.InstancedBufferAttribute(batch.matrices, 16)",
    "batch.dirtyFrom = 0", "mesh.count = batch.count", "if (batch.dirtyTo > batch.dirtyFrom)",
    "matrices.addUpdateRange(batch.dirtyFrom * 16, (batch.dirtyTo - batch.dirtyFrom) * 16)",
    "matrices.clearUpdateRanges()", "matrices.addUpdateRange(0, batch.count * 16)", "matrices.needsUpdate = true",
    "if (!instanceableBuild(entry.built.materials)) mesh.boundingSphere = null"], "the draw over the field's buffer");
  const three = await import("node:fs/promises").then((fs) => fs.readFile(
    new URL("../node_modules/three/src/renderers/webgl/WebGLRenderLists.js", import.meta.url), "utf8"));
  const painter = three.slice(three.indexOf("function painterSortStable"), three.indexOf("function reversePainterSortStable"));
  assertOrder(painter, ["a.groupOrder !== b.groupOrder", "a.renderOrder !== b.renderOrder", "a.material.id !== b.material.id",
    "a.z !== b.z"], "three's opaque order reads the depth only between two draws of one material");
});

test("the renderer scatters into matrices with the previous field handed back, and clips at the build radius", async () => {
  const update = await rendererMember("#updateGroundCover");
  assertOrder(update, ["this.#groundCoverField = scatterGroundCoverMatrices({", "cells: this.#groundCoverCells",
    "radius: radius + GROUND_COVER_MARGIN", "cap: Math.round(GROUND_COVER_BUDGET * this.#groundCoverDensity)",
    "}, this.#groundCoverField, (path) => this.#groundCoverKeepsOrder(path));",
    "if (!this.#groundCoverField.models.has(key)) this.#dropGroundCoverMesh(key)",
    "for (const [path, batch] of this.#groundCoverField.models) this.#placeGroundCover(path, batch, client)"],
  "one scatter, then the draws in the field's model order");
  assert.ok(!update.includes("scatterGroundCover("), "the number-array field is not built beside it");
});
