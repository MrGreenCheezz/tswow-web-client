import type { AssetWorkerJob } from "./AssetWorker.js";
import { TERRAIN_SPLAT_GENERATION } from "./TerrainSplatGeneration.js";
import { VISUAL_TILE_GENERATION } from "./VisualTileGeneration.js";

// 09.12 (13.09): the jobs of the two tile kinds whose generation this gateway names, and the command-line
// arguments of the one-shot generator that stands in for a worker. Both carry the generation, so the tools write
// the files this gateway serves (05.10-A7b-1, 05.10-A7b-7); a job without it is an older gateway's, and keeps its
// old bytes. Moved out of GatewayConfiguration.ts unchanged, so tests/visual-tile.test.mjs and
// tests/terrain-splat-v2.test.mjs check the values rather than the text.

/** The worker job of one `/visual/environment` tile, naming {@link VISUAL_TILE_GENERATION}. */
export function visualTileJob(map: number, gridX: number, gridY: number): AssetWorkerJob {
  return { kind: "visual-tile", map, gridX, gridY, generation: VISUAL_TILE_GENERATION };
}

/** `tools/generate-visual-tile.mjs`'s arguments for the same tile. */
export function visualTileArguments(map: number, gridX: number, gridY: number): string[] {
  return [String(map), String(gridX), String(gridY), VISUAL_TILE_GENERATION];
}

/** The worker job of one `/terrain-splat` tile, naming {@link TERRAIN_SPLAT_GENERATION}. */
export function terrainSplatJob(map: number, gridX: number, gridY: number): AssetWorkerJob {
  return { kind: "terrain-splat", map, gridX, gridY, generation: TERRAIN_SPLAT_GENERATION };
}

/** `tools/generate-terrain-splat.mjs`'s arguments for the same tile. */
export function terrainSplatArguments(map: number, gridX: number, gridY: number): string[] {
  return [String(map), String(gridX), String(gridY), TERRAIN_SPLAT_GENERATION];
}
