import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
// 09.12 (13.09): the module the source hook loads from src/ (tools/register-test-sources.mjs), not a hand transpile.
import { reachableTaxiRoutes } from "../dist/code/browser/data/TaxiMetadata.js";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("taxi routes use authored directed edges and reconstruct the cheapest valid path", async () => {
  const catalog = {
    nodes: [
      { id: 1, mapId: 0, name: "Начало", x: 0, y: 0, z: 0, mountCreatureIds: [1, 2] },
      { id: 2, mapId: 0, name: "Пересадка", x: 1, y: 0, z: 0, mountCreatureIds: [1, 2] },
      { id: 3, mapId: 0, name: "Финиш", x: 2, y: 0, z: 0, mountCreatureIds: [1, 2] },
      { id: 4, mapId: 0, name: "Нет рейса", x: 3, y: 0, z: 0, mountCreatureIds: [1, 2] },
    ],
    paths: [
      { id: 10, from: 1, to: 2, cost: 5 },
      { id: 11, from: 2, to: 3, cost: 7 },
      { id: 12, from: 1, to: 3, cost: 30 },
      { id: 13, from: 3, to: 1, cost: 1 },
    ],
  };

  const routes = reachableTaxiRoutes(catalog, 1, [1, 2, 3, 4]);
  assert.deepEqual(routes.map(({ destination, nodes, cost }) => [destination.name, nodes, cost]), [
    ["Пересадка", [1, 2], 5],
    ["Финиш", [1, 2, 3], 12],
  ]);
  assert.deepEqual(reachableTaxiRoutes(catalog, 3, [1]).map(({ nodes }) => nodes), [[3, 1]],
    "TaxiPath is directed; the reverse route exists only when authored");
  assert.deepEqual(reachableTaxiRoutes(catalog, 1, [1, 3]).map(({ nodes, cost }) => [nodes, cost]), [
    [[1, 3], 30],
  ], "an undiscovered intermediate node must not become a hidden shortcut");
});

// 09.12 (13.09): the gateway half of the test below, as the metadata and the route's answer over the dataset.
let dbcDirectory;
try {
  dbcDirectory = (await import("../tools/paths.mjs")).dbcDirectory();
} catch {
  dbcDirectory = undefined;
}
const withDataset = { skip: dbcDirectory ? false : "no tswow dataset on this machine" };

test("the flight network is TaxiNodes and TaxiPath, without the zero-cost rides a SEND_TAXI spell owns", withDataset, async () => {
  const [{ loadTaxiMetadata }, { openDbcFile }] = await Promise.all([
    import("../dist/code/gateway/TaxiMetadata.js"), import("../dist/code/gateway/Dbc.js"),
  ]);
  const [metadata, nodes, paths, spells] = await Promise.all([
    loadTaxiMetadata(dbcDirectory), openDbcFile(dbcDirectory, "TaxiNodes"), openDbcFile(dbcDirectory, "TaxiPath"),
    openDbcFile(dbcDirectory, "Spell"),
  ]);
  assert.deepEqual(metadata.nodes.map((node) => node.id), [...nodes.rows()].map((row) => nodes.id(row)).filter((id) => id > 0)
    .sort((a, b) => a - b), "every TaxiNodes row");
  const scripted = new Set();
  for (const row of spells.rows()) {
    for (let effect = 0; effect < 3; effect++) {
      if (spells.int(row, "Effect", effect) === 123) scripted.add(spells.int(row, "EffectMiscValue", effect));
    }
  }
  const served = new Set(metadata.paths.map((path) => path.id));
  let rides = 0;
  let paid = 0;
  for (const row of paths.rows()) {
    const id = paths.id(row);
    if (paths.int(row, "Cost") === 0 && scripted.has(id)) {
      rides++;
      assert.equal(served.has(id), false, `script-owned quest rides must not leak into a regular flight master's route graph (${id})`);
    } else if (paths.int(row, "Cost") > 0 && served.has(id)) paid++;
  }
  assert.ok(rides > 0, "the dataset has scripted rides, so the rule is exercised");
  assert.ok(paid > 0, "ordinary paid paths are served");
});

test("the gateway answers /dbc/taxi with that metadata", withDataset, async () => {
  const [{ loadTaxiMetadata }, { startGateway }] = await Promise.all([
    import("../dist/code/gateway/TaxiMetadata.js"), import("../dist/code/gateway/Gateway.js"),
  ]);
  const { copyFile, mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const box = await mkdtemp(join(tmpdir(), "webclient-taxi-route-"));
  for (const file of ["TaxiNodes.dbc", "TaxiPath.dbc", "Spell.dbc"]) await copyFile(join(dbcDirectory, file), join(box, file));
  const origin = "http://127.0.0.1:5173";
  const gateway = await startGateway({
    host: "127.0.0.1", port: 0, auth: { host: "127.0.0.1", port: 9 }, world: { host: "127.0.0.1", port: 9 },
    allowedOrigins: [origin], dbcDirectory: box, datasetPollMs: 0,
  });
  try {
    const response = await fetch(`http://127.0.0.1:${gateway.port}/dbc/taxi`, { headers: { origin } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), JSON.parse(JSON.stringify(await loadTaxiMetadata(box))));
  } finally {
    await gateway.close();
    await rm(box, { recursive: true, force: true });
  }
});

test("the gateway and native flight window are backed by TaxiNodes and TaxiPath metadata", async () => {
  // 09.12 (13.09): the gateway's pins are the two tests above (tools/dbd-tables.mjs naming both tables is shown by
  // openDbcFile reading them there); the old flight window's (ui/Npc.ts, plan 4.17) stay.
  const npc = await read("src/browser/ui/Npc.ts");
  assert.match(npc, /reachableTaxiRoutes\(catalog,\s*menu\.currentNode,\s*menu\.knownNodes\)/);
  assert.match(npc, /world\.takeTaxi\(menu\.guid,\s*route\.nodes\)/);
  assert.doesNotMatch(npc, /takeTaxi\(menu\.guid,\s*\[menu\.currentNode,\s*node\]\)/,
    "a discovered node is not proof that a direct TaxiPath edge exists");
});
