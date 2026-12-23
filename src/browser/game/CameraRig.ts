import {
  CAMERA_FIRST_PERSON_DISTANCE, CAMERA_MAX_DISTANCE, CAMERA_MIN_DISTANCE, // 3.11: CAMERA_DEFAULT_PITCH was the old follow's
  boomAnchor, createCamera, type Vector3,
} from "../ui/SimpleScene.js";
import { boomLimits, type CollisionWorld } from "./Collision.js";
import { FLOOR_SEARCH_DEPTH } from "./Physics.js";
import { MOVEMENT_FLAGS } from "../../world/MovementProtocol.js";
import type { WorldPosition } from "../../world/WorldState.js";
import { cameraWaterArm, cameraWaterFloor } from "./CameraWater.js"; // L8 5.14
import {
  CAMERA_CLIP_MARGIN, CAMERA_CLIP_REARM, CAMERA_CLIP_RECOVERY_SECONDS, cameraArmClip, cameraClipEase,
  cameraPivotUnderCeiling,
  CAMERA_CLIP_NEAR, CAMERA_NEAR_SWEEP_SCALE, nearPlaneHalfHeight, nearPlaneSweep, // 5.14 (15.11)
} from "./CameraClip.js"; // 5.33
import { tiltedPitch } from "./CameraTerrainTilt.js"; // 5.14 (11.11)
import { CAMERA_BOOM_ARM_HIT, CAMERA_BOOM_HINGE_HIT } from "./CameraPivot.js"; // 5.14 (11.11)
import { CAMERA_WATER_CLEARANCE, cameraWaterHinge } from "./CameraWater.js"; // 5.14 (11.11)
import { cameraWaterBand, cameraWaterReach } from "./CameraWater.js"; // 5.14 (15.11)

/**
 * What the camera does between the player's hands and the geometry: the wheel, the easing, and
 * the two limits that stop it from ending up somewhere it cannot see from.
 *
 * `SimpleScene` owns where a camera *is* — the pivot, the boom, the projection — and every
 * function there is a pure one of its arguments. This file owns how those arguments change from
 * frame to frame, which is a different question and the one slice K-2 is about: the wheel used to
 * write the drawn distance directly, a wall let the camera back out at a flat fourteen yards a
 * second, and in ground mode nothing at all stopped a pitched-up camera from standing twenty
 * yards under the character's own feet. Flight explicitly relaxes that synthetic floor.
 *
 * Kept out of `Loop.ts` so that it can be run without a frame: `advanceCameraFrame` is the whole
 * of a frame's camera — where the floor is asked about, what the boom is scanned along, and the
 * easing — and it takes the world as two queries rather than reaching for `game`. That division
 * used to run one function earlier, with the loop deciding *where* the floor was asked about, and
 * the half that no test could reach is the half that held a bug: the floor was sampled under a
 * camera built at the full arm, and applied to the arm a wall had actually granted. Measured
 * against a real `CollisionWorld` — a character in a street, a building four yards behind them
 * with an upper storey at z = 8 — the sample landed 19.51 yards away *inside* that building and
 * the drag's -23.75 degrees came out as -85.00: a top-down flip while standing in the open.
 */

/**
 * The camera's own state, everything the loop keeps between frames.
 *
 * Two pairs of "asked for" and "got", and they are apart for the same reason both times: the
 * player's number has to survive whatever the world did to it this frame, or the camera never
 * comes back to where it was put.
 *
 * * `distance` is the wheel's number and `view` is what is drawn. Only the wheel writes the first.
 * * `pitch` is the drag's number and `viewPitch` is what is drawn — the camera stops tilting when
 *   the next degree would put it under the floor, and the drag goes on meaning what it meant.
 * * `zoom` is `distance` eased, and `wallView` / `terrainView` are the two obstruction limits
 *   eased separately. `view` is the smallest of the three.
 *
 * `pivotHeight` and `eyeHeight` come off the player's own model once a frame (slice K-1).
 */
export interface CameraRig {
  /** An offset from the character's own facing: the left button turns the camera alone. */
  yaw: number;
  /** What the drag asked for, in radians. Positive looks up, which swings the camera *down*. */
  pitch: number;
  /** What the wheel asked for, in yards, and the witness for first person. */
  distance: number;
  /**
   * 11.02 (26.10): a vehicle's camera offsets in force, radians (VehicleCamera.ts writes them, every camera built
   * from this rig passes them to SceneCamera.createCamera). Absent or 0 outside a vehicle.
   */
  lensYaw?: number;
  /** 04.11: a vehicle seat's CameraOffset across the ground, world yards (VehicleCamera.ts writes them). */
  lensX?: number;
  lensY?: number;
  lensPitch?: number;
  /** How far the camera actually got this frame, and the only one of these numbers to be drawn. */
  view: number;
  /** How far it is tilted this frame, once the floor has had its say. */
  viewPitch: number;
  /** `distance` eased, so a notch of the wheel glides instead of jumping. */
  zoom: number;
  /**
   * How far the walls are letting the boom out, eased, in yards — or `Infinity` when they are
   * letting it out as far as it asked to go.
   *
   * The infinity is not decoration. «Nothing is in the way» has to be a state this can *be* and
   * not a number that happens to equal the boom, because the two behave differently the moment
   * the wheel moves: a limit standing at the old twenty-one yards, easing towards the new
   * twenty-four over its own four tenths of a second, holds the drawn distance back and turns
   * every zoom out into the slowest of the three easings. Measured with the release taken back
   * out: a single 2.5572-yard notch lands inside a hundredth of a yard after 2.500 seconds
   * against 0.383, and moves 0.0930 yards on its biggest frame against 0.5657.
   *
   * 5.33: since Wow.exe's recovery (CameraClip.ts) a wall's hold is the limit plus 0.1111 eased back to the
   * wheel's distance over two seconds (`wallFrom`, `wallSeconds`), and the drawn arm is the smaller of it and
   * this frame's scan; it reads `Infinity` again once those two seconds are up.
   */
  wallView: number;
  /**
   * The same for the ground, eased on its own and slower. Yards, or `Infinity` for clear. 5.33 (15.11): `advanceCameraFrame`
   * hands the ground to the walls' limit now (Wow.exe's one sweep), so in the game this stays `Infinity`; the easing is
   * kept for a caller that passes a ground limit of its own to `advanceCameraRig`.
   */
  terrainView: number;
  pivotHeight: number;
  eyeHeight: number;
  /**
   * DEC-B 3.11: FlipCameraYaw's part of `yaw` (Wow.exe camera+0x12c, CameraViews.ts) — kept by the
   * follow and the steer, which work on the rest. Absent or 0 without a flip.
   */
  flipYaw?: number | undefined;
  /**
   * 5.33: the walls' restarted ease (Wow.exe 0x00603d30 on +0x118, CameraClip.ts) — where `wallView` set out
   * from and how many seconds ago; absent while nothing is being let go of.
   */
  wallFrom?: number | undefined;
  wallSeconds?: number | undefined;
  /** 5.33: the same for the hinge's height a ceiling pushed down (+0x128); absent while it stands at the model's. */
  pivotFrom?: number | undefined;
  pivotSeconds?: number | undefined;
  /**
   * 5.33: the hinge's height this frame once a ceiling has had its say — what every camera of the frame is
   * built around (`Context.cameraPivotHeight`); absent in first person and before the first frame.
   */
  viewPivotHeight?: number | undefined;
  /**
   * 5.14 (11.11): the terrain tilt (Wow.exe camera+0x134, CameraTerrainTilt.ts), radians, positive looks down — added
   * to the drawn pitch, not to `pitch`. Absent or 0 without it.
   */
  terrainTilt?: number | undefined;
  /**
   * 5.14 (11.11): what held the boom on the last frame, as Wow.exe's camera+0x98 bits (CameraPivot.ts): 0x10000 the arm
   * cut (a wall, the ground, the water, or the floor tilting the camera down), 0x20000 the hinge lowered. Written by
   * `advanceCameraFrame`.
   */
  boomHit?: number | undefined;
}

/** How fast the mouse turns the camera, in radians a pixel. wowee's 0.2 deg/px (`hpp:342`). */
export const CAMERA_LOOK_SENSITIVITY = (0.2 * Math.PI) / 180;

/**
 * 5.14: the mouse look's angle per pixel for the stock `mouseSpeed` (percent here) and
 * `cameraYawMoveSpeed` (degrees, 180 by default): this client's 0.2° a pixel at the defaults, scaled
 * by both. The vertical axis moves at `cameraPitchMoveSpeed`, which the stock slider keeps at half of
 * the yaw speed (`InterfaceOptionsPanels.xml`, SetCVar("cameraPitchMoveSpeed", value/2)) — the same
 * ratio as the defaults, so the look stays isotropic and the one number serves both axes.
 */
export function cameraLookPerPixel(mouseSpeedPercent: number, lookSpeedDegrees: number): number {
  const speed = Number.isFinite(mouseSpeedPercent) && mouseSpeedPercent > 0 ? mouseSpeedPercent / 100 : 1;
  const look = Number.isFinite(lookSpeedDegrees) && lookSpeedDegrees > 0 ? lookSpeedDegrees / 180 : 1;
  return CAMERA_LOOK_SENSITIVITY * speed * look;
}

// 3.11: the camera's way back behind the character (5.14's `advanceCameraFollow` and its CAMERA_SMOOTH_* values,
// a pull every frame read from the option tooltips) is Wow.exe's own now: game/CameraFollow.ts.

/**
 * How far the camera may be tilted either way, in radians. wowee clamps at 88 degrees
 * (`camera_controller.hpp:393-394`); 85 leaves the last three, where the horizon is a line and the
 * yaw becomes a spin about the character's own axis.
 *
 * Both ends were far tighter — -65.9 to +51.6 degrees — and the low end was the one that mattered:
 * with the pivot in front of the character (before K-1) a top-down orbit was unusable because the
 * body slid off the bottom of the screen as the view tilted. It does not any more, so the limit
 * can be the reference's.
 */
export const CAMERA_PITCH_LIMIT = (85 * Math.PI) / 180;

/**
 * Camera floors are normally clamped to the character's feet. During a real flight the feet are
 * not a world surface, however: using that synthetic floor limits the default boom to about
 * +3.9 degrees and makes looking into the flight path impossible. The collision world remains the
 * authority for actual roofs/floors; this option only removes the synthetic feet fallback.
 */
export interface CameraOrbitOptions {
  allowBelowFeet?: boolean;
}

/**
 * Whether this frame may use the flight camera rule. Movement toggles are acknowledged before the
 * next movement packet is reflected in the self object's flags, so both sources are intentional:
 * packet/spline flags cover the ordinary and remote state, while `movementState` closes that one
 * frame-sized acknowledgement gap for the controlled mover.
 */
export function cameraAllowsUpwardOrbit(
  movementFlags: number,
  movementState?: { canFly?: boolean; gravityDisabled?: boolean },
): boolean {
  return (movementFlags & (MOVEMENT_FLAGS.flying | MOVEMENT_FLAGS.canFly | MOVEMENT_FLAGS.disableGravity)) !== 0
    || movementState?.canFly === true
    || movementState?.gravityDisabled === true;
}

/**
 * How fast the drawn distance chases the wheel, as a time constant in seconds.
 *
 * wowee writes it as a rate — `currentDistance += (target - current) * (1 - exp(-15*dt))`
 * (`camera_controller.cpp:1659-1660`) — and one over that rate is this. At 60 frames a second a
 * notch of the wheel is 22% of the way home on the first frame and inside a hundredth of a yard
 * by the twentieth, which is a third of a second.
 */
export const CAMERA_ZOOM_TAU = 1 / 15;

/**
 * How the camera comes back out once whatever was in the way is not.
 *
 * The way in is instant and has to be: a camera that eased into a wall would show the room behind
 * it for the frames it took to arrive. The way out is not, and that asymmetry is the whole of it —
 * walking past a fence post pulls the camera to two yards for one frame, and without this it would
 * snap back to twenty-one on the next, once per post, all the way along the fence.
 *
 * 5.33: Wow.exe's own rule (CameraClip.ts): from 0.1111 past where the wall held it, back to the wheel's
 * distance over `CAMERA_CLIP_RECOVERY_SECONDS` (2) on a half cosine, restarted on every frame the wall still
 * holds it. Was an exponential of τ 0.4 s (`CAMERA_RECOVERY_TAU`), this client's own.
 */
export const CAMERA_RECOVERY_SECONDS = CAMERA_CLIP_RECOVERY_SECONDS;

/**
 * The ground's own limit is eased separately from the walls', and slower, in seconds.
 *
 * wowee's numbers (`cpp:1767-1769`) and its reason: the height read off a marched hillside changes
 * with every step of the march, so passing it straight through is a shudder. A wall is a plane and
 * answers the same thing twice in a row; a hillside sampled every yard and a half does not, and
 * the same walk that leaves a wall's limit still gives the ground's a new number every frame.
 */
export const CAMERA_TERRAIN_TAU_IN = 0.18;
export const CAMERA_TERRAIN_TAU_OUT = 0.45;

/**
 * The closest a wall may push the camera while the player is still in third person.
 *
 * Zero is not merely close: `distance <= CAMERA_FIRST_PERSON_DISTANCE` is how first person is
 * recognised, and it hides the character's own body and drops it out of the hit list. A corner
 * tight enough to reach zero must leave the player in an awkward close shot, not silently in a
 * different camera mode.
 *
 * 5.33: Wow.exe's own floor, nothing (0x00605d60: never under 0), now that the subject fades out as the eye
 * closes in on it, as it does there (`CameraClip.cameraSubjectOpacity`). First person is still the wheel's
 * `distance` alone, so a squeeze to zero is that close shot with the body faded, not first person. Was 0.75 —
 * which held the camera 0.75 out along the arm whatever the clip said, and so in the ceiling of a room the
 * hinge stands close under (a mount indoors), the near plane's sweep notwithstanding.
 */
export const CAMERA_MIN_WALL_DISTANCE = 0;

/**
 * How far above the character's own feet the camera is kept by the normal ground-mode clamp, in
 * yards. wowee `cpp:1943-1948`.
 *
 * In ground mode this is unconditional, and the only one of the two clamps that needs nothing from
 * the world. Measured on this client before it: at the pitch the drag could already reach, +0.9 radians, the camera stood
 * at z = -19.80 with the character at z = 0 — nineteen and a half yards under their own feet, with
 * nothing but the boom's ground scan between the player and a view from inside the map.
 */
export const CAMERA_FEET_CLEARANCE = 0.15;

/**
 * And how far above the floor under it, where the server's own collision geometry answers.
 * wowee's `MIN_FLOOR_CLEARANCE` (`cpp:1889`).
 *
 * The heightfield is deliberately *not* asked here — it is the boom scan's job, and since K-2 it
 * has an easing of its own. Asking it twice would put a hillside behind the character into a
 * clamp that swings the whole camera overhead rather than into the limit that shortens the arm,
 * and standing on any slope would tilt the view to the sky.
 */
export const CAMERA_FLOOR_CLEARANCE = 0.35;

/**
 * One frame of an exponential approach: how far a number gets towards another one in `elapsed`.
 *
 * Frame-rate independent, which a per-frame fraction is not — `current += (target - current) * 0.2`
 * moves twice as fast at 120 frames a second as at 60, and the camera would feel different on
 * every machine. `tau` is the time to close all but 1/e of the gap.
 *
 * The last thousandth is given rather than approached. An exponential never arrives, and two of
 * the three things eased here are compared against the number they are chasing to decide whether
 * they are still holding the camera at all — a limit left a millimetre short of the whole arm
 * goes on being a limit forever.
 */
export const CAMERA_EASE_ARRIVAL = 1e-3;

export function approachCamera(current: number, target: number, tau: number, elapsed: number): number {
  if (!(elapsed > 0)) return current;
  if (!(tau > 0)) return target;
  const next = current + (target - current) * (1 - Math.exp(-elapsed / tau));
  return Math.abs(target - next) < CAMERA_EASE_ARRIVAL ? target : next;
}

/**
 * The most the camera may be tilted before it would stand below `floorZ`, in radians.
 *
 * The camera is the pivot swung back along its own axis, so `z = pivotZ - sin(pitch) * distance`:
 * looking up swings it down, and every yard of boom multiplies the fall. Solving that for the
 * floor gives a limit on the sine, and the answer is a *pitch* rather than a lift of the camera's
 * z on purpose. Lifting z alone is what the reference does (`cpp:1943-1948`), but this client
 * recovers the boom's hinge by walking the boom forwards from the camera (`boomAnchor`, slice K-1)
 * and projects the plates and the bubbles through the same camera the world was drawn with — a
 * camera lifted off its own axis is no longer hinged on the character, and the scan would start
 * from a point in mid-air. Turning the tilt down keeps the pivot exactly on the optical axis, and
 * the body exactly in the middle of the screen, which is the whole of K-1.
 *
 * Only ever downwards: a floor cannot make the camera tilt *up* into a view the player did not ask
 * for. And never past the clamp the drag itself obeys, so `viewPitch` stays inside the same band
 * as `pitch` however high the floor is.
 *
 * A floor higher than the whole band can lift the camera to is left alone rather than answered
 * with the top of the band, and that is the difference between a clamp and a flip. The equation
 * has no solution there — even straight up, the camera stands at `pivotZ + distance` and the floor
 * is above that — so the tilt is not the thing that can fix it, and turning the view over to 85
 * degrees would leave the camera under the floor *and* looking down at the character's scalp. It
 * used to saturate: measured with a floor 8 yards up against an arm a wall had squeezed to 3.920,
 * the drag's -23.75 degrees came out as -85.00, and sweeping that same arm's floor gave -26.51 at
 * 3 yards, -44.55 at 4 and the full -85.00 from 6 up. Shortening the arm is the mechanism for a
 * camera that is under something — the boom scan owns it, and it runs on the same frame.
 */
export function cameraFloorPitch(pitch: number, pivotZ: number, distance: number, floorZ: number): number {
  // Keep every caller inside the same finite band. This is also the final guard for a malformed
  // movement packet or a missing collision answer: neither can turn the camera into a NaN or over
  // the pole, where yaw would become a roll.
  const safePitch = Number.isFinite(pitch)
    ? Math.max(-CAMERA_PITCH_LIMIT, Math.min(CAMERA_PITCH_LIMIT, pitch))
    : 0;
  if (!(distance > 0) || !Number.isFinite(distance) || !Number.isFinite(pivotZ) || !Number.isFinite(floorZ)) return safePitch;
  // The highest the camera can be lifted at this arm, which is the top of the drag's own band.
  if (floorZ > pivotZ + Math.sin(CAMERA_PITCH_LIMIT) * distance) return safePitch;
  const highest = (pivotZ - floorZ) / distance;
  if (highest >= 1) return safePitch;
  const limit = Math.asin(Math.max(-1, Math.min(1, highest)));
  return Math.min(safePitch, Number.isFinite(limit) ? limit : safePitch);
}

/**
 * Where a notch of the wheel leaves the orbit.
 *
 * Multiplicative, so a notch moves the same proportion at every distance, with one step that is
 * not: below the closest orbit there is nowhere left to go but first person, and 12% of 3.5 yards
 * would never get there.
 *
 * `maxDistance` is the player's own ceiling — the "Maximum camera distance" («Максимальная дистанция камеры») setting,
 * which is the original client's `cameraDistanceMaxFactor` in yards rather than in multiples. It is
 * clamped against `CAMERA_MAX_DISTANCE` here as well as in the setting's own range, because the
 * setting is read out of a blob the account carries and a blob is not a promise.
 *
 * A pure function of its three arguments so that the wheel can be tested without a canvas to roll
 * it over: `Controls` owns the event and this owns the arithmetic.
 */
export function zoomedDistance(distance: number, step: number, maxDistance: number): number {
  const ceiling = Math.min(CAMERA_MAX_DISTANCE, maxDistance);
  if (distance <= CAMERA_FIRST_PERSON_DISTANCE) {
    return step > 0 ? Math.min(ceiling, CAMERA_MIN_DISTANCE) : distance;
  }
  const next = distance * (1 + step * 0.0012);
  if (next < CAMERA_MIN_DISTANCE) return step < 0 ? CAMERA_FIRST_PERSON_DISTANCE : CAMERA_MIN_DISTANCE;
  return Math.min(ceiling, next);
}

/**
 * How long the arm is this frame, for the purpose of asking the world what is in it.
 *
 * The longer of what the wheel asked for and where the eased camera still is, and it has to be
 * both: zooming *in*, `zoom` is still outside `distance` for a third of a second, and an arm
 * scanned only as far as `distance` would have nothing to say about a wall standing between the
 * two — the camera would be drawn through it for those frames. Zooming out it is `distance`, which
 * is where the camera is going.
 */
export function boomLength(rig: CameraRig): number {
  return Math.max(rig.distance, rig.zoom);
}

/** What the world had to say about the boom this frame, in yards, and where its floor is. */
export interface CameraLimits {
  /**
   * How far out the walls, the buildings and the doodads let the boom reach. The whole of
   * `boomLength(rig)` when the scan found nothing in it, which is how «clear» is spelled.
   */
  wall: number;
  /** How far out the ground does. Measured separately because it is eased separately. */
  terrain: number;
  /** Where the arm is hinged, in world z. */
  pivotZ: number;
  /**
   * The lowest the camera may stand. In ground mode the character's own feet answer it wherever
   * they are standing; flight may use a synthetic `-Infinity` fallback while a real floor under
   * the camera can still raise the answer.
   */
  floorZ: number;
}

/**
 * One frame of the camera's own motion: the wheel eased, the two limits eased, and the floor.
 *
 * Writes `zoom`, `wallView`, `terrainView`, `view` and `viewPitch` and reads everything else.
 * Nothing is written back into `distance` or `pitch`. Those two numbers belong to the player's
 * hands, and a clamp that overwrote either would leave someone who had squeezed through a doorway
 * zoomed in for good, with no way to notice that the world had stopped obeying the wheel.
 *
 * First person is the one state with no easing anywhere in it. The mode is decided by `distance`
 * alone — a wall must never put the player behind their own eyes — so the frames it would take to
 * ease across the boundary are frames with the body hidden and the camera still yards behind it,
 * or with the body drawn on the lens. Both ends of the crossing snap, and that is what the
 * `zoom <= CAMERA_FIRST_PERSON_DISTANCE` half of the test is for: the way back out snaps too.
 */
export function advanceCameraRig(rig: CameraRig, limits: CameraLimits, elapsed: number): void {
  if (rig.distance <= CAMERA_FIRST_PERSON_DISTANCE) {
    // Nothing was scanned this frame either: the boom has no length to obstruct.
    rig.zoom = rig.distance;
    rig.wallView = Number.POSITIVE_INFINITY;
    rig.wallFrom = undefined; // 5.33
    rig.wallSeconds = undefined; // 5.33
    rig.terrainView = Number.POSITIVE_INFINITY;
    rig.view = rig.distance;
    // Keep first person behind the same finite pitch guard as the orbit path. Controls normally
    // supplies a clamped number, but movement packets and restored settings are not trusted input.
    rig.viewPitch = cameraFloorPitch(tiltedPitch(rig.pitch, rig.terrainTilt), limits.pivotZ, 0, limits.floorZ); // 5.14: tilt
    return;
  }
  // The arm the world was asked about, read before the zoom moves and derived rather than passed:
  // `boomLength` is the one place that says how long the scanned segment is, and the caller called
  // it with this same rig a moment ago. Saying it twice would be a place for the two to disagree,
  // and what they are used for — deciding whether a limit is still a limit — is exactly where a
  // disagreement is invisible until a wall is drawn through.
  const arm = boomLength(rig);
  rig.zoom = rig.zoom <= CAMERA_FIRST_PERSON_DISTANCE
    ? rig.distance
    : approachCamera(rig.zoom, rig.distance, CAMERA_ZOOM_TAU, elapsed);
  // Walls come in at once and go out over two seconds. Nearer than the limit standing is what a
  // wall the camera has just backed into looks like, and there is nothing to ease about it: the
  // frames it took to arrive would be frames spent looking at the inside of the stone.
  // 5.33: Wow.exe 0x00606f90 (CameraClip.ts) — first 0x00603d30 moves the restarted ease on toward the wheel's
  // distance, then the scan caps the arm, then an answer more than 1/9 under where the camera stood restarts
  // the ease from 0.1111 past it. Was `limits.wall <= wallView ? limits.wall : approachCamera(wallView,
  // limits.wall, CAMERA_RECOVERY_TAU, elapsed)`, with `wallView` itself drawn.
  if (rig.wallFrom !== undefined) {
    const seconds = (rig.wallSeconds ?? 0) + (elapsed > 0 ? elapsed : 0);
    if (seconds >= CAMERA_CLIP_RECOVERY_SECONDS) {
      rig.wallFrom = undefined;
      rig.wallSeconds = undefined;
      rig.wallView = Number.POSITIVE_INFINITY;
    } else {
      rig.wallSeconds = seconds;
      rig.wallView = cameraClipEase(rig.wallFrom, rig.distance, seconds);
    }
  }
  if (Math.min(rig.zoom, rig.wallView) - limits.wall > CAMERA_CLIP_MARGIN) {
    rig.wallFrom = limits.wall + CAMERA_CLIP_REARM;
    rig.wallSeconds = 0;
    rig.wallView = rig.wallFrom;
  }
  // The ground is eased both ways, and slower coming in than a wall — the difference between a
  // slope and a series of nudges. Easing *from* «nothing in the way» has to start somewhere, and
  // the whole arm is where: that is where the camera is standing when the hillside first appears.
  const ground = Number.isFinite(rig.terrainView) ? rig.terrainView : arm;
  rig.terrainView = approachCamera(ground, limits.terrain,
    limits.terrain <= ground ? CAMERA_TERRAIN_TAU_IN : CAMERA_TERRAIN_TAU_OUT, elapsed);
  // A limit that has recovered to the whole arm is not a limit. Said here rather than left as a
  // number equal to the arm, because the two part company the instant the wheel moves — see
  // `wallView`.
  //
  // Against the arm that was *scanned* and never against the wheel's number, which is not the same
  // thing while a zoom in is easing: `distance` drops on the frame the wheel turns and `zoom` takes
  // a third of a second to follow it, so for those frames a wall standing between the two is
  // measured, found to be further out than `distance`, and thrown away as «nothing in the way» —
  // and `view` falls back to `zoom`, which is still outside the wall. Measured against the wheel's
  // number: a wall holding the camera at 12 yards and one roll of the wheel in to 9.90 drew 18.7861
  // on the very next frame, a 6.7861-yard step *outward* and six frames — a tenth of a second —
  // spent behind the stone; a pillar granting 5 drew 17.3704 and nine frames. Against the arm,
  // both hold at what the scan granted until the eased camera comes inside it.
  // 5.33: a restarted wall ease is a state until its two seconds are up (above), whatever it has reached.
  if (rig.wallFrom === undefined && rig.wallView >= arm) rig.wallView = Number.POSITIVE_INFINITY;
  if (rig.terrainView >= arm) rig.terrainView = Number.POSITIVE_INFINITY;
  // 5.33: the walls' answer this frame caps the arm as well as the ease does (`Math.min(limits.wall, …)`).
  rig.view = drawnArm(rig.zoom, Math.min(limits.wall, rig.wallView), rig.terrainView);
  // Against the arm the camera actually got rather than the one it asked for: a boom squeezed to
  // three yards by a doorway dips three yards' worth for a given tilt, and clamping it as though
  // it were still twenty-one would hold the view level for no reason the player can see.
  rig.viewPitch = cameraFloorPitch(tiltedPitch(rig.pitch, rig.terrainTilt), limits.pivotZ, rig.view, limits.floorZ); // 5.14: tilt
}

/**
 * How long the drawn arm is, out of the wheel's eased number and whatever the two limits grant.
 *
 * One function rather than the same `min` written twice, because it is written in two places for
 * two different purposes and they have to agree: the rig draws the camera here, and the frame asks
 * the world where the floor is *under* that camera before the rig has run. Two copies of a `min`
 * is one place for the floor to be measured under a camera nobody draws, which is the bug this
 * whole file was fixed for once already.
 */
export function drawnArm(zoom: number, wall: number, terrain: number): number {
  return Math.max(CAMERA_MIN_WALL_DISTANCE, Math.min(zoom, wall, terrain));
}

/** What the world can be asked about the camera, adapted from `game` by the render loop. */
export interface CameraWorld {
  /** The collision meshes streamed in around the player: the walls in the boom, and the floors. */
  collision?: CollisionWorld | undefined;
  /** The heightfield under a point, or `undefined` where nothing has been loaded there. */
  heightAt?: ((x: number, y: number) => number | undefined) | undefined;
  /** True while gravity is disabled or flight is granted; permits the boom below synthetic feet. */
  allowUpwardOrbit?: boolean | undefined;
  /** L8 5.14: the water surface the boom stops at (cameraWaterCollision, CameraWater.ts); none without it. */
  waterZ?: number | undefined;
  /** 5.33: the subject's drawn height, mount included — the hinge is never pushed under 3/4 of it (CameraClip.ts). */
  bodyHeight?: number | undefined;
  /** 5.33: the drawn camera's width over height, which sizes the near-plane quad (16/9 without it). */
  aspect?: number | undefined;
  /**
   * 5.14 (11.11): the water's surface at any column (the map's liquid), with cameraWaterCollision on: the boom stops
   * 0.2222 short of it as Wow.exe's sweep with the liquid bit does (0x00605d60), away from the subject's own column too.
   * Asked only while the subject's own column has no water (`waterZ`), whose rule is CameraWater's.
   */
  waterAt?: ((x: number, y: number) => number | undefined) | undefined;
  /**
   * 5.14 (15.11): the surface of the liquid a point is in or over, the map's or a building's (CameraWater.cameraLiquidSurface),
   * whatever cameraWaterCollision says — the band about a surface is kept clear without it too (0x006061d0).
   */
  liquidAt?: ((x: number, y: number, z: number) => number | undefined) | undefined;
  /** 5.14 (15.11): cameraWaterCollision — with `liquidAt`, water along the boom stops it (CameraWater.cameraWaterReach). */
  waterCollision?: boolean | undefined;
}

/**
 * The lowest the camera may stand where it is standing, in world z.
 *
 * Two rules, both of them wowee's (`camera_controller.cpp:1889`, `:1943-1948`). In ground mode the
 * character's own feet plus a hand's width is unconditional and needs nothing from the world; the
 * floor under the camera plus a third of a yard is asked of the server's own collision meshes, the
 * same query the physics stands the character on (`Physics.floorAt`). Flight skips only that
 * synthetic feet fallback.
 *
 * The heightfield is deliberately not one of them. The ground is the boom scan's business and
 * since K-2 it has an easing of its own — asking it here as well would turn every hillside behind a
 * character into a clamp that swings the whole camera overhead rather than into a limit that
 * shortens the arm, so standing on any slope would tilt the view at the sky.
 *
 * The search starts at the higher of the camera and the hinge, because a camera that has dived
 * under a tavern's first floor must find that floor and be brought back above it; a search that
 * began at the camera itself would find the cellar and agree with where it already was.
 *
 * And at that height exactly, not a clearance above it (11.10). The owner's report of the live
 * check — inside buildings the camera jerks hard and goes into the ceiling — was this search
 * starting `CAMERA_FLOOR_CLEARANCE` over the higher of the two. A boom the ceiling cuts leaves the
 * camera `CAMERA_WALL_CLEARANCE` short of it *along the ray*, which at the default tilt is 0.18 of
 * a yard under it; a horizontal triangle is a floor seen from either side (`uprightness` is
 * absolute), so the search found the ceiling, called it the floor under the camera and the clamp
 * swung the view up until the camera stood 0.35 *over* it. Measured on a flat room, ceiling 3
 * yards up: the drag's -23.75 degrees drawn at -35.33 with the camera at z = 3.350, and -40 left
 * alone at z = 2.711 — so a small drag flipped the camera through the ceiling and back. A surface
 * above both the hinge and the camera is over the whole arm: it is a ceiling, and the boom scan
 * (`boomLimits`) is what answers it. Wow.exe has no floor rule to compare: its arm is one sweep from
 * the pivot out (0x00605d60 → 0x0077f310, mask 0x100171) and a near-plane sweep (0x006059e0), and
 * nothing above the pivot can lift its camera.
 */
export function cameraFloorHeight(
  player: WorldPosition, camera: Vector3, pivotZ: number, collision?: CollisionWorld | undefined,
  options: CameraOrbitOptions = {},
): number {
  const feet = player.z + CAMERA_FEET_CLEARANCE;
  const solid = collision?.floorUnder(
    // 11.10: was `Math.max(camera.z, pivotZ) + CAMERA_FLOOR_CLEARANCE`.
    camera.x, camera.y, Math.max(camera.z, pivotZ), camera.z - FLOOR_SEARCH_DEPTH,
  );
  if (solid === undefined) return options.allowBelowFeet ? Number.NEGATIVE_INFINITY : feet;
  return options.allowBelowFeet ? solid + CAMERA_FLOOR_CLEARANCE : Math.max(feet, solid + CAMERA_FLOOR_CLEARANCE);
}

/**
 * A whole frame of camera: how far the boom reaches, where the floor under it is, and the easing.
 *
 * The order is the whole of it, and every step of it is where it is for a reason that was measured.
 *
 * **The arm is scanned to `boomLength`**, the longer of what the wheel asked for and where the
 * eased camera still is, so that the scan covers wherever the camera may be drawn this frame.
 *
 * **The scan is run at the tilt the floor mode grants** — the character's own-feet tilt in ground
 * mode and the requested tilt during flight. The ground-mode value is the half of the floor that
 * costs nothing to ask about — it is `player.z + 0.15` wherever they are standing. It has to be
 * applied before the scan and not after, because the two disagree otherwise: a camera the floor is
 * about to hold at eye level must not have its arm cut short by the hillside it would have dived
 * into had the floor not stopped it. On open ground it is the whole of the floor, since a scan over
 * grass finds no solid floor to raise it.
 *
 * **The floor under the camera is asked about at the arm the scan has just granted** — the point
 * the frame is about to draw the camera at, give or take the easing. Both other places one could
 * ask are wrong, and both were measured against a real `CollisionWorld` with a character in a
 * street, a building four yards behind them and that building's upper storey overhead:
 *
 * * Under a camera built at the *full* arm: the wall cuts the boom to 3.920 yards, but the sample
 *   is taken 19.51 yards away and inside the building. With the storey at z = 8 the clamp was
 *   handed 8.35 to apply to a 3.920-yard arm — which no tilt can answer — and the drag's -23.75
 *   degrees came out as -85.00, a top-down flip while standing in the open. With the storey at 4 it
 *   came out as -44.55, which is the same mistake without the saturation to make it obvious.
 * * Under the camera the *last* frame drew: right in the steady state and wrong for exactly one
 *   frame whenever the arm jumps, which is every time a wall comes into the boom, because a wall
 *   takes the camera in at once. Measured walking past a building's corner at 7 yd/s: one frame at
 *   -44.55 degrees between two at -23.75 — a 20.80-degree flash, once per corner.
 *
 * One pass rather than a loop: the camera whose floor is sampled is built at the feet's tilt rather
 * than at the tilt that floor will grant, so a camera the solid floor lifts is sampled slightly
 * below where it ends up. A frame of easing, which is the resolution of the whole mechanism anyway.
 *
 * The scan is hinged at the character's own shoulder rather than at a spot seven yards in front of
 * them (slice K-1): `boomAnchor` recovers the hinge from the camera, and it is the same
 * `player + (0, 0, pivotHeight)` the camera was built around. It cannot start at the feet — from
 * there the very floor the character is standing on is an obstruction, and the camera would be
 * pinned to the back of their head. Moving the hinge onto the body swung the whole segment behind
 * the character and lowered it: measured, its near end went from (7.00, 2.00) to (0.00, 1.60) and
 * its far end from (-18.00, 13.00) to (-19.51, 10.18), so the uphill slope at which the far end
 * first reads "sunk" falls from 34.9 to 26.5 degrees. Hillsides between the two are ground the
 * player can stand on where the camera now squeezes and did not before — which is correct, because
 * the camera really is inside the hill.
 *
 * Nothing is written back into `distance` or `pitch`. Those numbers belong to the wheel and to the
 * drag, and a clamp that overwrote either would leave a player who had squeezed through a doorway
 * zoomed in for good, with no way to notice that the world had stopped obeying their hands.
 */
export function advanceCameraFrame(
  rig: CameraRig, player: WorldPosition, pivotHeight: number, world: CameraWorld, elapsed: number,
): void {
  // 5.33: the hinge a ceiling has pushed down (Wow.exe 0x00605d60 → 0x00606f90, CameraClip.ts) — the model's
  // height (`pivotHeight`, the eased number's target) less what the plumb line over the feet allows, eased back
  // over two seconds once let go. Every camera below hangs from it, and so does every camera the frame draws
  // (`viewPivotHeight` → Context.cameraPivotHeight). First person keeps its eye. Was `pivotHeight` throughout.
  const hinge = advanceCameraHinge(rig, player, pivotHeight, world, elapsed);
  const options = { pivotHeight: hinge, lensX: rig.lensX, lensY: rig.lensY };
  const pivotZ = player.z + hinge;
  const feetZ = player.z + CAMERA_FEET_CLEARANCE;
  const orbitOptions: CameraOrbitOptions = { allowBelowFeet: world.allowUpwardOrbit === true };
  // L8 5.14: over water the surface is one more floor (CameraWater.ts); -Infinity without it.
  const waterFloor = cameraWaterFloor(pivotZ, world.waterZ);
  // L8 5.14: `Math.max(…, waterFloor)` around the old value.
  const floorForPitch = Math.max(orbitOptions.allowBelowFeet ? Number.NEGATIVE_INFINITY : feetZ, waterFloor);
  if (rig.distance <= CAMERA_FIRST_PERSON_DISTANCE) {
    // Behind the character's own eyes there is no boom to obstruct and no floor to be held off:
    // the rig reads none of these three and snaps everything to the wheel's number.
    const eye = rig.distance;
    advanceCameraRig(rig, { wall: eye, terrain: eye, pivotZ, floorZ: feetZ }, elapsed);
    rig.boomHit = 0; // 5.14 (11.11)
    return;
  }
  const wanted = boomLength(rig);
  // 5.14 (11.11): the drag's pitch with the terrain tilt in it (CameraTerrainTilt.ts) — `asked` was `rig.pitch`.
  const asked = tiltedPitch(rig.pitch, rig.terrainTilt);
  const pitch = cameraFloorPitch(asked, pivotZ, wanted, floorForPitch);
  const camera = createCamera(player, rig.yaw, pitch, wanted, options);
  // The sample count is not passed either: `boomLimits` derives it from the length of the segment
  // it was handed, which is this boom to the last digit — the hinge is the camera walked `wanted`
  // forwards along its own axis. The number that matters is the spacing, and it lives with the
  // scan (`boomTerrainSamples`).
  const anchor = boomAnchor(camera, wanted);
  // 5.33: the ground alone here (`world` left out); the walls are Wow.exe's segment and near-plane sweep below.
  const reach = boomLimits(anchor, camera.position, { heightAt: world.heightAt });
  // 5.33: was `wanted * reach.wall`, the segment stopped CAMERA_WALL_CLEARANCE (0.45) short of the stone —
  // which kept the eye out of a wall but not the near plane's edges: looking up at a ceiling the plane's upper
  // edge stood in it. Now the quad itself is swept clear and 1/9 more is given back (CameraClip.ts).
  const clipped = cameraArmClip(world.collision, anchor, camera, wanted, world.aspect ?? 16 / 9);
  // L8 5.14: under water the surface stops the boom as a wall does (CameraWater.ts).
  // 5.14 (11.11): and from a dry column, the water the boom would dip into anywhere along it, 0.2222 short (`waterAt`).
  // 5.14 (15.11): `liquidAt` under cameraWaterCollision asks each point of the boom with its height, so a building's water
  // stops it as the map's does (CameraWater.cameraWaterReach); `waterAt` (the map's alone) is kept for a caller without it.
  const waterReach = world.waterZ !== undefined ? 1
    : world.waterAt !== undefined
      ? boomLimits(anchor, camera.position, { heightAt: world.waterAt, clearance: CAMERA_WATER_CLEARANCE }).terrain
      : world.waterCollision === true && world.liquidAt !== undefined
        ? cameraWaterReach(anchor, camera.position, world.liquidAt) : 1;
  // 5.33 (15.11): the ground is one more thing in the boom's way, as Wow.exe's one sweep (mask 0x100171, the terrain bit
  // 0x100 among them) has it: in at once and let go over the walls' two seconds (CameraClip.ts). Was `terrain = wanted *
  // reach.terrain`, eased on its own (wowee's τ 0.18 s in, 0.45 s out) — the camera crept into a hillside and out again
  // on a curve of its own beside the walls'.
  const wall = Math.min(clipped, cameraWaterArm(pivotZ, pitch, world.waterZ), wanted * waterReach, wanted * reach.terrain);
  const terrain = wanted;
  // Where the camera is about to stand: the same three numbers `view` is the smallest of, taken
  // before the two limits are eased. `zoom` is the one the rig has not moved yet this frame, and
  // it is `distance` on the frame after first person, where the rig snaps it rather than easing it.
  const eased = rig.zoom <= CAMERA_FIRST_PERSON_DISTANCE ? rig.distance : rig.zoom;
  // 5.33: and the walls' ease still letting the camera out (`Math.min(wall, rig.wallView)`, was `wall`).
  const standing = createCamera(player, rig.yaw, pitch, drawnArm(eased, Math.min(wall, rig.wallView), terrain), options);
  advanceCameraRig(rig, {
    wall, terrain, pivotZ,
    // L8 5.14: `Math.max(…, waterFloor)` around the old value.
    floorZ: Math.max(cameraFloorHeight(player, standing.position, pivotZ, world.collision, orbitOptions), waterFloor),
  }, elapsed);
  // 5.33: the walls were asked along the tilt the floor allows the whole arm (`pitch`), and the arm they granted
  // is drawn along the tilt the floor allows that shorter arm — looking up, the drag's own, a line nobody asked
  // about (measured in the Goldshire inn: 26 of 960 views looking up 10° had the near plane's quad in a bench or
  // a floor). Asked again along the drawn line, and only ever shortened: at one tilt a shorter arm stands no
  // lower. Wow.exe has no floor tilt to disagree with (its one sweep is the line it draws).
  if (rig.viewPitch !== pitch && rig.view > 0) {
    const drawn = createCamera(player, rig.yaw, rig.viewPitch, rig.view, options);
    const again = cameraArmClip(world.collision, anchor, drawn, rig.view, world.aspect ?? 16 / 9);
    if (again < rig.view) rig.view = again;
  }
  // 5.14 (15.11): out of the band about a liquid's surface (CameraWater.cameraWaterBand, Wow.exe 0x006061d0).
  cameraWaterBandFrame(rig, player, hinge, pivotZ, options, world);
  // 5.14 (11.11): what held the boom this frame, for the smart pivot (CameraPivot.ts).
  const armHit = wall < wanted - CAMERA_HELD || terrain < wanted - CAMERA_HELD || rig.viewPitch < asked - CAMERA_HELD;
  rig.boomHit = (armHit ? CAMERA_BOOM_ARM_HIT : 0) | (hingeHeld ? CAMERA_BOOM_HINGE_HIT : 0);
}

/**
 * 5.14 (15.11): Wow.exe 0x006061d0, the last word on where the camera stands (0x00606f90, after the camera is built at the
 * granted arm): a camera within 0.2222 of a liquid's surface is moved straight up or down to 0.2222 from it, on its own
 * side (CameraWater.cameraWaterBand); the view keeps its direction. Then 0x006059e0 sweeps the near plane (mask 0x100171,
 * no liquid) between the moved camera and the hinge, and if anything is in the way the move is dropped and the camera
 * stands on its own boom where the sweep stopped. The move is drawn as the hinge raised or lowered by it (`viewPivotHeight`
 * — every camera of the frame hangs from that), which moves the camera and nothing else; the sweep runs from that moved
 * hinge along the same axis, the quad's path beside the boom (Wow.exe's runs from the moved camera to the hinge itself:
 * at most 0.2222 apart at the hinge end). Nothing in first person (an arm of 0) or without `liquidAt`.
 */
function cameraWaterBandFrame(
  rig: CameraRig, player: WorldPosition, hinge: number, pivotZ: number,
  options: { pivotHeight: number; lensX?: number | undefined; lensY?: number | undefined }, world: CameraWorld,
): void {
  const liquidAt = world.liquidAt;
  if (liquidAt === undefined || !(rig.view > 0)) return;
  const drawn = createCamera(player, rig.yaw, rig.viewPitch, rig.view, options);
  const at = drawn.position;
  const z = cameraWaterBand(at.z, liquidAt(at.x, at.y, at.z));
  const shift = z - at.z;
  // A camera the water rules above already stood exactly 0.2222 off the surface moves by a rounding error: nothing to do.
  if (!(Math.abs(shift) > 1e-6)) return;
  const collision = world.collision;
  if (collision !== undefined && collision.size > 0) {
    BAND_PIVOT.x = player.x + (options.lensX ?? 0);
    BAND_PIVOT.y = player.y + (options.lensY ?? 0);
    BAND_PIVOT.z = pivotZ + shift;
    const halfHeight = nearPlaneHalfHeight() * CAMERA_NEAR_SWEEP_SCALE;
    const aspect = world.aspect !== undefined && Number.isFinite(world.aspect) && world.aspect > 0 ? world.aspect : 16 / 9;
    const reach = nearPlaneSweep(collision, BAND_PIVOT, drawn, rig.view, CAMERA_CLIP_NEAR, halfHeight * aspect, halfHeight);
    if (reach < rig.view - CAMERA_HELD) {
      rig.view = Math.max(CAMERA_MIN_WALL_DISTANCE, reach);
      return;
    }
  }
  rig.viewPivotHeight = hinge + shift;
}

const BAND_PIVOT: Vector3 = { x: 0, y: 0, z: 0 };

/** 5.14 (11.11): how far under its asked number an answer has to be to count as held (Wow.exe's 0x00a1e34c). */
const CAMERA_HELD = 1e-3;
/** 5.14 (11.11): whether the last `advanceCameraHinge` found a ceiling over the hinge. */
let hingeHeld = false;

/**
 * 5.33: one frame of the hinge's height (Wow.exe 0x00606f90, CameraClip.ts): 0x00603d30 moves a restarted ease
 * on toward the model's `pivotHeight`, 0x00605d60's plumb line lowers it under a ceiling (3/4 of
 * `world.bodyHeight` the least), and an answer more than 1/9 under the eased height restarts the ease from
 * 0.1111 past it. Writes `viewPivotHeight`, `pivotFrom`, `pivotSeconds`; returns the height drawn. First person
 * keeps the eye exactly where it is and forgets the ease.
 */
export function advanceCameraHinge(
  rig: CameraRig, player: WorldPosition, pivotHeight: number, world: CameraWorld, elapsed: number,
): number {
  if (rig.distance <= CAMERA_FIRST_PERSON_DISTANCE) {
    rig.pivotFrom = undefined;
    rig.pivotSeconds = undefined;
    rig.viewPivotHeight = undefined;
    return pivotHeight;
  }
  let current = pivotHeight;
  if (rig.pivotFrom !== undefined) {
    const seconds = (rig.pivotSeconds ?? 0) + (elapsed > 0 ? elapsed : 0);
    if (seconds >= CAMERA_CLIP_RECOVERY_SECONDS) {
      rig.pivotFrom = undefined;
      rig.pivotSeconds = undefined;
    } else {
      rig.pivotSeconds = seconds;
      current = cameraClipEase(rig.pivotFrom, pivotHeight, seconds);
    }
  }
  // 5.33 (11.11): and the water's say over the subject's own column (CameraWater.cameraWaterHinge) — `cameraWaterHinge(…)`
  // around the old value.
  const ceiling = cameraPivotUnderCeiling(world.collision, player.x, player.y, player.z,
    Math.max(pivotHeight, current), current, world.bodyHeight);
  hingeHeld = ceiling < current - CAMERA_HELD; // 5.14 (11.11): Wow.exe's 0x20000 is the plumb line's hit alone
  const hinge = cameraWaterHinge(player.z, world.waterZ, world.bodyHeight, ceiling);
  if (current - hinge > CAMERA_CLIP_MARGIN) {
    rig.pivotFrom = hinge + CAMERA_CLIP_REARM;
    rig.pivotSeconds = 0;
  }
  rig.viewPivotHeight = hinge;
  return hinge;
}
