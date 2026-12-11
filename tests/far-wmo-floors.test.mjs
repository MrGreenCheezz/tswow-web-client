import assert from "node:assert/strict";
import test from "node:test";

// 3.13 (15.11): the WMO floor under an object past the collision, cast by the renderer through the group triangles of
// the buildings it holds — Wow.exe 0x007C2A70 → 0x007C28F0: a segment from 0.1 above the feet to 1000 below, and with
// nothing below the same segment upwards (.runtime/re-2026-11-15/go8/d.c, e.c).

const {
  FAR_WMO_CASTS_PER_PASS, FAR_WMO_COLUMNS_MIN_TRIANGLES, FAR_WMO_COLUMNS_PER_MESH, FAR_WMO_NEAR, FAR_WMO_PASS_BUDGET_MS, FAR_WMO_RECHECK_MS, FarWmoFloors,
  buildMeshColumns, castFarWmoFloor, columnsHitFraction, segmentHitFraction,
} = await import("../dist/code/browser/wmo/FarWmoFloors.js");

const IDENTITY = { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };

/** A square at height `y` (scene axes: WoW x, z, −y) over x, z ∈ [-half, half] around (cx, cz), as two triangles. */
function square(cx, cz, half, y) {
  return {
    positions: new Float32Array([cx - half, y, cz - half, cx + half, y, cz - half, cx + half, y, cz + half, cx - half, y, cz + half]),
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
  };
}

/**
 * A building whose model space is the scene (identity placement): group 0 a room with its floor at 5 over WoW
 * x ∈ [100, 120], y ∈ [-10, 10]; group 1 a street open to the sky (MOGP 0x8) at 0 over x ∈ [130, 150].
 */
function inn(overrides = {}) {
  return {
    name: "World\\wmo\\Azeroth\\Buildings\\Inn\\Inn.wmo",
    worldToModel: IDENTITY,
    model: {
      groups: [
        { flags: 0x2000, mesh: square(110, 0, 10, 5) },
        { flags: 0x8, mesh: square(140, 0, 10, 0) },
      ],
    },
    boxes: [
      { min: { x: 100, y: 4, z: -10 }, max: { x: 120, y: 12, z: 10 } },
      { min: { x: 130, y: -1, z: -10 }, max: { x: 150, y: 3, z: 10 } },
    ],
    ...overrides,
  };
}

test("the segment: the nearest triangle under the feet, either winding", () => {
  const floor = square(0, 0, 1, 5);
  assert.equal(segmentHitFraction([0, 6, 0, 0, -4, 0], floor.positions, floor.indices, Infinity), 0.1);
  const flipped = { positions: floor.positions, indices: new Uint16Array([0, 2, 1, 0, 3, 2]) };
  assert.equal(segmentHitFraction([0, 6, 0, 0, -4, 0], flipped.positions, flipped.indices, Infinity), 0.1);
  assert.equal(segmentHitFraction([3, 6, 0, 3, -4, 0], floor.positions, floor.indices, Infinity), Infinity, "beside it");
});

test("castFarWmoFloor: the room's floor under the feet, the street's flags, the model as the collision names it", () => {
  const room = castFarWmoFloor([inn()], 110, 0, 5.05);
  assert.equal(room.model, "inn.wmo");
  assert.equal(room.groupFlags ?? room.flags, 0x2000);
  assert.ok(Math.abs(room.floorZ - 5) < 1e-6);
  assert.equal(room.up, false);
  const street = castFarWmoFloor([inn()], 140, 0, 0);
  assert.equal(street.flags, 0x8);
  const open = castFarWmoFloor([inn()], 200, 0, 0);
  assert.equal(open.model, "");
  assert.ok(Number.isNaN(open.floorZ));
});

test("castFarWmoFloor: nothing below, so the segment goes up (0x007C28F0): a roof over the feet", () => {
  const roof = castFarWmoFloor([inn()], 110, 0, 1);
  assert.equal(roof.up, true);
  assert.equal(roof.model, "inn.wmo");
  assert.ok(Math.abs(roof.floorZ - 5) < 1e-6);
});

test("castFarWmoFloor: a group over the point whose mesh has not arrived leaves the object unknown", () => {
  const held = inn();
  held.model.groups[0] = { flags: 0x2000 };
  assert.equal(castFarWmoFloor([held], 110, 0, 5.05), undefined);
  assert.equal(castFarWmoFloor([held], 140, 0, 0).flags, 0x8, "elsewhere the building still answers");
});

test("castFarWmoFloor: a placed building — the segment goes into the model's space", () => {
  // The model sits 1000 yards east in the scene: worldToModel shifts x back by 1000.
  const moved = inn({ worldToModel: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -1000, 0, 0, 1] },
    boxes: [{ min: { x: 1100, y: 4, z: -10 }, max: { x: 1120, y: 12, z: 10 } }, undefined] });
  assert.equal(castFarWmoFloor([moved], 1110, 0, 5.05).model, "inn.wmo");
  assert.equal(castFarWmoFloor([moved], 110, 0, 5.05).model, "", "the model's own coordinates are not the scene's");
});

/** A clock that stands still: a pass's time budget (12.26) never ends it, so the counts below do not depend on the machine. */
const STILL = () => 0;

function objects(entries) {
  return new Map(entries.map(([guid, x, y, z, typeId = 3]) => [guid, { guid, typeId, position: { x, y, z } }]));
}

test("FarWmoFloors: only the ring past the collision, once a second, again after a move; rows follow the objects", () => {
  const floors = new FarWmoFloors(STILL);
  const rows = new Map();
  const environment = new Map([[1, { wmo: inn() }], [2, { wmo: undefined }]]);
  const player = { x: 0, y: 0 };
  let world = objects([[10n, 110, 0, 5.05], [11n, FAR_WMO_NEAR - 5, 0, 0], [12n, 140, 0, 0, 5], [13n, 110, 0, 5.05, 7]]);
  floors.publish(rows, world, player, 0, environment, 0);
  assert.deepEqual([...rows.keys()].sort(), [10n, 12n], "near objects are the collision's; a corpse is not listed");
  assert.equal(rows.get(10n).model, "inn.wmo");
  assert.equal(rows.get(12n).groupFlags, 0x8, "game objects too (the town tracker)");
  assert.equal(floors.casts, 2);
  floors.publish(rows, world, player, 0, environment, 500);
  assert.equal(floors.casts, 2);
  world = objects([[10n, 140, 0, 0], [12n, 140, 0, 0, 5]]);
  floors.publish(rows, world, player, 0, environment, 800);
  assert.equal(floors.casts, 2, "moved, but within the second of its last cast");
  floors.publish(rows, world, player, 0, environment, FAR_WMO_RECHECK_MS + 10);
  assert.equal(floors.casts, 3, "a second on, the moved one is cast again");
  assert.equal(rows.get(10n).groupFlags, 0x8);
  floors.publish(rows, world, player, 0, environment, 2 * FAR_WMO_RECHECK_MS + 100);
  assert.equal(floors.casts, 3, "standing still: no cast");
  floors.publish(rows, objects([[12n, 140, 0, 0, 5]]), player, 0, environment, 3 * FAR_WMO_RECHECK_MS);
  assert.deepEqual([...rows.keys()], [12n], "a gone object's row goes");
  floors.publish(rows, undefined, player, 0, environment, 4 * FAR_WMO_RECHECK_MS);
  assert.equal(rows.size, 0, "no world: no rows");
});

test("FarWmoFloors: a building drawn later is cast again for an object that stood still", () => {
  const floors = new FarWmoFloors(STILL);
  const rows = new Map();
  const environment = new Map();
  const world = objects([[10n, 110, 0, 5.05]]);
  floors.publish(rows, world, { x: 0, y: 0 }, 0, environment, 0);
  assert.equal(rows.get(10n).model, "");
  environment.set(1, { wmo: inn() });
  floors.publish(rows, world, { x: 0, y: 0 }, 0, environment, FAR_WMO_RECHECK_MS + 1);
  assert.equal(rows.get(10n).model, "inn.wmo");
});

test("FarWmoFloors: at most a fixed number of casts a pass; the rest come on the next", () => {
  const floors = new FarWmoFloors(STILL);
  const rows = new Map();
  const environment = new Map([[1, { wmo: inn() }]]);
  const entries = [];
  for (let index = 0; index < FAR_WMO_CASTS_PER_PASS + 5; index++) entries.push([BigInt(100 + index), 110, 0, 5.05]);
  const world = objects(entries);
  floors.publish(rows, world, { x: 0, y: 0 }, 0, environment, 0);
  assert.equal(rows.size, FAR_WMO_CASTS_PER_PASS);
  floors.publish(rows, world, { x: 0, y: 0 }, 0, environment, 250);
  assert.equal(rows.size, FAR_WMO_CASTS_PER_PASS + 5);
});

// 11.12 (12.26): measured on the stand with a server's real spawns in Dalaran — a cast walked every triangle of every
// group over the object (112 thousand a cast, 1.4 ms) and every change of the held buildings made all 220 objects of
// the ring due again: 130 casts a second in batches of 40 to 49 ms. A group's triangles are now listed by the cell of a
// grid laid across the segment, and a change of the held buildings recasts only the objects such a building stands over.

/** A deterministic generator (the tests' own, no Math.random). */
function random(seed) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}

/** `count` triangles of mixed sizes scattered through a box of `size` around the origin. */
function soup(count, size, next) {
  const positions = new Float32Array(count * 9);
  const indices = new Uint32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const reach = next() < 0.1 ? size * 0.5 : size * 0.04;
    const cx = (next() - 0.5) * size, cy = (next() - 0.5) * size, cz = (next() - 0.5) * size;
    for (let corner = 0; corner < 3; corner++) {
      positions[i * 9 + corner * 3] = cx + (next() - 0.5) * reach;
      positions[i * 9 + corner * 3 + 1] = cy + (next() - 0.5) * reach;
      positions[i * 9 + corner * 3 + 2] = cz + (next() - 0.5) * reach;
      indices[i * 3 + corner] = i * 3 + corner;
    }
  }
  return { positions, indices };
}

test("the grid across a direction answers as the walk of every triangle does, down and up, upright and tilted", () => {
  const next = random(20261211);
  const directions = [[0, 1, 0], [0, 0, 1], [1, 0, 0], [0.36, 0.8, 0.48], [-0.6, 0, 0.8]];
  let hits = 0;
  for (const [dx, dy, dz] of directions) {
    const mesh = soup(3000, 200, next);
    const columns = buildMeshColumns(mesh.positions, mesh.indices, dx, dy, dz);
    assert.ok(columns.cellsU > 1, "a mesh of this size is cut into cells");
    for (let cast = 0; cast < 400; cast++) {
      const ox = (next() - 0.5) * 220, oy = (next() - 0.5) * 220, oz = (next() - 0.5) * 220;
      const length = (next() < 0.5 ? 1 : -1) * (50 + next() * 400);
      const segment = [ox, oy, oz, ox + dx * length, oy + dy * length, oz + dz * length];
      const walked = segmentHitFraction(segment, mesh.positions, mesh.indices, Infinity);
      assert.equal(columnsHitFraction(columns, segment, mesh.positions, mesh.indices, Infinity), walked);
      if (walked !== Infinity) hits++;
    }
  }
  assert.ok(hits > 300, `the casts do hit (${hits})`);
});

test("the grid: a flat mesh, one triangle, an empty list", () => {
  const floor = square(0, 0, 10, 5);
  const columns = buildMeshColumns(floor.positions, floor.indices, 0, -1, 0);
  const down = [3, 6, -4, 3, -4, -4];
  const walked = segmentHitFraction(down, floor.positions, floor.indices, Infinity);
  assert.ok(Math.abs(walked - 0.1) < 1e-12);
  assert.equal(columnsHitFraction(columns, down, floor.positions, floor.indices, Infinity), walked);
  assert.equal(columnsHitFraction(columns, [30, 6, 0, 30, -4, 0], floor.positions, floor.indices, Infinity), Infinity, "beside the grid");
  // Seen edge on, the mesh has no width across the direction: one row of cells still answers.
  const wall = buildMeshColumns(floor.positions, floor.indices, 1, 0, 0);
  assert.equal(columnsHitFraction(wall, [-20, 5, 0, 20, 5, 0], floor.positions, floor.indices, Infinity), Infinity, "along the plane: no crossing");
  assert.equal(buildMeshColumns(new Float32Array(0), new Uint16Array(0), 0, 1, 0), undefined);
});

/** A floor of `cells` by `cells` squares at height `y` over x, z ∈ [cx − half, cx + half] (two triangles a square). */
function tiled(cx, cz, half, y, cells) {
  const positions = [];
  const indices = [];
  const step = 2 * half / cells;
  for (let row = 0; row <= cells; row++) for (let column = 0; column <= cells; column++) positions.push(cx - half + column * step, y, cz - half + row * step);
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      const a = row * (cells + 1) + column;
      indices.push(a, a + 1, a + cells + 2, a, a + cells + 2, a + cells + 1);
    }
  }
  return { positions: new Float32Array(positions), indices: new Uint16Array(indices) };
}

test("castFarWmoFloor: a group large enough for the grid answers as a small one — floor, roof, placed, beside", () => {
  const floor = tiled(110, 0, 10, 5, 12);
  assert.ok(floor.indices.length / 3 >= FAR_WMO_COLUMNS_MIN_TRIANGLES);
  const large = inn();
  large.model.groups[0] = { flags: 0x2000, mesh: floor };
  for (const [x, y] of [[110, 0], [100.5, 9.5], [119.9, -9.9], [113.37, 4.21]]) {
    const hit = castFarWmoFloor([large], x, y, 5.05);
    assert.equal(hit.model, "inn.wmo");
    assert.ok(Math.abs(hit.floorZ - 5) < 1e-6);
    assert.equal(castFarWmoFloor([large], x, y, 1).up, true, "the same floor from below is a roof");
  }
  assert.equal(castFarWmoFloor([large], 125, 0, 5.05).model, "", "between the room and the street");
  // The same mesh under a copy of the building turned a quarter about the vertical: scene (x, y, z) is the model's
  // (z, y, −x), so the model's floor at (110, 5, 0) stands at the scene's (0, 5, 110) — WoW (0, −110).
  const turned = inn({ worldToModel: { elements: [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1] },
    boxes: [{ min: { x: -10, y: 4, z: 100 }, max: { x: 10, y: 12, z: 120 } }, undefined] });
  turned.model.groups[0] = { flags: 0x2000, mesh: floor };
  const quarter = castFarWmoFloor([turned], 3, -110, 5.05);
  assert.equal(quarter.model, "inn.wmo");
  assert.ok(Math.abs(quarter.floorZ - 5) < 1e-6);
  assert.equal(castFarWmoFloor([turned], 3, -125, 5.05).model, "", "beside the turned copy");
});

test("castFarWmoFloor: copies of one building tilted each its own way answer as the walk of every triangle does", () => {
  const next = random(7);
  const mesh = soup(600, 40, next);
  // More ways than a mesh keeps grids for: the last copies are walked triangle by triangle.
  for (let copy = 0; copy < FAR_WMO_COLUMNS_PER_MESH + 2; copy++) {
    const angle = 0.1 * copy;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    // The scene turned about its x axis into the model's space.
    const worldToModel = { elements: [1, 0, 0, 0, 0, cos, sin, 0, 0, -sin, cos, 0, 0, 0, 0, 1] };
    const placed = { name: "World\\wmo\\Tilted.wmo", worldToModel, model: { groups: [{ flags: 0x2000, mesh }] },
      boxes: [{ min: { x: -100, y: -100, z: -100 }, max: { x: 100, y: 100, z: 100 } }] };
    for (let cast = 0; cast < 60; cast++) {
      const x = (next() - 0.5) * 40, y = (next() - 0.5) * 40, z = 30;
      const hit = castFarWmoFloor([placed], x, y, z);
      const segment = [x, (z + 0.1) * cos + y * sin, (z + 0.1) * sin - y * cos,
        x, (z + 0.1 - 1000) * cos + y * sin, (z + 0.1 - 1000) * sin - y * cos];
      const walked = segmentHitFraction(segment, mesh.positions, mesh.indices, Infinity);
      if (walked === Infinity) continue;
      assert.equal(hit.up, false);
      assert.ok(Math.abs(hit.floorZ - (z + 0.1 - 1000 * walked)) < 1e-6, `copy ${copy}, cast ${cast}`);
    }
  }
});

test("FarWmoFloors: a building that comes or goes elsewhere does not cast an object again; one over it does", () => {
  const floors = new FarWmoFloors(STILL);
  const rows = new Map();
  const elsewhere = inn({ name: "World\\wmo\\Azeroth\\Buildings\\Barn\\Barn.wmo",
    boxes: [{ min: { x: 500, y: 4, z: -10 }, max: { x: 520, y: 12, z: 10 } }, { min: { x: 530, y: -1, z: -10 }, max: { x: 550, y: 3, z: 10 } }] });
  const environment = new Map([[1, { wmo: inn() }]]);
  const world = objects([[10n, 110, 0, 5.05], [12n, 140, 0, 0, 5]]);
  const player = { x: 0, y: 0 };
  floors.publish(rows, world, player, 0, environment, 0);
  assert.equal(floors.casts, 2);
  environment.set(2, { wmo: elsewhere });
  floors.publish(rows, world, player, 0, environment, FAR_WMO_RECHECK_MS + 1);
  environment.delete(2);
  floors.publish(rows, world, player, 0, environment, 2 * FAR_WMO_RECHECK_MS + 2);
  assert.equal(floors.casts, 2, "the held buildings changed twice, none of them over the two objects");
  assert.equal(rows.get(10n).model, "inn.wmo");
  // The inn itself is taken away and placed again (a new placement of the same building): both are cast again.
  environment.set(1, { wmo: inn() });
  floors.publish(rows, world, player, 0, environment, 3 * FAR_WMO_RECHECK_MS + 3);
  assert.equal(floors.casts, 4);
  environment.delete(1);
  floors.publish(rows, world, player, 0, environment, 4 * FAR_WMO_RECHECK_MS + 4);
  assert.equal(floors.casts, 6);
  assert.equal(rows.get(10n).model, "", "and the building that went leaves no floor");
});

test("FarWmoFloors: a pass that has taken its time casts no more; the rest come on the next passes", () => {
  let time = 0;
  // Every reading of the clock is a millisecond on: one at the pass's start, one after each cast.
  const floors = new FarWmoFloors(() => time++);
  const rows = new Map();
  const environment = new Map([[1, { wmo: inn() }]]);
  const entries = [];
  for (let index = 0; index < 10; index++) entries.push([BigInt(100 + index), 110, 0, 5.05]);
  const world = objects(entries);
  floors.publish(rows, world, { x: 0, y: 0 }, 0, environment, 0);
  assert.equal(floors.casts, FAR_WMO_PASS_BUDGET_MS, "a cast a millisecond: the budget's worth");
  for (let pass = 1; pass < 10; pass++) floors.publish(rows, world, { x: 0, y: 0 }, 0, environment, pass * 250);
  assert.equal(rows.size, 10, "every object is answered in the end");
  assert.equal(floors.casts, 10, "each once");
});
