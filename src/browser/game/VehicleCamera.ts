import { zoomedDistance } from "./CameraRig.js";
import { CAMERA_FIRST_PERSON_DISTANCE, CAMERA_MAX_DISTANCE, CAMERA_MIN_DISTANCE } from "../ui/SimpleScene.js"; // 11.02-input
import type { VehicleCatalog, VehicleEntry, VehicleSeatEntry } from "../../world/VehicleDbc.js";
import { VEHICLE_SEAT_FLAGS, isVehicleCarrierGuid } from "../../world/VehicleSeatModel.js";
import type { WorldObjectState } from "../../world/WorldState.js";
import { VEHICLE_FLAG_CAMERA_FADE } from "../units/VehicleCameraFade.js";

/**
 * 11.02-G: the camera of a character seated in a vehicle, driver or passenger — what the seat's and
 * the vehicle's rows (VehicleDbc.ts) do to it, and when.
 *
 * Read from Wow.exe 3.3.5a 12340 (Ghidra, read-only; .runtime/re-2026-10-03/l1102gf3/r1-r7.c):
 *
 * - Who the camera watches: on the passenger state change (VehiclePassenger_C 0x007489c0) the camera's
 *   target becomes the vehicle when the seat has CAN_CONTROL (0x800), otherwise the passenger itself.
 *   The core does the same with PLAYER_FARSIGHT, which ViewSubject.ts follows: a driver's camera
 *   pivots on the vehicle, a passenger's on the character in its seat.
 * - The vehicle camera is applied by 0x0074c0e0 (UnitVehicle_C), called through VehicleCamera_C
 *   (0x0075a630) once the player's seat state settles, with a start time and an end time:
 *   - seat Flags ENABLE_VEHICLE_ZOOM 0x01000000 (DBCEnums.h:495): the camera switches to the vehicle
 *     distance (0x00600590 mode 1). The distance the wheel had is first written into the CVar of the
 *     mode being left (0x005ff320: `cameraSavedDistance` 0x00c24e7c, or `cameraSavedVehicleDistance`
 *     0x00c24e78 while camera+0x2c4 says vehicle), then the camera glides to the other one:
 *     `cameraSavedVehicleDistance` (registered at 0x005fd95b, default "-1.0"; below zero means 50
 *     yards, 0x00a1e2fc), or `cameraSavedDistance` clamped to 0…50 on the way back. While in vehicle
 *     mode the wheel lets the camera out to 50 yards whatever cameraDistanceMax × factor says
 *     (0x006000e0, case 1 of the zoom keys);
 *   - else seat FlagsB 0x400: the seat's own zoom (rare: six seats of this dataset): with FlagsB
 *     0x4000 CameraSeatZoomMin is the wheel's floor, with 0x8000 CameraSeatZoomMax its ceiling, with
 *     0x800 the camera goes to CameraEnteringZoom (0x1000: never out to it, 0x2000: never in); the
 *     distance before is kept (camera+0x2d0) and given back when the seat is left;
 *   - Vehicle CameraYawOffset and CameraPitchOffset (columns 33, 17) ease in over the same interval
 *     (0x005fe890/0x005fe8d0, eased by 0x006006a0/0x006007b0 with smoothstep 0x005fffd0);
 *   - leaving every seat undoes all of it (the ordinary distance, the bounds, the offsets 0).
 * - The interval (VehicleCamera_C 0x0075aac0): entering a seat waits FlagsB 0x40 ? CameraEnteringDelay
 *   : EnterPreDelay, then lasts FlagsB 0x40 ? CameraEnteringDuration : EnterMaxDuration clamped to
 *   0.5…3 s; leaving waits FlagsB 0x80 ? CameraExitingDelay : ExitPreDelay and lasts FlagsB 0x80 ?
 *   CameraExitingDuration : ExitMaxDuration clamped; a seat switch waits nothing (but FlagsB 0x40's
 *   CameraEnteringDelay — review); without a seat row, 0.5 s. The distance switch never takes less
 *   than 0.5 s (0x00600590). Glides are linear in time (the zoom keys' own motion, 0x005ffa60 →
 *   0x006000e0); a turn of the wheel takes over from the vehicle distance's glide, but a seat's own
 *   zoom and its give-back are locked against the wheel until they end (review: 0x005ffb70's bit 0x40).
 *
 * - 26.10: the yaw and pitch offsets are lens offsets, not an orbit: 0x00600730 turns only the vector the
 *   camera is pushed back along (the view keeps its direction; 0x00606f90 skips re-aiming at the hinge while
 *   a yaw offset stands), and 0x00606f90 turns the finished view by −pitch offset about the camera — up, in
 *   this client's sign. Both put the vehicle off the centre of the screen. Eased from where they stand by
 *   0x005fffd0's half cosine over the switch's interval (0x005fe890/0x005fe8d0 → 0x006006a0/0x006007b0); `lens`
 *   answers them, SceneCamera.createCamera applies them (`lensYaw`, `lensPitch`) to the drawn view, the
 *   picking ray, the reticle and the head overlay. Review: the yaw's sign (0x00600730 multiplies a row
 *   vector), and the boom's collision still asks along the arm without the yaw offset.
 *
 * Not applied here (the params carry them, the hooks cannot yet):
 * - (the vehicle's model fading as the camera nears it — 0x00606f90: Vehicle Flags 0x80000, alpha 0 at
 *   CameraFadeDistScalarMin × the model's radius, 1 at …Max × radius — is the renderer's: VehicleCameraFade.ts);
 * - (04.11: the seat's CameraOffset and CameraPosChaseRate are applied: `seatCameraOffset`, `CameraOffsetChase`);
 * - (11.11: the chase of a passenger's place against its vehicle is applied: `#applyOffset`);
 * - CameraFacingChaseRate (3 seats, 3690-3692): 0x0075a1c0 chases VehicleCamera_C's own facing (+0x88 → +0x94, the
 *   spring 0x007160b0 at 20 / rate, wrapped to ±π) in states 1-3; how that facing reaches the view (0x00759ce0, camera
 *   +0x84, and the 0x005fe5f0 turn of state 3) is not read yet, and this client's orbit has no such facing.
 *   11.11 (.runtime/re-2026-11-11/vehicle2/v4.c): +0x84 = the chased facing less the watched unit's (0x00759ce0); in
 *   state 3, with VehicleCamera_C +8 bits 0x2 and 0x4 and the active camera watching this camera's unit with +0xac < 1,
 *   0x005fe5f0 turns the camera's yaw (+0x260, and +0x264/+0x11c wrapped) by old − new chased facing each frame.
 *   15.11 (vehicle8, .runtime/re-2026-11-15/vehicle8/b4.c, b1.c; camera5/k2.lst): 0x007160b0 is the critically damped
 *   spring (SmoothCD: position and speed, ω = 20 / rate, 1/(1 + x + 0.48x² + 0.235x³)) that UnitFacing.ts and
 *   `CameraOffsetChase` already use. Bit 0x2 is set by 0x00759880 (from 0x0075aac0, each seat change) while the state is 1–3
 *   and the seat (camera +0x10) has FlagsB 0x1 — 41 of the dataset's 720 seats; bit 0x10 likewise for FlagsB 0x80001. Bit
 *   0x4 is set at the end of every frame unless the active player's seat (0x005f95d0) has Flags 0x300 without 0x2000001 —
 *   none of the 41. The chased facing is the watched unit's world facing (+0xaa0 on its carrier plus the carrier's,
 *   0x00759c60), and +0xac is the camera's spline count (CameraFollow.ts `held`). So on such a seat, seated, the camera
 *   watching the passenger itself keeps its yaw in the world as the vehicle turns: `seatYawTurn`. Most of the 41 are
 *   CAN_CONTROL seats, whose camera watches the vehicle (ViewSubject.ts), and there the test fails as it does in Wow.exe.
 *   Not modelled: states 1–2 (on the way in, the chase is put back each frame instead) and CameraFacingChaseRate, which no
 *   FlagsB 0x1 seat has; where else +0x84 reaches the view (0x00759ce0) is still unread.
 *   15.11 (vehicle9, .runtime/re-2026-11-15/vehicle9/c1.c; re-2026-10-03/l1102gf3/r3.c): 0x0075aac0, at every seat change,
 *   copies +0x80 into +0x7c, +0x88, +0x8c, +0x94 and +0x84 (less the watched unit's facing, 0x00759ce0) and picks the state:
 *   1 the delay, 2 the switch, 3 seated, 4 and 5 the way out. In states 1–2 with bits 0x2 and 0x4, 0x0075a1c0 puts the four
 *   back each frame, so the first seated frame turns the yaw by the facing at the change less the facing now: after a switch
 *   between seats the view comes back to the world direction it had at the switch (`#frozenFacing`). From the ground the
 *   value +0x80 has when the camera object is made (0x0075b1a0) is not read, and the hold still starts at the seat.
 *   0x00759ce0 makes +0x84 the chased facing less the watched unit's (for a passenger, +0xaa0 plus its carrier's, 0x00759c60),
 *   the lag CameraFacingChaseRate leaves. Camera.cpp reads +0x84 only for a watched unit on a transport: as the facing a
 *   spline hold starts and runs against (0x006019b0, 0x00603330 while +0xac > 0) and as the shake's direction (0x00602f30).
 *   So on seats 3690–3692 the rate shows only under CameraFollow's spline hold; that file is not this lane's, not wired.
 *
 * Without vehicle rows, outside a vehicle seat, or riding a ship, nothing here touches the camera and
 * the wheel answers exactly as `zoomedDistance` does. Once a frame, nothing is allocated unless the
 * seat changed: the seat is recognised by comparing the transport block's guid and seat byte with the
 * last ones.
 */

/**
 * 04.11: VehicleCamera_C 0x00759200: in the seat (states 1 to 3, 0x0075aac0) the pivot stands off by CameraOffset, Y ahead along
 * the facing, X to the right and Z up. 21 of the dataset's 720 seats have one, 16 of them straight up or down.
 */
export function seatCameraOffset(x: number, y: number, z: number, facing: number): { x: number; y: number; z: number } {
  const cos = Math.cos(facing);
  const sin = Math.sin(facing);
  return { x: y * cos + x * sin, y: y * sin - x * cos, z };
}

/** The spring's stiffness over CameraPosChaseRate (0x009f281c, 0x00759d80). */
const CHASE_STIFFNESS = 20;
/** A chase rate at or below this is none (0x00759d80 against [0x9e8cd0] = 1e-4). */
const CHASE_RATE_MIN = 1e-4;

/**
 * 04.11: the offset chased by a critically damped spring at CameraPosChaseRate (0x00759d80 → 0x006ff4c0): the offset turns with
 * the facing, and a rate has the camera follow it round instead of being fixed to the vehicle. 1 to 5 where a seat has one.
 */
export class CameraOffsetChase {
  #settled = false;
  readonly #at = [0, 0, 0];
  readonly #speed = [0, 0, 0];

  reset(): void {
    this.#settled = false;
  }

  /** Where it stands after `seconds`. `out` takes it. */
  step(target: { x: number; y: number; z: number }, rate: number, seconds: number, out: { x: number; y: number; z: number }): void {
    if (!(rate > 1e-4) || !this.#settled) {
      this.#at[0] = target.x;
      this.#at[1] = target.y;
      this.#at[2] = target.z;
      this.#speed.fill(0);
      this.#settled = true;
    } else {
      const omega = CHASE_STIFFNESS / rate;
      const x = omega * seconds;
      const damp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
      const wanted = [target.x, target.y, target.z];
      for (let axis = 0; axis < 3; axis++) {
        const off = this.#at[axis]! - wanted[axis]!;
        const push = (this.#speed[axis]! + omega * off) * seconds;
        this.#at[axis] = wanted[axis]! + (off + push) * damp;
        this.#speed[axis] = (this.#speed[axis]! - omega * push) * damp;
      }
    }
    out.x = this.#at[0]!;
    out.y = this.#at[1]!;
    out.z = this.#at[2]!;
  }
}

/** VehicleSeat FlagsB bits the camera reads (Wow.exe 0x0075aac0, 0x0074c0e0); unnamed in DBCEnums.h:505-517. */
export const SEAT_CAMERA_FLAGS_B = Object.freeze({
  /** Entering uses CameraEnteringDelay/Duration (TrinityCore calls the bit USABLE_FORCED_2). */
  ENTER_TIMING: 0x0000_0040,
  /** Leaving uses CameraExitingDelay/Duration. */
  EXIT_TIMING: 0x0000_0080,
  /** The seat's own zoom rules below. */
  SEAT_ZOOM: 0x0000_0400,
  /** The camera goes to CameraEnteringZoom. */
  ENTERING_ZOOM: 0x0000_0800,
  /** …but never out to it. */
  ENTERING_ZOOM_NOT_OUT: 0x0000_1000,
  /** …but never in to it. */
  ENTERING_ZOOM_NOT_IN: 0x0000_2000,
  /** CameraSeatZoomMin is the wheel's floor. */
  ZOOM_MIN: 0x0000_4000,
  /** CameraSeatZoomMax is the wheel's ceiling. */
  ZOOM_MAX: 0x0000_8000,
});

/** Vehicle Flags bit 0x80000: the camera fades the vehicle's model (VehicleCameraFade.ts). */
export { VEHICLE_FLAG_CAMERA_FADE };

/** The vehicle distance's default and the vehicle-mode ceiling, in yards (0x00a1e2fc). */
export const VEHICLE_ZOOM_DISTANCE = 50;
/** The shortest distance switch, in seconds (0x00600590, 0x00a1e378). */
export const VEHICLE_ZOOM_MIN_SECONDS = 0.5;
/** A seat's Enter/ExitMaxDuration is clamped to this band for the camera, in seconds (0x009e2ec4, 0x009ebbc4). */
export const VEHICLE_CAMERA_SECONDS_MIN = 0.5;
export const VEHICLE_CAMERA_SECONDS_MAX = 3;
/** Leaving without a seat row, in seconds (0x009e2f68 = 500 ms). */
export const VEHICLE_CAMERA_DEFAULT_SECONDS = 0.5;
/** 0x005fffd0: the vehicle offsets' ease. */
function cameraEaseInOut(t: number): number {
  return 0.5 - Math.cos(t * Math.PI) * 0.5;
}

/** One of the two vehicle lens offsets as 0x005fe890/0x006006a0 move it, in radians. */
class LensOffset {
  value = 0;
  #from = 0;
  #to = 0;
  #start = 0;
  #end = 0;

  /** 0x005fe890: toward `offset` between `start` and `end` (ms), at once when they are the same. */
  set(offset: number, start: number, end: number): void {
    this.#start = start;
    this.#end = end;
    if (start !== end) {
      this.#from = this.value;
      this.#to = offset;
    } else this.value = offset;
  }

  /** 0x006006a0 (clamped at the start: the switch is applied when it is due here, never ahead). */
  advance(now: number): number {
    if (this.#start === this.#end) return this.value;
    const t = (now - this.#start) / (this.#end - this.#start);
    if (t > 1) {
      this.#start = this.#end;
      this.value = this.#to;
    } else this.value = cameraEaseInOut(Math.max(0, t)) * (this.#to - this.#from) + this.#from;
    return this.value;
  }

  reset(): void {
    this.value = this.#from = this.#to = 0;
    this.#start = this.#end = 0;
  }
}

/** The vehicle lens offsets in force this frame, radians (this client's signs: yaw as the orbit's, pitch up). */
export interface VehicleCameraLens {
  readonly yaw: number;
  readonly pitch: number;
  /** 04.11: the seat's CameraOffset, world yards. */
  readonly x: number;
  readonly y: number;
}

/** Two distances closer than this are the same distance (0x00a1e34c). */
const SAME_DISTANCE = 1e-3;

/** A seat's own zoom (FlagsB 0x400). */
export interface VehicleSeatZoom {
  /** CameraSeatZoomMin with FlagsB 0x4000, else undefined. */
  readonly min: number | undefined;
  /** CameraSeatZoomMax with FlagsB 0x8000, else undefined. */
  readonly max: number | undefined;
  /** CameraEnteringZoom with FlagsB 0x800, else undefined. */
  readonly entering: number | undefined;
  /** FlagsB 0x1000 clear: the entering zoom may pull the camera out. */
  readonly enteringOut: boolean;
  /** FlagsB 0x2000 clear: the entering zoom may pull the camera in. */
  readonly enteringIn: boolean;
}

/** What the seat and its vehicle do to the camera. */
export interface VehicleCameraParams {
  readonly vehicleId: number | undefined;
  readonly seatId: number;
  /** Vehicle CameraYawOffset, radians (a lens offset: see the header). */
  readonly yawOffset: number;
  /** Vehicle CameraPitchOffset, radians (a lens offset: see the header). */
  readonly pitchOffset: number;
  /** 04.11: CameraOffset. */
  readonly offsetX: number;
  readonly offsetY: number;
  readonly offsetZ: number;
  /** 04.11: CameraPosChaseRate. */
  readonly chaseRate: number;
  /** 11.11: seat Flags CAN_CONTROL — the camera watches the vehicle, not the passenger (0x007489c0). */
  readonly canControl: boolean;
  /** Seat ENABLE_VEHICLE_ZOOM: the vehicle distance and its 50-yard ceiling. */
  readonly vehicleZoom: boolean;
  /** FlagsB 0x400 without ENABLE_VEHICLE_ZOOM: the seat's own zoom. */
  readonly seatZoom: VehicleSeatZoom | undefined;
  /** Seconds before the camera starts, entering this seat from none. */
  readonly enterDelay: number;
  /**
   * Seconds before the camera starts on a switch into this seat from another: CameraEnteringDelay with
   * FlagsB 0x40, else none (review: 0x0075aac0 takes the 0x40 delay for passenger states 1 and 2 alike).
   */
  readonly switchDelay: number;
  /** Seconds the camera takes, entering this seat. */
  readonly enterSeconds: number;
  /** Seconds before the camera starts, leaving this seat. */
  readonly exitDelay: number;
  /** Seconds the camera takes, leaving this seat. */
  readonly exitSeconds: number;
  /** Vehicle Flags 0x80000: the model fades between these multiples of its radius (the renderer's; not applied). */
  readonly fade: { readonly near: number; readonly far: number } | undefined;
  /** 15.11 (vehicle8): FlagsB 0x1 and the Flags test of bit 0x4 — the camera keeps its yaw in the world (`seatYawTurn`). */
  readonly holdsYaw?: boolean;
}

/** 15.11 (vehicle8): VehicleSeat FlagsB 0x1 sets VehicleCamera_C +8 bit 0x2 in states 1–3 (0x00759880). */
export const SEAT_FLAG_B_CAMERA_YAW_HOLD = 0x1;

/**
 * 15.11 (vehicle8): bits 0x2 and 0x4 of VehicleCamera_C +8 for a seat (0x00759880; the tail of 0x0075a1c0): FlagsB 0x1, and
 * Flags without 0x300 or with 0x2000001 (the bit 0x4 test reads the active player's seat, which this is).
 */
export function seatHoldsCameraYaw(seat: Pick<VehicleSeatEntry, "flags" | "flagsB">): boolean {
  const bit4 = (seat.flags & 0x300) === 0 || (seat.flags & 0x200_0001) !== 0;
  return (seat.flagsB & SEAT_FLAG_B_CAMERA_YAW_HOLD) !== 0 && bit4;
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/** A seat's Enter/ExitMaxDuration as the camera takes it (0x00482940 between 0.5 and 3 s). */
function clampedSeconds(seconds: number): number {
  return Math.min(VEHICLE_CAMERA_SECONDS_MAX, Math.max(VEHICLE_CAMERA_SECONDS_MIN, finiteOr(seconds, 0)));
}

/** The camera's reading of one seat and its vehicle (pure). */
export function vehicleCameraParams(vehicle: VehicleEntry | undefined, seat: VehicleSeatEntry): VehicleCameraParams {
  const B = SEAT_CAMERA_FLAGS_B;
  const flagsB = seat.flagsB;
  const vehicleZoom = (seat.flags & VEHICLE_SEAT_FLAGS.ENABLE_VEHICLE_ZOOM) !== 0;
  const seatZoom: VehicleSeatZoom | undefined = !vehicleZoom && (flagsB & B.SEAT_ZOOM) !== 0
    ? Object.freeze({
      min: flagsB & B.ZOOM_MIN ? finiteOr(seat.cameraSeatZoomMin, 0) : undefined,
      max: flagsB & B.ZOOM_MAX ? finiteOr(seat.cameraSeatZoomMax, VEHICLE_ZOOM_DISTANCE) : undefined,
      entering: flagsB & B.ENTERING_ZOOM ? finiteOr(seat.cameraEnteringZoom, 0) : undefined,
      enteringOut: (flagsB & B.ENTERING_ZOOM_NOT_OUT) === 0,
      enteringIn: (flagsB & B.ENTERING_ZOOM_NOT_IN) === 0,
    })
    : undefined;
  const enterTiming = (flagsB & B.ENTER_TIMING) !== 0;
  const exitTiming = (flagsB & B.EXIT_TIMING) !== 0;
  const fades = vehicle !== undefined && (vehicle.flags & VEHICLE_FLAG_CAMERA_FADE) !== 0;
  const enterDelay = Math.max(0, finiteOr(enterTiming ? seat.cameraEnteringDelay : seat.enterPreDelay, 0));
  return Object.freeze({
    vehicleId: vehicle?.id,
    seatId: seat.id,
    yawOffset: finiteOr(vehicle?.cameraYawOffset ?? 0, 0),
    pitchOffset: finiteOr(vehicle?.cameraPitchOffset ?? 0, 0),
    offsetX: finiteOr(seat.cameraOffset.x, 0),
    offsetY: finiteOr(seat.cameraOffset.y, 0),
    offsetZ: finiteOr(seat.cameraOffset.z, 0),
    chaseRate: finiteOr(seat.cameraPosChaseRate, 0),
    canControl: (seat.flags & VEHICLE_SEAT_FLAGS.CAN_CONTROL) !== 0,
    vehicleZoom,
    seatZoom,
    enterDelay,
    switchDelay: enterTiming ? enterDelay : 0,
    enterSeconds: enterTiming ? Math.max(0, finiteOr(seat.cameraEnteringDuration, 0)) : clampedSeconds(seat.enterMaxDuration),
    exitDelay: Math.max(0, finiteOr(exitTiming ? seat.cameraExitingDelay : seat.exitPreDelay, 0)),
    exitSeconds: exitTiming ? Math.max(0, finiteOr(seat.cameraExitingDuration, 0)) : clampedSeconds(seat.exitMaxDuration),
    fade: fades
      ? Object.freeze({ near: finiteOr(vehicle!.cameraFadeDistScalarMin, 0), far: finiteOr(vehicle!.cameraFadeDistScalarMax, 0) })
      : undefined,
    holdsYaw: seatHoldsCameraYaw(seat), // 15.11 (vehicle8)
  });
}

/** Where a seat's own zoom puts the camera and what bounds it gives the wheel (0x0074c0e0, FlagsB 0x400 branch). */
export interface SeatZoomResult {
  readonly distance: number;
  /** The wheel's floor, when the seat sets one. */
  readonly floor: number | undefined;
  /** The wheel's ceiling, when the seat sets one. */
  readonly ceiling: number | undefined;
}

/**
 * The seat zoom against the distance the camera has (pure). The entering zoom moves the camera to it
 * unless a FlagsB bit forbids that direction; a floor below zero or a ceiling past 50 yards comes
 * from the entering zoom itself when the seat names none; the distance is then held inside both.
 */
export function seatZoomTarget(zoom: VehicleSeatZoom, current: number): SeatZoomResult {
  let floor = zoom.min;
  let ceiling = zoom.max;
  let distance = current;
  const entering = zoom.entering;
  if (entering !== undefined) {
    if (current < entering && zoom.enteringOut) distance = entering;
    if (entering < distance && zoom.enteringIn) distance = entering;
    if (floor === undefined && entering < 0) floor = entering;
    if (ceiling === undefined && entering > VEHICLE_ZOOM_DISTANCE) ceiling = entering;
  }
  if (floor !== undefined && distance < floor) distance = floor;
  if (ceiling !== undefined && distance > ceiling) distance = ceiling;
  return { distance, floor, ceiling };
}

/** The camera numbers the tracker moves: CameraRig's wheel distance. */
export interface VehicleCameraRig {
  distance: number;
  /** 26.10: the lens offsets (`lens`), written every frame. */
  lensYaw?: number;
  lensPitch?: number;
  /** 04.11: the seat's CameraOffset in world yards along x and y, written every frame; the height goes on `pivotHeight`. */
  lensX?: number;
  lensY?: number;
  pivotHeight?: number;
}

/** The parts of WorldState read here. */
export interface VehicleCameraWorld {
  readonly selfGuid: bigint | undefined;
  readonly objects: ReadonlyMap<bigint, WorldObjectState>;
}

/**
 * The character's vehicle seat as the camera sees it, frame by frame: when it changes, the camera
 * switch of 0x0074c0e0 is scheduled after the seat's delay and carried out over its interval. One
 * per page (`vehicleCamera`); the two saved distances live here, as Wow.exe's two CVars live for the
 * session (not written to any settings blob here).
 */
export class VehicleCameraTracker {
  // The last transport block seen and what it meant: compared, not rebuilt, every frame.
  #keyGuid: bigint | undefined;
  #keySlot = -1;
  #keyVehicleId: number | undefined;
  #keyCatalog: VehicleCatalog | undefined;
  #keyParams: VehicleCameraParams | undefined;

  /** The seat the character is in now (undefined: none). */
  #seat: VehicleCameraParams | undefined;
  /** The seat whose camera is in force (what 0x0074c0e0 last applied). */
  #applied: VehicleCameraParams | undefined;
  #pendingAt: number | undefined;
  #pendingSeconds = 0;

  /** camera+0x2c4: 1 while the vehicle distance is in force. */
  #vehicleMode = false;
  /** `cameraSavedDistance`; undefined until the first switch writes it. */
  #savedDistance: number | undefined;
  /** `cameraSavedVehicleDistance`: below zero means VEHICLE_ZOOM_DISTANCE. */
  #savedVehicleDistance = -1;
  /** camera+0x2d0 with flag 0x20: the distance a seat zoom will give back. */
  #seatPreDistance: number | undefined;
  /** camera+0x2c8 / +0x2cc: the seat's bounds on the wheel. */
  #floor: number | undefined;
  #ceiling: number | undefined;

  #gliding = false;
  /**
   * Review: camera+0x9c bit 0x40 — the glide was started by 0x005ffb70 with its lock (a seat's own zoom,
   * the give-back), and the zoom motions 0x005ff950/0x005ffa60 that Lua CameraZoomIn/Out (0x006017e0/
   * 0x00601840) call do nothing until it ends. The vehicle distance's glide (0x00600590) sets no lock.
   */
  #glideLocked = false;
  #glideFrom = 0;
  #glideTo = 0;
  #glideStart = 0;
  #glideMs = 0;
  /** The distance the glide wrote last: anything else there now is the wheel's. */
  #written = 0;
  /** 26.10: camera+vehicle yaw/pitch offsets. */
  readonly #lensYaw = new LensOffset();
  readonly #lensPitch = new LensOffset();
  readonly #lens = { yaw: 0, pitch: 0, x: 0, y: 0 };
  /** 04.11: the seat's CameraOffset, eased over the switch's interval like the two above. */
  readonly #offsetX = new LensOffset();
  readonly #offsetY = new LensOffset();
  readonly #offsetZ = new LensOffset();
  readonly #offsetChase = new CameraOffsetChase();
  readonly #offsetAt = { x: 0, y: 0, z: 0 };
  #lastUpdate: number | undefined;
  /** 15.11 (vehicle8): when the applied seat's camera switch ends (ms): from then on the seat is taken (state 3). */
  #appliedEnd = 0;
  /** 15.11 (vehicle8): the world facing the last held frame saw (VehicleCamera_C +0x80), undefined when not holding. */
  #heldFacing: number | undefined;
  /** 15.11 (vehicle9): the facing the last `seatYawTurn` saw (VehicleCamera_C +0x80 before a seat change). */
  #lastFacing: number | undefined;
  /** 15.11 (vehicle9): +0x80 as 0x0075aac0 left it at a seat switch onto a yaw-holding seat, kept through states 1–2. */
  #frozenFacing: number | undefined;

  /** 26.10: the lens offsets as `update` left them this frame (the same object every frame). */
  get lens(): VehicleCameraLens {
    return this.#lens;
  }

  /** The seat the camera is in force for (tests, diagnostics). */
  get appliedSeat(): VehicleCameraParams | undefined {
    return this.#applied;
  }

  /** Whether the vehicle distance (and its ceiling) is in force. */
  get vehicleMode(): boolean {
    return this.#vehicleMode;
  }

  /** `cameraSavedVehicleDistance` as it stands. */
  get savedVehicleDistance(): number {
    return this.#savedVehicleDistance;
  }

  /** Once a frame, before the boom: the seat, a switch that is due, and a glide under way. */
  update(world: VehicleCameraWorld | undefined, catalog: VehicleCatalog | undefined, rig: VehicleCameraRig, now: number): void {
    const seat = this.#seatOf(world, catalog);
    if (seat !== this.#seat) this.#seatChanged(seat, now);
    if (this.#pendingAt !== undefined && now >= this.#pendingAt) {
      this.#pendingAt = undefined;
      this.#apply(this.#seat, this.#pendingSeconds, rig, now);
    }
    if (this.#gliding) this.#advanceGlide(rig, now);
    this.#lens.yaw = this.#lensYaw.advance(now);
    this.#lens.pitch = this.#lensPitch.advance(now);
    if (rig.lensYaw !== this.#lens.yaw) rig.lensYaw = this.#lens.yaw;
    if (rig.lensPitch !== this.#lens.pitch) rig.lensPitch = this.#lens.pitch;
    this.#applyOffset(world, rig, now);
  }

  /**
   * 04.11: the pivot off by the seat's CameraOffset. 11.11: with CameraPosChaseRate the chase runs on the eye point in the
   * vehicle's place (0x00759d80 → 0x00759bd0: a unit carrier's position taken off, not its turn; 0x00759b50 puts it back),
   * so a passenger's own place on the vehicle lags as the offset does — 19 seats of the dataset, all passenger seats and
   * 16 of them with no CameraOffset at all. A carrier with a vehicle camera of its own (camera+0xb8, unit+0xf64: a
   * turret on a vehicle) is taken off by that camera's eye point instead; not modelled, the vehicle's place stands in.
   * Nothing is written for a seat with neither.
   */
  #applyOffset(world: VehicleCameraWorld | undefined, rig: VehicleCameraRig, now: number): void {
    const seconds = this.#lastUpdate === undefined ? 0 : Math.max(0, now - this.#lastUpdate) / 1000;
    this.#lastUpdate = now;
    const x = this.#offsetX.advance(now);
    const y = this.#offsetY.advance(now);
    const z = this.#offsetZ.advance(now);
    const rate = this.#applied?.chaseRate ?? 0;
    const self = world?.selfGuid === undefined ? undefined : world.objects.get(world.selfGuid);
    const carrier = self?.transport === undefined ? undefined : world!.objects.get(self.transport.guid);
    const own = self?.position;
    const there = carrier?.position;
    // What is chased with the offset, when there is a chase at all: a passenger's place against its vehicle's (0x00759bd0
    // on the carrier unit); for a CAN_CONTROL seat the camera's target is the vehicle, which rides nothing, and 0x00759bd0
    // has no carrier to take off — the vehicle's place itself is chased (no seat of the dataset has both).
    const seatPlace = rate > CHASE_RATE_MIN && this.#applied !== undefined && own !== undefined && there !== undefined;
    const driver = this.#applied?.canControl === true;
    const rx = seatPlace ? (driver ? there.x : own.x - there.x) : 0;
    const ry = seatPlace ? (driver ? there.y : own.y - there.y) : 0;
    const rz = seatPlace ? (driver ? there.z : own.z - there.z) : 0;
    if (x === 0 && y === 0 && z === 0 && !seatPlace) {
      this.#offsetChase.reset();
      this.#offsetAt.x = this.#offsetAt.y = this.#offsetAt.z = 0;
    } else {
      const facing = there?.orientation ?? own?.orientation ?? 0;
      const offset = seatCameraOffset(x, y, z, facing);
      offset.x += rx;
      offset.y += ry;
      offset.z += rz;
      this.#offsetChase.step(offset, rate, seconds, this.#offsetAt);
      this.#offsetAt.x -= rx;
      this.#offsetAt.y -= ry;
      this.#offsetAt.z -= rz;
    }
    this.#lens.x = this.#offsetAt.x;
    this.#lens.y = this.#offsetAt.y;
    if (rig.lensX !== this.#lens.x) rig.lensX = this.#lens.x;
    if (rig.lensY !== this.#lens.y) rig.lensY = this.#lens.y;
    if (this.#offsetAt.z !== 0 && rig.pivotHeight !== undefined) rig.pivotHeight += this.#offsetAt.z;
  }

  /**
   * The wheel: `zoomedDistance` with the vehicle bounds in force — the seat's ceiling, else 50 yards
   * in vehicle mode, else the player's own — and the seat's floor (0x006000e0).
   */
  zoom(distance: number, step: number, maxDistance: number): number {
    if (this.#gliding && this.#glideLocked) return distance;
    const ceiling = this.#ceiling ?? (this.#vehicleMode ? VEHICLE_ZOOM_DISTANCE : maxDistance);
    const next = zoomedDistance(distance, step, ceiling);
    return this.#floor !== undefined && next < this.#floor ? this.#floor : next;
  }

  /**
   * 11.02-input: CameraZoomIn/Out(yards) — the VEHICLECAMERAZOOMIN/OUT keys' VehicleCameraZoomIn/Out(1.0)
   * (0x006018a0/0x006018b0 → 0x006017e0/0x00601840): the distance moves by `yards` (out positive; 0x005ffa60
   * glides by the number given), nothing while a seat's own zoom holds the camera (camera+0x9c bit 0x40, the
   * wheel's lock), with the wheel's bounds — the seat's or the vehicle's ceiling, the seat's floor, and the
   * first-person stop below the closest orbit (`zoomedDistance`).
   */
  zoomBy(distance: number, yards: number, maxDistance: number): number {
    if (this.#gliding && this.#glideLocked) return distance;
    const ceiling = Math.min(CAMERA_MAX_DISTANCE, this.#ceiling ?? (this.#vehicleMode ? VEHICLE_ZOOM_DISTANCE : maxDistance));
    let next: number;
    if (distance <= CAMERA_FIRST_PERSON_DISTANCE) next = yards > 0 ? Math.min(ceiling, CAMERA_MIN_DISTANCE) : distance;
    else {
      next = distance + yards;
      if (next < CAMERA_MIN_DISTANCE) next = yards < 0 ? CAMERA_FIRST_PERSON_DISTANCE : CAMERA_MIN_DISTANCE;
      else if (next > ceiling) next = ceiling;
    }
    return this.#floor !== undefined && next < this.#floor ? this.#floor : next;
  }

  /**
   * 15.11 (vehicle8): the tail of 0x0075a1c0 — on a seat that holds the yaw (`seatHoldsCameraYaw`), taken (state 3: the
   * seat's camera switch is over), with the camera watching the passenger itself (`watchingSelf`) and not on its own spline
   * hold (`splineHeld`, camera +0xac), the turn 0x005fe5f0 gives the camera's yaw this frame: old − new world facing of the
   * passenger, which keeps the view still in the world as the vehicle turns under it. 0 otherwise. Called once a frame.
   */
  seatYawTurn(facing: number, watchingSelf: boolean, splineHeld: boolean, now: number): number {
    const seat = this.#seat;
    const finite = Number.isFinite(facing);
    this.#lastFacing = finite ? facing : undefined;
    const eligible = seat !== undefined && seat.holdsYaw === true && watchingSelf && !splineHeld && finite;
    const holding = eligible && seat === this.#applied && this.#pendingAt === undefined && now >= this.#appliedEnd;
    if (!holding) {
      // 15.11 (vehicle9): states 1–2 after a seat switch — 0x0075a1c0 puts +0x80/+0x88 back each frame, so the facing frozen at
      // the switch (`#frozenFacing`) is what the first seated frame turns from. Not while the hold's own tests fail.
      if (!eligible) this.#frozenFacing = undefined;
      this.#heldFacing = eligible ? this.#frozenFacing : undefined;
      return 0;
    }
    this.#frozenFacing = undefined;
    const before = this.#heldFacing;
    this.#heldFacing = facing;
    if (before === undefined) return 0;
    const turned = before - facing;
    // Wrapped to within half a turn, as the chase's target is (0x0075a1c0 unwraps it against the last).
    return turned - Math.round(turned / (2 * Math.PI)) * 2 * Math.PI;
  }

  /** Forgets everything (tests). */
  reset(): void {
    this.#appliedEnd = 0;
    this.#heldFacing = undefined;
    this.#lastFacing = undefined; // 15.11 (vehicle9)
    this.#frozenFacing = undefined;
    this.#keyGuid = undefined;
    this.#keySlot = -1;
    this.#keyVehicleId = undefined;
    this.#keyCatalog = undefined;
    this.#keyParams = undefined;
    this.#seat = undefined;
    this.#applied = undefined;
    this.#pendingAt = undefined;
    this.#pendingSeconds = 0;
    this.#vehicleMode = false;
    this.#savedDistance = undefined;
    this.#savedVehicleDistance = -1;
    this.#seatPreDistance = undefined;
    this.#floor = undefined;
    this.#ceiling = undefined;
    this.#gliding = false;
    this.#glideLocked = false;
    this.#lensYaw.reset();
    this.#lensPitch.reset();
    this.#lens.yaw = 0;
    this.#lens.pitch = 0;
    this.#offsetX.reset();
    this.#offsetY.reset();
    this.#offsetZ.reset();
    this.#offsetChase.reset();
    this.#offsetAt.x = this.#offsetAt.y = this.#offsetAt.z = 0;
    this.#lens.x = 0;
    this.#lens.y = 0;
  }

  /** The character's seat, recognised without allocating while its transport block stays the same. */
  #seatOf(world: VehicleCameraWorld | undefined, catalog: VehicleCatalog | undefined): VehicleCameraParams | undefined {
    const self = world?.selfGuid;
    if (catalog === undefined || self === undefined) return undefined;
    const transport = world!.objects.get(self)?.transport;
    if (transport === undefined) return undefined;
    const vehicleId = world!.objects.get(transport.guid)?.vehicleId;
    if (transport.guid === this.#keyGuid && transport.seat === this.#keySlot && vehicleId === this.#keyVehicleId
      && catalog === this.#keyCatalog) return this.#keyParams;
    this.#keyGuid = transport.guid;
    this.#keySlot = transport.seat;
    this.#keyVehicleId = vehicleId;
    this.#keyCatalog = catalog;
    // Wow.exe 0x0074b8b0 and 0x00613600: a vehicle's or a player's guid, the carrier in view with a kit.
    const seatRow = vehicleId && isVehicleCarrierGuid(transport.guid) ? catalog.seatInSlot(vehicleId, transport.seat) : undefined;
    this.#keyParams = seatRow ? vehicleCameraParams(catalog.vehicle(vehicleId), seatRow) : undefined;
    return this.#keyParams;
  }

  /** 0x0075aac0: when the camera switch happens and how long it takes. */
  #seatChanged(seat: VehicleCameraParams | undefined, now: number): void {
    const previous = this.#seat;
    this.#seat = seat;
    // 15.11 (vehicle9): 0x0075aac0 copies +0x80 (the last frame's chased facing — in state 3 the watched unit's world facing)
    // into +0x7c/+0x88/+0x8c/+0x94. Only for a switch from another seat: what +0x80 holds when the camera object is first made
    // for a passenger coming from the ground is not read, so entering keeps the hold starting at the seat (vehicle8).
    this.#frozenFacing = previous !== undefined && seat?.holdsYaw === true ? this.#lastFacing : undefined;
    let delay: number;
    let seconds: number;
    if (seat !== undefined) {
      // From no seat the passenger state is 1 (entering, the seat's delay); from another seat it is 2
      // (review: still CameraEnteringDelay for a FlagsB 0x40 seat).
      delay = previous === undefined ? seat.enterDelay : seat.switchDelay;
      seconds = seat.enterSeconds;
    } else {
      delay = previous?.exitDelay ?? 0;
      seconds = previous?.exitSeconds ?? VEHICLE_CAMERA_DEFAULT_SECONDS;
    }
    this.#pendingAt = now + delay * 1000;
    this.#pendingSeconds = seconds;
  }

  /** 0x0074c0e0 for the seat now in force (undefined: none). */
  #apply(seat: VehicleCameraParams | undefined, seconds: number, rig: VehicleCameraRig, now: number): void {
    if (seat === this.#applied) return;
    this.#applied = seat;
    // 26.10: 0x0074c0e0 sets both offsets over the interval (0 when the seat is left).
    const end = now + Math.max(0, seconds) * 1000;
    this.#appliedEnd = end; // 15.11 (vehicle8)
    this.#lensYaw.set(seat?.yawOffset ?? 0, now, end);
    this.#lensPitch.set(seat?.pitchOffset ?? 0, now, end);
    this.#offsetX.set(seat?.offsetX ?? 0, now, end); // 04.11
    this.#offsetY.set(seat?.offsetY ?? 0, now, end);
    this.#offsetZ.set(seat?.offsetZ ?? 0, now, end);
    const restoring = this.#seatPreDistance !== undefined;
    let giveBack = false;
    let floor: number | undefined;
    let ceiling: number | undefined;
    if (seat?.vehicleZoom) {
      this.#switchDistance(true, seconds, true, rig, now);
    } else if (seat?.seatZoom === undefined) {
      this.#switchDistance(false, seconds, !restoring, rig, now);
      giveBack = restoring;
    } else {
      this.#switchDistance(false, seconds, false, rig, now);
      const result = seatZoomTarget(seat.seatZoom, rig.distance);
      floor = result.floor;
      ceiling = result.ceiling;
      if (Math.abs(result.distance - rig.distance) >= SAME_DISTANCE) {
        if (this.#seatPreDistance === undefined) this.#seatPreDistance = rig.distance;
        this.#glide(result.distance, seconds, rig, now, true);
      }
    }
    this.#floor = floor;
    this.#ceiling = ceiling;
    if (giveBack) {
      this.#glide(this.#seatPreDistance!, seconds, rig, now, true);
      this.#seatPreDistance = undefined;
    }
  }

  /** 0x00600590: the distance of the other mode, after writing the current one where it belongs (0x005ff320). */
  #switchDistance(vehicle: boolean, seconds: number, animate: boolean, rig: VehicleCameraRig, now: number): void {
    if (vehicle === this.#vehicleMode) return;
    const current = this.#seatPreDistance ?? rig.distance;
    if (this.#vehicleMode) this.#savedVehicleDistance = current;
    else this.#savedDistance = current;
    this.#vehicleMode = vehicle;
    let target: number;
    if (vehicle) {
      target = this.#savedVehicleDistance >= 0 ? this.#savedVehicleDistance : VEHICLE_ZOOM_DISTANCE;
    } else {
      target = Math.min(VEHICLE_ZOOM_DISTANCE, Math.max(0, this.#savedDistance ?? current));
    }
    if (animate && Math.abs(target - rig.distance) >= SAME_DISTANCE) {
      this.#glide(target, Math.max(seconds, VEHICLE_ZOOM_MIN_SECONDS), rig, now);
    }
  }

  #glide(target: number, seconds: number, rig: VehicleCameraRig, now: number, locked = false): void {
    this.#glideLocked = locked;
    this.#glideFrom = rig.distance;
    this.#glideTo = target;
    this.#glideStart = now;
    this.#glideMs = Math.max(0, seconds) * 1000;
    this.#written = rig.distance;
    this.#gliding = true;
  }

  #advanceGlide(rig: VehicleCameraRig, now: number): void {
    // The wheel turned since the last frame: the player's number wins.
    if (rig.distance !== this.#written) {
      this.#gliding = false;
      return;
    }
    const t = this.#glideMs > 0 ? (now - this.#glideStart) / this.#glideMs : 1;
    const distance = t >= 1 ? this.#glideTo : this.#glideFrom + (this.#glideTo - this.#glideFrom) * Math.max(0, t);
    rig.distance = distance;
    this.#written = distance;
    if (t >= 1) this.#gliding = false;
  }
}

/** The page's one tracker: Loop.ts updates it, Controls.ts asks it about the wheel. */
export const vehicleCamera = new VehicleCameraTracker();
