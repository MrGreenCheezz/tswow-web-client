import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as THREE from "three";
import ts from "typescript";
import { ENVIRONMENT_WARM_INTERIOR_BUDGET, selectEnvironment } from "../dist/code/browser/render/WorldRenderer3D.js";
import {
  callArguments, methodHarness, readSource, rendererMember, rendererSource, withInertFields,
} from "./source-pins.mjs";

const terrainSplat = await readSource("browser/terrain/TerrainSplat.ts");
const wmoOcclusion = await readSource("browser/wmo/WmoOcclusion.ts");
const gateway = await readSource("gateway/Gateway.ts");
const fingerprint = await readSource("gateway/DatasetFingerprint.ts");
const visualTileGenerator = await readFile(new URL("../tools/generate-visual-tile.mjs", import.meta.url), "utf8");

function currentPortalSelector() {
  const source = wmoOcclusion.replace(/^import[^\n]*\n/gm, "").replaceAll("export ", "");
  const javascript = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  return Function(`${javascript}; return selectWmoPortalGroups;`)();
}

test("terrain micro-normal does not paint either chunk or tile boundaries into the light", () => {
  assert.doesNotMatch(terrainSplat, /fract\(vSplatUv\s*\*\s*16\.0\)/,
    "a repeated 16x16 mask paints the authored chunk grid into the light");
  assert.doesNotMatch(terrainSplat, /terrainTileEdge(?:Distance|Footprint|Width|Fade)/,
    "even a one-tile edge mask paints a straight zero-normal strip along every ADT join");
  assert.doesNotMatch(terrainSplat, /smoothstep\(0\.0,\s*0\.012,\s*terrainTileEdgeDistance\)/,
    "a fixed 0.012 tile-UV fade is a visible 6.4-yard strip on every tile side");
  assert.match(terrainSplat, /terrainMicroGradient\s*\*=\s*0\.08\s*\*\s*terrainMicroOutlierFade\s*\*\s*terrainDistanceFade/,
    "only implausible derivative spikes and distance should bound the subtle profile");
});

test("portal refinement seeds both the camera and the player so a third-person doorway cannot empty the inn", async () => {
  const select = currentPortalSelector();
  const groups = [
    {
      bounds: { minX: -0.5, minY: -0.5, minZ: -0.5, maxX: 0.5, maxY: 0.5, maxZ: 0.5 },
      indoor: true, exterior: false, portalStart: 0, portalCount: 1,
    },
    {
      bounds: { minX: 1.5, minY: -0.5, minZ: -0.5, maxX: 2.5, maxY: 0.5, maxZ: 0.5 },
      indoor: true, exterior: false, portalStart: 1, portalCount: 1,
    },
  ];
  const portals = {
    // The portal is outside the camera aperture. Camera-only traversal therefore cannot reach
    // room 1; the player's containing room is the conservative second seed that keeps it present.
    vertices: new Float32Array([10, 10, 0, 11, 10, 0, 10, 11, 0]),
    definitions: [{ startVertex: 0, vertexCount: 3 }],
    references: [{ portal: 0, group: 1 }, { portal: 0, group: 0 }],
  };
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const selected = select(
    groups, portals, [0, 1],
    { x: 0, y: 0, z: 0 }, identity,
    { x: 2, y: 0, z: 0 },
  );
  assert.deepEqual(selected.groups, [0, 1]);
  assert.equal(selected.used, true);
  assert.equal(selected.culled, 0);

  // 13.09 (09.12): by member and argument position.
  const update = await rendererMember("#updateWmoGroups");
  assert.ok(update.includes("this.#wmoViewerModel.set(player.x, player.z, -player.y).applyMatrix4(placed.worldToModel)"),
    "the production caller must convert WoW x/y/z into the renderer's x/z/-y scene frame before model space");
  assert.deepEqual(callArguments(update, "selectWmoPortalGroups").slice(3, 6),
    ["this.#wmoCameraModel", "this.#wmoModelToClip.elements", "this.#wmoViewerModel"],
    "a selector-only fix is inert unless the renderer passes the player seed");
});

test("an indoor WMO fog record never replaces the whole scene fog seen through a door", async () => {
  // 05.10-A7b-2 (7.12): the client's one fog per frame — the room's record does become the scene's
  // fog while the camera is in it, behind `renderSwitches.wmoRoomFogOnScene`; switched off, nothing
  // touches the scene fog (the reading this test guarded until then). 13.09 (09.12): `#applyWmoFogCandidate` run as
  // written, both ways.
  const switches = { wmoRoomFogOnScene: false };
  const Harness = await methodHarness(await rendererSource(), "WorldRenderer3D", ["#applyWmoFogCandidate"], {
    THREE, renderSwitches: switches, wmoGroupLandFog: () => true, wmoRoomFogFor: () => true,
    mixZoneIntoRoomFog() {}, shapeWmoRoomFog() {},
  });
  const run = () => {
    const h = withInertFields(new Harness());
    Object.assign(h, {
      wmoFogCandidate: { fogs: [], fogIds: [], x: 0, y: 0, z: 0, share: 1, shaped: false },
      underwater: false, sceneFogDensity: 1, interiorFogDensity: 1, wmoRoomFogApplied: false,
      wmoRoomFog: { r: 0.98, g: 0.81, b: 0.62, near: 5, far: 83.3333, density: 1 }, wmoZoneFog: {}, wmoZoneRgb: {},
      wmoInteriorFog: { colour: { value: new THREE.Color(1, 1, 1) }, near: { value: 100 }, far: { value: 500 } },
      scene: { fog: new THREE.Fog(0xffffff, 100, 500) },
    });
    h.applyWmoFogCandidate();
    return h;
  };
  const off = run();
  assert.deepEqual([off.scene.fog.near, off.scene.fog.far, off.scene.fog.color.getHex()], [100, 500, 0xffffff],
    "Goldshire's peach 83-yard MFOG is room metadata, not a global outdoor fog state");
  assert.equal(off.wmoRoomFogApplied, false);
  assert.equal(off.wmoInteriorFog.far.value, 83.3333,
    "the authored room record stays available to the WMO-only material path");
  switches.wmoRoomFogOnScene = true;
  const on = run();
  assert.deepEqual([on.scene.fog.near, on.scene.fog.far], [5, 83.3333], "switched on, the room's fog is the frame's");
  assert.equal(on.wmoRoomFogApplied, true);
});

test("Goldshire inn furniture cannot be evicted by the interior draw quota while still in the room", () => {
  // Placement 71414 contains 338 MODD records. Measured from its real visual tiles, 107 are within
  // 10 yards and 275 within 20, so the old quota of 120 made ordinary camera/player movement swap
  // visible tables and chairs for nearer bottles and cutlery even though everything remained in
  // range. Static duplicates are instanced later, so this is placement admission, not 338 draws.
  // 13.09 (09.12): the draw quota is read off `selectEnvironment`'s answer (the constant is not exported).
  const interior = Array.from({ length: 1000 }, (_, index) => ({ id: -(index + 1), kind: "m2", name: "CHAIR.M2",
    interior: true, x: 2 + (index % 10) * 0.1, y: 1, z: 0, rotationX: 0, rotationY: 0, rotationZ: 0, scale: 1 }));
  const drawBudget = selectEnvironment(interior, { x: 0, y: 0, z: 0, orientation: 0 }).length;
  const warmBudget = ENVIRONMENT_WARM_INTERIOR_BUDGET;
  assert.ok(drawBudget >= 338, `interior draw budget ${drawBudget} cannot hold Goldshire inn's 338 doodads`);
  assert.ok(warmBudget >= drawBudget * 3,
    `warm interior budget ${warmBudget} must retain three previous ${drawBudget}-placement view sectors`);
});

test("legacy visual tiles are invalidated once so indoor MODR lighting reaches every map", () => {
  // 05.10-A7b-1: v5 (tests/visual-tile.test.mjs); v4 remains the generation of a job that names none.
  assert.match(visualTileGenerator, /LEGACY_VISUAL_TILE_GENERATION = ["']visual-tile-v4["']/,
    "new visual-tile stamps need an explicit generator generation");
  assert.match(visualTileGenerator, /sourceStamp\(archives, \{\s*generation,/);
  assert.match(gateway, /ensureCurrent\(filename,\s*\{\s*generation:\s*VISUAL_TILE_GENERATION\s*\}/,
    "the route must reject tiles built before WMO group ownership was available");
  assert.match(fingerprint, /options\.generation[\s\S]{0,180}?stamp\?*\.generation/,
    "cache validation must compare the route's requested generation with its stamp");
  assert.match(visualTileGenerator,
    /wmo-doodad-light-v1\\0\$\{rootPath\.toLowerCase\(\)\}/,
    "the persistent WMO parse cache is keyed by a normalized root path, not by one ADT");
  assert.match(visualTileGenerator,
    /stampIsCurrent\(destination,\s*archives,\s*inputs\)[\s\S]{0,900}parseWmoDoodadSets\(rootData,\s*groups\)/,
    "a current source-stamped root cache must avoid rereading every WMO group for each city tile");
  assert.match(visualTileGenerator,
    /validParsedWmoDoodadSets\(cached\.sets\)[\s\S]{0,1400}writeFile\(temporary,[\s\S]{0,300}rename\(temporary,\s*destination\)/,
    "cached JSON must be structurally validated and atomically published before it is trusted");
  assert.match(visualTileGenerator, /paths:\s*\[rootPath,\s*\.\.\.groupPaths\]/,
    "a changed MODR/MOCV group must invalidate the shared root parse cache");
});
