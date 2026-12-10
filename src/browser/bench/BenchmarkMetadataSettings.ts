import type { BenchmarkJsonObject } from "./BenchmarkManifest.js";
import type { WorldRendererGraphicsReadback } from "../render/WorldRenderer3D.js";

/**
 * 09.12 (out of `main.ts`): the settings a live benchmark record carries — the requested settings, with every value the
 * renderer reports as actually applied written over them, so the record says what was drawn and not only what was
 * asked for. With no renderer readback the requested settings stand as they are.
 */
export function benchmarkMetadataSettings(
  requestedSettings: BenchmarkJsonObject,
  applied: Readonly<WorldRendererGraphicsReadback> | undefined,
): BenchmarkJsonObject {
  return applied === undefined
    ? requestedSettings
    : {
        ...requestedSettings,
        lightingQuality: applied.lightingQuality,
        renderScale: applied.renderScalePercent,
        wmoOcclusion: applied.wmoOcclusion,
        characterAtlasAnisotropy: applied.characterAtlasAnisotropy,
        grassRadius: applied.grassRadius,
        grassDense: applied.grassDense,
        experimentalAerialHeightFog: applied.experimentalShaderProfile?.aerialHeightFog === true,
        experimentalTerrainMicroNormals: applied.experimentalShaderProfile?.terrainMicroNormals === true,
        experimentalWaterFresnel: applied.experimentalShaderProfile?.waterFresnel === true,
        experimentalWaterMicroWaves: applied.experimentalShaderProfile?.waterMicroWaves === true,
        experimentalWaterSunSparkle: applied.experimentalShaderProfile?.waterSunSparkle === true,
        experimentalWaterFoam: applied.experimentalShaderProfile?.waterFoam === true,
        experimentalVegetationWind: applied.experimentalShaderProfile?.vegetationWind === true,
        experimentalFantasyGlow: applied.experimentalShaderProfile?.fantasyGlow === true,
        // P3's applied override; the requested value already rides the settings blob spread above.
        underwaterOverlay: applied.underwaterOverlay,
        // And both independent post-process leaves: record what the renderer is actually doing.
        fullscreenGlow: applied.fullscreenGlow,
        godRays: applied.godRays,
      };
}
