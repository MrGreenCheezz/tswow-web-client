// 12.10 6.07 — falling and pose transitions as Wow.exe 3.3.5a 12340 animates them.
// * The mover raises MOVEMENTFLAG_FALLING_FAR (0x2000) in its airborne step (0x007618b0 at 0x007617f0–0x0076182b, the
//   same test as 0x0075cf80): a fall with no jump velocity (+0xb8 = 0) once its clock (+0x80) passes 499 ms, a jump
//   once the mover (+0x18) is at or below where it began (+0x84) less 1/9 yard (0x00a1ea9c).
// * The base chain reads it (0x00723350 «really falling»: FALLING with FALLING_FAR or a jump velocity; 0x00724200:
//   keep a jump clip — 0x0071dc20, BehaviorID 37–40 or 0x1d3 — else Fall): a jump keeps Jump to the ground, a
//   walk-off runs on (its ground pose) until FALLING_FAR and then falls.
// * A movement change re-picks the base (0x0073ee14 → 0x0073ac30): a landing one-shot gives way when the unit stops.
// * A transition whose clip is still in the sidecar waits for it (PendingTransition.ts).
import assert from "node:assert/strict";
import test from "node:test";
import { FALLING_FAR_DROP, FALLING_FAR_MS, fallsFar } from "../dist/code/browser/game/Physics.js";
import {
  airborneChanged, isBaseIdle, isJumpAnimation, isReallyFalling, mountPoseTransition, poseAnimation, poseTransition,
} from "../dist/code/browser/models/AnimatedModel.js";
import { TRANSITION_SIDECAR_WAIT, settleTransition } from "../dist/code/browser/models/PendingTransition.js";
import { poseTransitionGivesWay } from "../dist/code/browser/models/PoseTransitionCut.js";
import {
  assertGuard, assertOrder, assignedExpression, callArguments, familyFunction, ifConditions, initializerOf,
  rendererMember,
} from "./source-pins.mjs";

/** `browser/game/Physics.ts`, a part with no family of its own yet. */
const PHYSICS = ["browser/game/Physics.ts"];
import { animationPlaysOnUpperBody, unitActionDisplay } from "../dist/code/browser/units/UnitActionArbiter.js";
import { WorldState } from "../dist/code/world/WorldState.js";
import { MOVEMENT_FLAGS as F } from "../dist/code/world/MovementProtocol.js";
import { ANIMATION_DATA_AVAILABLE, ANIMATION_IDS as A } from "../dist/code/generated/animations.js";

const withData = { skip: ANIMATION_DATA_AVAILABLE ? false : "no locally generated animation data" };
const pose = (extra = {}) => ({ dead: false, movementFlags: 0, spline: false, standState: 0, ...extra });

test("0x007617f0: FALLING_FAR — a walk-off after 500 ms, a jump once 1/9 yard below where it began", () => {
  assert.equal(FALLING_FAR_MS, 500);
  assert.ok(Math.abs(FALLING_FAR_DROP - 0.1111111) < 1e-6, "0x00a1ea9c");
  const walkOff = (fallTime) => fallsFar({ jump: { velocity: 0 }, fallTime, fallStartZ: 10 }, -100);
  assert.equal(walkOff(499), false, "`499 < fallTime`");
  assert.equal(walkOff(499.5), true);
  assert.equal(fallsFar({ jump: undefined, fallTime: 600, fallStartZ: 10 }, 10), true, "no jump block: a walk-off");
  const jump = (z) => fallsFar({ jump: { velocity: 7.9 }, fallTime: 5_000, fallStartZ: 10 }, z);
  assert.equal(jump(12), false, "rising, however long");
  assert.equal(jump(10 - FALLING_FAR_DROP + 0.01), false);
  assert.equal(jump(10 - FALLING_FAR_DROP), true, "at or below");
  assert.equal(fallsFar({ jump: { velocity: 7.9 }, fallTime: 0, fallStartZ: Number.NaN }, -50), false, "no start yet");
});

test("the physics raises and clears the flag, and the own packets carry it", async () => {
  // 13.09 (09.12, lane units): by function, order, guard and assigned value instead of whole lines.
  // 13.09 (09.12, second wave, lane input): named by part and function (`familyFunction`), not by file.
  const airborne = await familyFunction(PHYSICS, "stepAirborne");
  assertOrder(airborne, ["motion.fallTime += elapsed * 1000", "motion.fallingFar = fallsFar("], "after the step moved the mover");
  assertGuard(airborne, "motion.fallingFar = fallsFar(", ["!motion.fallingFar"], "raised once per fall");
  assert.deepEqual(callArguments(airborne, "fallsFar"), ["motion", "position.z"]);
  assertGuard(airborne, "motion.fallStartZ = zBefore", ["Number.isNaN(motion.fallStartZ)"], "the fall's start is kept");
  assert.equal(assignedExpression(await familyFunction(PHYSICS, "land"), "motion.fallingFar"), "false");
  assertGuard(await familyFunction("movement", "movementFlags"), "flags |= MOVEMENT_FLAGS.fallingFar",
    ["motion.mode === \"air\"", "!flying", "motion.fallingFar"], "the own packets carry it");
  const report = await familyFunction("movement", "reportPhysicsEvent");
  assertGuard(report, "self.fallJumped = ", ["self"], "the own fall remembers its jump");
  assert.equal(assignedExpression(report, "self.fallJumped"), "event === \"jump\"");
});

test("WorldState keeps whether a remote fall began with a jump, from the packet's jump block", () => {
  const state = new WorldState();
  const at = { x: 0, y: 0, z: 0, orientation: 0 };
  state.move(5n, { flags: F.falling, position: at, jump: { velocity: -7.955547, sinAngle: 0, cosAngle: 1, speed: 7 } });
  assert.equal(state.objects.get(5n).fallJumped, true);
  state.move(5n, { flags: F.falling | F.fallingFar, position: at });
  assert.equal(state.objects.get(5n).fallJumped, true, "a packet without the block leaves it");
  state.move(5n, { flags: 0, position: at });
  assert.equal(state.objects.get(5n).fallJumped, undefined, "landed: no fall to describe");
  state.move(6n, { flags: F.falling, position: at, jump: { velocity: 0, sinAngle: 0, cosAngle: 1, speed: 7 } });
  assert.equal(state.objects.get(6n).fallJumped, false, "walked off");
});

test("0x00723350/0x00724200: a jump keeps Jump to the ground; a walk-off runs on, then falls", withData, () => {
  assert.equal(isJumpAnimation(A.JumpStart) && isJumpAnimation(A.Jump) && isJumpAnimation(A.JumpEnd) && isJumpAnimation(A.Fall), true);
  assert.equal(isJumpAnimation(A.JumpLandRun), false, "behaviour 0xbb is not one of 0x0071dc20's");
  assert.equal(isJumpAnimation(A.Run), false);
  // A walk-off, not yet far: the ground's rungs.
  const walkOff = { movementFlags: F.falling, fallJumped: false, airborneBase: null };
  assert.equal(isReallyFalling(pose(walkOff)), false);
  assert.deepEqual(poseAnimation(pose(walkOff)).wanted, [A.Stand]);
  assert.equal(poseAnimation(pose({ ...walkOff, movementFlags: F.falling | F.forward })).wanted[0], A.Run, "it runs on");
  assert.equal(isBaseIdle(pose(walkOff)), true, "and stands, for the action layer too");
  // Far now: the clip it is in (Run) is no jump: Fall.
  assert.deepEqual(poseAnimation(pose({ ...walkOff, movementFlags: F.falling | F.fallingFar })).wanted, [A.Fall, A.Jump]);
  // A jump: really falling at once; after JumpStart its loop, Jump — and still Jump once far.
  const jump = { movementFlags: F.falling, fallJumped: true, airborneBase: A.JumpStart };
  assert.deepEqual(poseAnimation(pose(jump)).wanted, [A.Jump, A.Fall]);
  assert.deepEqual(poseAnimation(pose({ ...jump, movementFlags: F.falling | F.fallingFar, airborneBase: A.Jump })).wanted,
    [A.Jump, A.Fall], "0x0071dc20 keeps it");
  assert.deepEqual(poseAnimation(pose({ ...jump, airborneBase: A.Fall })).wanted, [A.Fall, A.Jump], "a fall stays a fall");
  // A caller that knows nothing keeps the old ladders.
  assert.deepEqual(poseAnimation(pose({ movementFlags: F.falling })).wanted, [A.Jump, A.Fall]);
  assert.deepEqual(poseAnimation(pose({ movementFlags: F.fallingFar })).wanted, [A.Fall, A.Jump]);
});

test("the jump's own start and landing belong to falls Wow.exe animates as falls", withData, () => {
  const ground = pose();
  assert.equal(poseTransition(ground, pose({ movementFlags: F.falling, fallJumped: true })), A.JumpStart);
  assert.equal(poseTransition(ground, pose({ movementFlags: F.falling })), A.JumpStart, "not known: as before");
  const walkOff = pose({ movementFlags: F.falling, fallJumped: false });
  assert.equal(poseTransition(ground, walkOff), undefined, "a walk-off has no JumpStart");
  const far = pose({ movementFlags: F.falling | F.fallingFar, fallJumped: false });
  assert.equal(poseTransition(walkOff, far), undefined, "nor when it becomes far: Fall comes with the base");
  assert.equal(poseTransition(ground, far), undefined, "nor when the first packet of it is already far");
  assert.equal(poseTransition(walkOff, ground), undefined, "a kerb: no landing");
  assert.equal(poseTransition(far, ground), A.JumpEnd, "a real fall lands");
  assert.equal(poseTransition(pose({ movementFlags: F.falling, fallJumped: true }), pose({ movementFlags: F.forward })), A.JumpLandRun);
});

test("11.11 6.07: a fall where flight ended is no jump — no JumpStart, the ground's pose, then Fall", withData, () => {
  const flying = pose({ movementFlags: F.canFly | F.flying, flight: true });
  // The own fall after flight: the physics reports «startFall» (Physics.ts), which marks it not jumped.
  const fallen = pose({ movementFlags: F.falling, fallJumped: false });
  assert.equal(poseTransition(flying, fallen), undefined, "no JumpStart where the flight ended");
  assert.equal(isReallyFalling(fallen), false, "the ground's pose until FALLING_FAR");
  const far = pose({ movementFlags: F.falling | F.fallingFar, fallJumped: false });
  assert.equal(poseTransition(fallen, far), undefined);
  assert.equal(poseAnimation({ ...far, airborneBase: null }).wanted[0], A.Fall);
});

test("11.11 6.05: a body lying dead in water is Drowned (Wow.exe 0x0071e1f0, stand state 7 with SWIMMING)", withData, () => {
  const deadInWater = pose({ standState: 7, movementFlags: F.swimming });
  assert.deepEqual(poseAnimation(deadInWater).wanted.slice(0, 2), [A.Drowned, A.Dead]);
  assert.deepEqual(poseAnimation({ ...deadInWater, dead: true }).wanted.slice(0, 2), [A.Drowned, A.Dead]);
  // On land, Dead; a swimmer that is not lying dead swims.
  assert.equal(poseAnimation(pose({ standState: 7 })).wanted[0], A.Dead);
  assert.notEqual(poseAnimation(pose({ movementFlags: F.swimming })).wanted[0], A.Drowned);
});

test("06.11 (6.42): WorldState counts the falls a unit's packets begin, a landing and a jump in one batch too", () => {
  const state = new WorldState();
  const at = { x: 0, y: 0, z: 0, orientation: 0 };
  const jump = { velocity: -7.955547, sinAngle: 0, cosAngle: 1, speed: 7 };
  state.move(5n, { flags: F.forward, position: at });
  assert.equal(state.objects.get(5n).takeoffs, undefined, "never fell");
  state.move(5n, { flags: F.forward | F.falling, position: at, jump });
  assert.equal(state.objects.get(5n).takeoffs, 1);
  state.move(5n, { flags: F.forward | F.falling | F.fallingFar, position: at });
  assert.equal(state.objects.get(5n).takeoffs, 1, "the same fall, further on");
  // MSG_MOVE_FALL_LAND and MSG_MOVE_JUMP before the next drawn frame: the flags end as they were, the count does not.
  state.move(5n, { flags: F.forward, position: at });
  state.move(5n, { flags: F.forward | F.falling, position: at, jump });
  assert.equal(state.objects.get(5n).takeoffs, 2);
});

test("06.11 (6.42): a landing and the next jump in one drawn frame still start the jump anew", withData, () => {
  const air = (takeoffs, extra = {}) => pose({ movementFlags: F.falling | F.forward, fallJumped: true, takeoffs, ...extra });
  assert.equal(poseTransition(air(1), air(1)), undefined, "the same jump");
  assert.equal(airborneChanged(air(1), air(1)), false);
  assert.equal(poseTransition(air(1), air(2)), A.JumpStart, "the ground came between: the new jump's start");
  assert.equal(airborneChanged(air(1), air(2)), true, "and the landing clip under it is cut");
  assert.equal(poseTransition(air(1, { movementFlags: F.falling | F.fallingFar }), air(2)), A.JumpStart, "after a far one too");
  assert.equal(poseTransition(air(1), air(2, { fallJumped: false })), undefined, "a walk-off has no start");
  assert.equal(poseTransition(air(undefined), air(2)), undefined, "a count not known before says nothing");
  assert.equal(mountPoseTransition(air(1), air(2)), A.JumpStart, "the horse under a rider too");
  assert.equal(poseTransition(air(1), pose({ movementFlags: F.forward, takeoffs: 2 })), A.JumpLandRun, "a landing seen is a landing");
});

test("PendingTransition: an edge waits for its clip while the pose holds, and no longer", () => {
  const kneel = { standState: 8, moving: false };
  const none = () => false;
  const claimed = (id) => id === 114;
  let choice = settleTransition(114, undefined, kneel, 1_000, none, claimed);
  assert.equal(choice.play, undefined);
  assert.deepEqual(choice.pending, { animation: 114, until: 1_000 + TRANSITION_SIDECAR_WAIT, standState: 8, moving: false });
  choice = settleTransition(undefined, choice.pending, kneel, 1_200, none, claimed);
  assert.equal(choice.play, undefined);
  assert.ok(choice.pending, "still waiting");
  const pending = choice.pending;
  assert.deepEqual(settleTransition(undefined, pending, kneel, 1_400, () => true, claimed), { play: 114, pending: undefined }, "built: plays");
  assert.deepEqual(settleTransition(undefined, pending, { standState: 0, moving: false }, 1_400, () => true, claimed),
    { play: undefined, pending: undefined }, "stood up meanwhile: dropped");
  assert.deepEqual(settleTransition(undefined, pending, { standState: 8, moving: true }, 1_400, () => true, claimed),
    { play: undefined, pending: undefined }, "walked off: dropped");
  assert.deepEqual(settleTransition(undefined, pending, kneel, 1_000 + TRANSITION_SIDECAR_WAIT, () => true, claimed),
    { play: undefined, pending: undefined }, "too late");
  assert.deepEqual(settleTransition(114, undefined, kneel, 0, () => true, claimed), { play: 114, pending: undefined }, "built at once");
  assert.deepEqual(settleTransition(115, undefined, kneel, 0, none, claimed), { play: undefined, pending: undefined }, "not claimed: nothing to wait for");
});

test("a stunned rider is stunned on the upper body: Stun is on 0x71d800's list and a mount is no standing base", withData, () => {
  assert.equal(animationPlaysOnUpperBody(A.Stun), true);
  const rider = pose({ mounted: true });
  assert.equal(isBaseIdle(rider), false);
  assert.equal(unitActionDisplay("state", true, isBaseIdle(rider)), "upper");
});

// 13.09 (pins9): the cut is a function of its own (PoseTransitionCut.ts), checked by what it answers.
test("a running transition gives way when the unit starts or stops moving, or leaves or reaches the ground", () => {
  const standing = pose();
  const running = pose({ movementFlags: F.forward });
  const air = pose({ movementFlags: F.falling | F.forward, fallJumped: true });
  assert.equal(poseTransitionGivesWay(undefined, standing, running), false, "no transition runs: nothing to cut");
  assert.equal(poseTransitionGivesWay(false, standing, standing), false, "begun standing, still standing");
  assert.equal(poseTransitionGivesWay(false, standing, running), true, "begun standing, now running (0x0073ee14)");
  assert.equal(poseTransitionGivesWay(true, running, standing), true, "begun running, now stopped: JumpLandRun stops");
  assert.equal(poseTransitionGivesWay(true, running, running), false, "begun running, still running");
  assert.equal(poseTransitionGivesWay(true, running, air), true, "6.35: left the ground with the same movement");
  assert.equal(poseTransitionGivesWay(true, air, pose({ movementFlags: F.forward, fallJumped: true })), true,
    "6.35: reached the ground");
});

test("the renderer: a movement change ends a transition; an edge waits for its clip", async () => {
  // What stays pinned is the wiring inside the two members (no output shows it without a whole renderer).
  // 13.09 (09.12, lane units): by `rendererMember`, local initializer, guard terms and assigned values.
  const animate = await rendererMember("#animateUnit");
  assert.equal(initializerOf(animate, "transitionCut"), "poseTransitionGivesWay(unit.transitionMoving, unit.pose, pose)");
  assert.ok(ifConditions(animate).some((terms) => terms.some((term) => /^deathTransition \|\| unit\.overlayPreservesLocomotion === true \|\| transitionCut\b/.test(term))),
    "a death, a locomotion-preserving overlay or a movement change ends the transition");
  assertGuard(animate, "pose.fallJumped = object.fallJumped", ["object.fallJumped !== undefined"], "a remote fall's jump");
  assert.equal(assignedExpression(animate, "pose.airborneBase"), "isJumpAnimation(unit.animationId) ? unit.animationId : null");
  const poseUnit = await rendererMember("#poseUnit");
  // 15.11 (6.43): `before` is unit.pose, with the stand state carried over when the pose gave way without the field moving.
  assert.deepEqual(callArguments(poseUnit, "settleTransition").slice(0, 2), ["poseTransition(before, pose)", "unit.pendingTransition"]);
  assert.match(poseUnit, /unit\.transitionMoving = moving\b/);
  assertOrder(poseUnit, ["unit.transitionMoving = undefined;", "#showUnitAction("], "a transition's state is cleared before the action shows");
});
