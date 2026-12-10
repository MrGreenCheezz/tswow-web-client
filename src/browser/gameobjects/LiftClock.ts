// Where a lift (`GAMEOBJECT_TYPE_TRANSPORT`, type 11) is in its cycle — one answer for everything
// that reads it: the renderer draws the platform there, the physics stands the character on it
// (plan item 11.01, slice B; game/GameObjectColliders.ts), and a passenger another client reports on
// it is put on the car rather than on the spawn (`liftCarrierPose`, WorldState.carrierPoseProvider).
//
// The server never moves a lift. `GameObject::Update` only counts `PathProgress += diff` while the
// object is `GO_STATE_READY`, and the relocation that would follow is commented out
// (GameObject.cpp:520-554); its collision model stays at the spawn point. What it sends is two
// clocks: the create block's transport word, which for a lift is `GameTime::GetGameTimeMS()` — the
// worldserver's uptime, because only an MO transport is a `Transport` (Object.cpp:442-454, with the
// core's own TODO saying so) — and the high half of `GAMEOBJECT_DYNAMIC`, `int16(PathProgress %
// period / period × 65535)` (GameObject.cpp:2866-2873), in the create block and every values update.
//
// 11.01: Wow.exe runs a lift on the first and never reads the second. The GO constructor keeps
// `GO+0x200` = the block's word − the moment it was read (0x00714250); the lift's frame update takes
// `now + GO+0x200` as its time (0x007139e0, set up by 0x00711f20) and, for a lift without a pause
// (GAMEOBJECT_LEVEL = `transport.pause` = 0), the path time is that modulo the last keyframe's time
// (0x00710640). The callback on the phase word (0x0070cb60) calls the type's handler vt+0x2c, which
// for a lift's vtable (0x00a34808) is the bare `ret` 0x005eeb70. So every Wow.exe on the realm draws a
// lift at the same point of its path (the uptime is shared), and the offset a stock client sends from
// the car is measured on that point. The phase word is kept only for a block without the word,
// which the core never sends for a lift.
//
// The clock is anchored when the create block was read (`WorldObjectState.transportTimeAt`), not at
// the first frame that draws the lift: a page hidden through a loading screen gets no frames, and
// a lift anchored late runs late by the whole wait. A new create block is a new `WorldObjectState`,
// so it starts its own clock.
//
// A lift with a pause (GAMEOBJECT_LEVEL ≠ 0, a scripted elevator) is driven by its GO state instead
// (`pausedLiftTime`, read 04.11). 11.01 (11.11): at that path time the car is turned by its
// TransportRotation.dbc keys and GAMEOBJECT_PARENTROTATION, and its path offset by PARENTROTATION
// (0x0070dc10, 0x0070daa0; TransportRotation.ts) — `liftPathPose`.

import { UPDATE_FIELDS } from "../../generated/updateFields.js";
import type { WorldObjectState, WorldPosition, WorldState } from "../../world/WorldState.js";
import { anchorShipClock, dynamicPhaseWord, shipClockPhase, type ShipClock } from "./TransportMotion.js";
import { sampleTransportPath, type TransportPath } from "./TransportPath.js";
import { parentRotation, rotationHeading, transportPathRotation, turnByParent } from "./TransportRotation.js";
import type { Quat } from "../../world/GameObjectRotation.js";

const DYNAMIC = UPDATE_FIELDS.GAMEOBJECT_DYNAMIC.offset;
const BYTES_1 = UPDATE_FIELDS.GAMEOBJECT_BYTES_1.offset;
const ENTRY = UPDATE_FIELDS.OBJECT_FIELD_ENTRY.offset;
const LEVEL = UPDATE_FIELDS.GAMEOBJECT_LEVEL.offset;
/** The phase word's scale, [0xa339e0] = 1 / 65535. */
const PHASE_WORD_SCALE = 1 / 65535;
/** `GAMEOBJECT_TYPE_TRANSPORT`, byte 1 of `GAMEOBJECT_BYTES_1`. */
const GO_TYPE_TRANSPORT = 11;

/** A lift's clock and the period it was anchored for. */
interface LiftClockEntry extends ShipClock {
  period: number;
}

/**
 * One clock per create block: a re-CREATE is a new object and starts its own. Another period (the
 * object's entry changed, and its path with it) starts one too, on the same word and read.
 */
const clocks = new WeakMap<WorldObjectState, LiftClockEntry>();

/** The clock of a lift's create block, anchored on first use; exported for the tests. */
export function liftClock(object: WorldObjectState, period: number, now: number): ShipClock {
  let clock = clocks.get(object);
  if (clock === undefined || clock.period !== period) {
    // Anchored at the read of the create block when that is known and not ahead of this clock (a
    // benchmark replays on a clock of its own); otherwise now.
    const read = object.transportTime !== undefined ? object.transportTimeAt : undefined;
    const at = read !== undefined && read <= now ? read : now;
    clock = { ...anchorShipClock(object, object.transportTime, object.fields.get(DYNAMIC), period, at), period };
    clocks.set(object, clock);
  }
  return clock;
}

/**
 * What Wow.exe keeps of a lift with a pause, behind the lift's behaviour object: `segment` +0x38,
 * `changedAt` +0x5c, `saved` +0x60, and the state it last heard (GO+0x204).
 */
interface PausedLift {
  segment: number;
  changedAt: number;
  saved: number;
  state: number;
}

const pausedLifts = new WeakMap<WorldObjectState, PausedLift>();

/** A segment's length (0x00710570): the first runs from the start to the pause, the other from there to the end. */
function pausedSegmentLength(segment: number, pause: number, period: number): number {
  return segment === 0 ? pause : period - pause;
}

/**
 * The path time (0x00710640). Segment 0 runs up to the pause and holds there; any other runs on from the pause
 * to the end of the path and is then at time 0, the start, and stays. `asked` differing from the segment reads
 * the clock backwards from what was saved.
 */
function pausedPathTime(lift: PausedLift, asked: number, time: number, pause: number, period: number): number {
  let t = time - lift.changedAt;
  if (asked === lift.segment) t += lift.saved;
  else t = t < lift.saved ? lift.saved - t : 0;
  if (lift.segment === 0) return t > pause ? pause : t;
  t += pause;
  return t >= period ? 0 : t;
}

/**
 * How far along its segment the lift is (0x00710780), for the state change below: 1 at its end, the last
 * keyframe's time standing in for the 0 that a finished second segment reads as.
 */
function pausedProgress(lift: PausedLift, asked: number, time: number, pause: number, period: number): number {
  const t = pausedPathTime(lift, asked, time, pause, period);
  const length = pausedSegmentLength(lift.segment, pause, period);
  const along = lift.segment === 0 ? t : (t === 0 ? period : t) - pause;
  return (asked === lift.segment ? along : length - along) / length;
}

/** How far along its segment a lift must be for a state change to start the other one (0x00710820, [0xa0ff44]). */
const PAUSED_SWITCH_PROGRESS = 0.95;

/**
 * A lift with a pause, as Wow.exe runs it (0x00711f20, 0x007105d0, 0x00710820, 0x00710640). Set up on the segment
 * its state names, as far along as the phase word says. A later state change is heard when the state byte differs:
 * near the end of its segment the lift starts the new state's; before that it only re-anchors, finishes the segment
 * it is on and holds, and a change back to that segment does nothing.
 */
function pausedLiftTime(object: WorldObjectState, setupTime: number, time: number, pause: number, period: number): number {
  const state = (object.fields.get(BYTES_1) ?? 0) & 0xff;
  let lift = pausedLifts.get(object);
  if (lift === undefined) {
    const word = dynamicPhaseWord(object.fields.get(DYNAMIC)) ?? 0;
    const along = Math.round(pausedSegmentLength(state, pause, period) * word * PHASE_WORD_SCALE);
    // At the create block's clock, not this first frame's: Wow.exe sets a lift up when the block is read.
    lift = { segment: state, changedAt: setupTime - along, saved: 0, state };
    pausedLifts.set(object, lift);
  } else if (lift.state !== state) {
    const old = lift.state;
    lift.state = state;
    if (lift.segment !== state) {
      const progress = pausedProgress(lift, old, time, pause, period);
      if (progress >= PAUSED_SWITCH_PROGRESS) {
        lift.segment = state;
        lift.saved = 0;
      } else {
        lift.saved = Math.round(progress * pausedSegmentLength(old, pause, period) - 0.5);
      }
      lift.changedAt = time;
    }
  }
  return pausedPathTime(lift, lift.segment, time, pause, period);
}

/** How far into its cycle the lift is at `now`, in [0, period). */
export function liftPhaseMs(object: WorldObjectState, period: number, now: number): number {
  if (!(period > 0)) return 0;
  const clock = liftClock(object, period, now);
  const pause = object.fields.get(LEVEL) ?? 0;
  // A pause at or past the path's end leaves no second segment to divide by; Wow.exe's own table has none.
  if (pause > 0 && pause < period) return pausedLiftTime(object, clock.progressMs, clock.progressMs + (now - clock.at), pause, period);
  return shipClockPhase(clock, now, period);
}

/**
 * A lift's pose in the world: where it stands this frame and its heading. 11.01 (11.11): when its path turns it
 * (`rotated`), `rotation` is the car's whole rotation in WoW axes — what the model is drawn with — and `orientation`
 * that rotation's heading, for the yaw-only colliders and passengers' frame; otherwise `orientation` is the spawn's.
 */
export interface LiftPose {
  x: number;
  y: number;
  z: number;
  orientation: number;
  rotated?: boolean;
  /** Kept on the pose once made, so a reused pose allocates once; read only when `rotated`. */
  rotation?: Quat;
}

const LIFT_OFFSET: [number, number, number] = [0, 0, 0];
const LIFT_PARENT: Quat = { x: 0, y: 0, z: 0, w: 1 };

/**
 * Where the lift is at `now` on a path from `base`, written into `out` (0x007139e0 → 0x007106d0): the spawn point
 * plus the path offset turned by GAMEOBJECT_PARENTROTATION (0x0070daa0 → 0x004c5100; with the core's parent being the
 * spawn's own rotation that is the spawn's yaw, the turn its commented-out relocation spells `Rz(o) · node + stationary`,
 * GameObject.cpp:536-543 — but an object with no `gameobject_addon` row has the identity there, and Wow.exe does not
 * turn its path), and, with two or more TransportRotation keys, the car turned by them (0x0070dc10). A path with no
 * frames is a lift that stands at its spawn.
 */
export function liftPathPose(object: WorldObjectState, base: WorldPosition, path: TransportPath, now: number, out: LiftPose): LiftPose {
  out.orientation = base.orientation;
  out.rotated = false;
  if (!(path.period > 0) || path.frames.length === 0) {
    out.x = base.x;
    out.y = base.y;
    out.z = base.z;
    return out;
  }
  const time = liftPhaseMs(object, path.period, now);
  const offset = sampleTransportPath(path, time);
  turnByParent(parentRotation(object, LIFT_PARENT), offset[0], offset[1], offset[2], LIFT_OFFSET);
  out.x = base.x + LIFT_OFFSET[0];
  out.y = base.y + LIFT_OFFSET[1];
  out.z = base.z + LIFT_OFFSET[2];
  const keys = path.rotations;
  if (keys !== undefined && keys.length >= 2) {
    const rotation = out.rotation ??= { x: 0, y: 0, z: 0, w: 1 };
    if (transportPathRotation(keys, path.period, time, LIFT_PARENT, rotation) !== undefined) {
      out.rotated = true;
      out.orientation = rotationHeading(rotation);
    }
  }
  return out;
}

/** {@link liftPathPose} from the object's own position. Undefined without a position. */
export function liftPoseAt(object: WorldObjectState, path: TransportPath, now: number, out: LiftPose): LiftPose | undefined {
  const base = object.position;
  return base ? liftPathPose(object, base, path, now, out) : undefined;
}

/** The lifts' paths: `TransportPathClient` in the page (`/dbc/transport-paths`). */
export interface LiftPathSource {
  path(entry: number): TransportPath | undefined;
}

/**
 * 11.01: `WorldState.carrierPoseProvider` for lifts — a type 11 game object whose path has come is
 * placed on it (`liftPoseAt`); anything else, and a lift whose path is still on its way, is left to
 * its state position (undefined). Asking for a path starts its request, once per entry.
 */
export function liftCarrierPose(paths: LiftPathSource):
  (carrier: WorldObjectState, now: number, out: WorldPosition) => WorldPosition | undefined {
  return (carrier, now, out) => {
    if (carrier.typeId !== 5 || ((carrier.fields.get(BYTES_1) ?? 0) >>> 8 & 0xff) !== GO_TYPE_TRANSPORT) return undefined;
    const path = paths.path(carrier.fields.get(ENTRY) ?? 0);
    return path === undefined ? undefined : liftPoseAt(carrier, path, now, out);
  };
}

/** Every world mount (EnterWorld.ts): passengers on lifts are carried on the car. Returns the stop. */
export function startLiftCarriers(state: WorldState, paths: LiftPathSource | undefined): () => void {
  const provider = paths === undefined ? undefined : liftCarrierPose(paths);
  state.carrierPoseProvider = provider;
  return () => {
    if (state.carrierPoseProvider === provider) state.carrierPoseProvider = undefined;
  };
}
