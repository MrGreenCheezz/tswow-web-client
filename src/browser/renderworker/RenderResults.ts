/**
 * 22.10 ARC-2 S3a: everything the main thread reads back from the world renderer, as one record the renderer
 * fills — at the end of every `draw` (a throwing or early-returning one included), and wherever a published
 * value changes outside a frame (`setIndoors`, `setAtmosphereEffects`, `observeFrame`, the cadence resets,
 * `clearWorldResources`). The main thread reads it through the functions below instead of calling renderer
 * getters, so between two draws it answers exactly what the renderer's state answered then.
 *
 * Plain data only, so the record can cross from a DedicatedWorker by `postMessage` later: Maps of bigint keys
 * to typed arrays or plain records, primitives, plain objects; no functions, nothing of three.js. The record
 * and its rows are reused, so a frame allocates only rows for guids it has not published before.
 */

import type { AtmosphereAudioState, AtmosphereProfile } from "../sky/AtmosphereEffects.js";
import type { FarWmoFloorRow } from "../wmo/FarWmoFloors.js"; // 3.13 (15.11)
import { FRAME_BUDGET_SLOTS } from "../render/FrameBudgetProbe.js";
import type { PortraitOutput } from "../portrait/PortraitTargetData.js";
import type { RenderGpuEvent } from "../render/RendererReports.js";
import type { OwnSheathRigReport } from "../units/SheathCeremony.js"; // 5.05 (15.11, combat7)
import {
  CAMERA_DEFAULT_EYE_HEIGHT, CAMERA_DEFAULT_PIVOT_HEIGHT, CAMERA_EYE_BODY_SHARE, CAMERA_PIVOT_BODY_SHARE,
  cameraBodyHeight,
} from "../render/SceneCamera.js";

/** A unit row: the drawn height (`unit.height`), the camera's pivot and eye on that body, the fill's stamp. */
export const UNIT_RESULT_HEIGHT = 0;
export const UNIT_RESULT_PIVOT = 1;
export const UNIT_RESULT_EYE = 2;
export const UNIT_RESULT_STAMP = 3;
export const UNIT_RESULT_SIZE = 4;

/** 03.11 (6.37): a unit's name point (Wow.exe 0x0071fef0) in server coordinates, as drawn this frame; then the fill's stamp. */
export const UNIT_NAME_X = 0;
export const UNIT_NAME_Y = 1;
export const UNIT_NAME_Z = 2;
export const UNIT_NAME_STAMP = 3;
export const UNIT_NAME_SIZE = 4;

/** A game object row: its model box's eight world corners (x, y, z each), then the fill's stamp. */
export const PICK_CORNER_VALUES = 24;
export const PICK_RESULT_STAMP = 24;
export const PICK_RESULT_SIZE = 25;

/** One seated vehicle passenger of the renderer's last seat pass (VehiclePassengerPose.ts `place`). */
export interface SeatResult {
  /** The world-space step from the unit's own place to where its model was drawn. */
  x: number;
  y: number;
  z: number;
  /** HIDE_PASSENGER: no model while it sits there. */
  hidden: boolean;
  /** The seat pass that wrote it (`seatFrame`). */
  stamp: number;
}

/** 22.10 ARC-2 S4a: one watched melee swing as the renderer saw it once the units animated (SwingProgressWatch.ts). */
export interface SwingResult {
  /**
   * Was `renderer.meleeSwingProgress`: the clip fraction while shown, 1 once it ran out, undefined while it waits
   * in the queue, null when it left the queue without playing through.
   */
  progress: number | null | undefined;
  /** Whether its clip ever started (the entry's `started`). */
  started: boolean;
  /** The clip length in seconds the renderer resolved for a swing it could not draw (entry `payload.swingSeconds`). */
  swingSeconds: number | undefined;
  /**
   * 6.06 (15.11, combat7): not started yet because the rig's clip is still on the way (the entry's `waitingForClip`):
   * the attacker's model will play the swing, so its events are still to come — the cues hold rather than run the
   * nominal clock (game/SwingReactionHost.ts).
   */
  waitingForClip?: boolean;
}

/**
 * 5.05 (11.11): the active player's model as the sheath rule reads it (world/AnimationSheathRule.ts, Wow.exe 0x00738180):
 * the animation it plays — the upper-body action when one is on, else the base (0x00717260) — and how many animations
 * its model has started (0x007385c0), counted since the renderer began, with the last one's `keep` bit. The page judges
 * again whenever `starts` moves.
 */
export interface OwnAnimationResult {
  guid: bigint;
  animation: number;
  starts: number;
  /** 5.05 (11.11): the `keep` bit (play flag 0x20) of the last counted start: a spell kit's (0x0073b140), never another's. */
  keep: boolean;
  /**
   * 5.05 (15.11, combat7): the own rig's ToggleSheath guards (SheathCeremony.ts `publishOwnSheathRig`) on the
   * renderer's clock — a worker renderer's reach the page's key binding through here (game/OwnAnimationSheath.ts).
   */
  rig?: OwnSheathRigReport | undefined;
}

export interface RenderResults {
  /** Bumped by every fill of the rows below. */
  frame: number;
  /** 5.05 (11.11): the active player's model's animation and its non-kit starts; undefined before its model is drawn. */
  ownAnimation: OwnAnimationResult | undefined;
  /** Every unit the renderer holds (drawn this frame or kept in range), by guid. */
  readonly units: Map<bigint, Float64Array>;
  /** 03.11 (6.37): where the overlays hang from: every unit near the view subject. */
  readonly unitNames: Map<bigint, Float64Array>;
  /**
   * 06.10-7.24: the drawn model box of every game object the overlay can ask about — clickable, a model with a
   * box drawn this frame, within the overlay's 100 yards of the view subject (SimpleScene.ts).
   */
  readonly gameObjectCorners: Map<bigint, Float64Array>;
  /**
   * 5.16 (15.11): the units the camera saw in the last unit pass — in the view frustum and not in a map occluder's
   * shadow (UnitSceneSight.ts, Wow.exe's entity byte +0x25 that 0x0077F0B0 reads for Tab and the name plates).
   */
  readonly unitsSeen: Set<bigint>;
  /** 3.13 (15.11): the WMO floor under far objects, from the drawn buildings' groups (FarWmoFloors.ts). */
  readonly farWmoFloors: Map<bigint, FarWmoFloorRow>;
  /** 11.02-tails: the seated passengers of the last seat pass and that pass's number. */
  readonly seats: Map<bigint, SeatResult>;
  seatFrame: number;
  /** 5.33: the world camera's width over height (CameraClip.ts). */
  cameraAspect: number;
  /** 11.02 (04.11): where the asked unit's shot leaves from, world x, y, z (`setMuzzleUnit`, VehicleMuzzle.ts). */
  muzzle: { readonly guid: bigint; readonly x: number; readonly y: number; readonly z: number } | undefined;
  /** How far the storm sky has rolled in, 0 to 1. */
  weatherStorm: number;
  atmosphereProfile: Readonly<AtmosphereProfile>;
  /** The atmosphere controller's audio snapshot (a copy), undefined while there is no controller. */
  atmosphereAudio: AtmosphereAudioState | undefined;
  /** The observed RAF cadence. */
  fps: number;
  /** The last `setIndoors` answer. */
  indoors: boolean;
  /** The diagnostics status line, written by `endRenderFrame` on a frame whose inputs ask for it. */
  status: string;
  /**
   * 22.10 ARC-2 S3b: the portrait canvas operations — blanks and finished readbacks — oldest first, queued until
   * the page takes them (PortraitCanvasBridge.ts `drain`, which empties the list). Unlike the rest of the record
   * these are not overwritten per frame: each is applied exactly once.
   */
  readonly portraits: PortraitOutput[];
  /**
   * 22.10 ARC-2 S4a: every watched swing (by the id main gave `playUnitAction`) at the moment the units of the last
   * drawn frame had animated — where the renderer used to call `afterUnits` back. Rewritten by every frame that
   * reaches the units; `swingFrame` counts those frames, `swingNow` is that frame's `now` on the main clock.
   */
  readonly swings: Map<number, SwingResult>;
  swingFrame: number;
  swingNow: number;
  /**
   * 22.10 ARC-2 S4b: the RAF interval of the last `observeFrame` (was only its return value) and the renderer CPU
   * span of the last `endRenderFrame` that closed a frame (likewise) — what the benchmark runtime records.
   */
  frameInterval: number | undefined;
  rendererFrameMs: number | undefined;
  /**
   * 22.10 ARC-2 S4b: what a renderer realm with its own frame-budget sensor (RenderHost `frameBudgetProbe`) spent
   * per limiter since the page last merged it, and whether anything is waiting (RendererReports.ts). Always zero in
   * the page, whose renderer writes the page's sensor itself.
   */
  readonly budgetMs: Float64Array;
  budgetPending: boolean;
  /** 22.10 ARC-2 S4b: GPU timer events a renderer realm queued for the page's observer, oldest first. */
  readonly gpuEvents: RenderGpuEvent[];
  /** 22.10 ARC-2 S4b: image URLs that failed in a renderer realm, for the page's patch-chain check (PatchChainSuspect.ts). */
  readonly patchChainSuspects: string[];
}

export function createRenderResults(atmosphereProfile: Readonly<AtmosphereProfile>): RenderResults {
  return {
    frame: 0, ownAnimation: undefined, // 5.05 (11.11)
    units: new Map(), unitNames: new Map(), gameObjectCorners: new Map(), seats: new Map(), seatFrame: 0,
    unitsSeen: new Set(), farWmoFloors: new Map(), // 5.16, 3.13 (15.11)
    cameraAspect: 1, muzzle: undefined, weatherStorm: 0, atmosphereProfile, atmosphereAudio: undefined, fps: 0, indoors: false, status: "",
    portraits: [], swings: new Map(), swingFrame: 0, swingNow: 0,
    frameInterval: undefined, rendererFrameMs: undefined, // 22.10 ARC-2 S4b
    budgetMs: new Float64Array(FRAME_BUDGET_SLOTS), budgetPending: false, gpuEvents: [], patchChainSuspects: [],
  };
}

/** The row for this guid, made on first use; the caller writes every value and the stamp. */
export function resultRow(rows: Map<bigint, Float64Array>, guid: bigint, size: number): Float64Array {
  let row = rows.get(guid);
  if (row === undefined) {
    row = new Float64Array(size);
    rows.set(guid, row);
  }
  return row;
}

/** Drops the rows a fill did not stamp; called only when the map holds more rows than the fill wrote. */
export function dropStaleRows(rows: Map<bigint, Float64Array>, stampAt: number, stamp: number): void {
  for (const [guid, row] of rows) if (row[stampAt] !== stamp) rows.delete(guid);
}

// ---- the main thread's reader: what the old getters answered, from the record ----------------------------

/** 03.11 (6.37): a unit's name point as drawn, undefined for a unit that has none this frame. */
export function resultUnitNamePoint(results: RenderResults | undefined, guid: bigint): Float64Array | undefined {
  return results?.unitNames.get(guid);
}

/** Was `renderer.unitHeight(guid)`: the drawn body's height, undefined for a unit the renderer does not hold. */
export function resultUnitHeight(results: RenderResults | undefined, guid: bigint): number | undefined {
  return results?.units.get(guid)?.[UNIT_RESULT_HEIGHT];
}

/**
 * Was `renderer.unitPivotHeight(guid)`. A guid it does not hold gets what `#bodyHeight` gave it: the clamped
 * constant plus a saddle and a seat lift of 0.
 */
export function resultUnitPivotHeight(results: RenderResults | undefined, guid: bigint): number | undefined {
  if (results === undefined) return undefined;
  const row = results.units.get(guid);
  return row === undefined
    ? cameraBodyHeight(undefined, undefined, CAMERA_PIVOT_BODY_SHARE, CAMERA_DEFAULT_PIVOT_HEIGHT) + 0 + 0
    : row[UNIT_RESULT_PIVOT];
}

/** Was `renderer.unitEyeHeight(guid)`. */
export function resultUnitEyeHeight(results: RenderResults | undefined, guid: bigint): number | undefined {
  if (results === undefined) return undefined;
  const row = results.units.get(guid);
  return row === undefined
    ? cameraBodyHeight(undefined, undefined, CAMERA_EYE_BODY_SHARE, CAMERA_DEFAULT_EYE_HEIGHT) + 0 + 0
    : row[UNIT_RESULT_EYE];
}

/** Was `renderer.gameObjectPickCorners(object, out)`: false (and `out` untouched) without a drawn box. */
export function resultGameObjectCorners(results: RenderResults | undefined, guid: bigint, out: Float64Array): boolean {
  const row = results?.gameObjectCorners.get(guid);
  if (row === undefined) return false;
  for (let index = 0; index < PICK_CORNER_VALUES; index++) out[index] = row[index]!;
  return true;
}
