import assert from "node:assert/strict";
import test from "node:test";
import { allCallArguments, familyFunction, guardOf } from "./source-pins.mjs";

// DEC-review 3.11 (04.10): the ordinary camera — no FlipCameraYaw, no view key — is what it was before DEC-B. The
// baseline was Controls.ts and CameraRig.ts themselves with every `DEC-B 3.11` hook taken back to the line that
// stood there; since 13.09 (09.12) the hooks are pinned by their terms and shown to read the old values without a
// flip, and the real Controls runs one scripted session per no-flip form — the right button's turn, its steering drag and release, the left button's look,
// the follow while running, the two-button run, the wheel, the Lua TurnOrAction button — and every camera number,
// the character's facing and every movement packet are compared exactly (Object.is). Loop.ts's hook is the idle
// `cameraViews.frame`, which must write nothing on the rig, and `cameraViews.gliding`, false without a switch.
// Harness: the fake DOM of camera-flip-steer.test.mjs; Controls, Movement, Settings are real.

class FakeNode {
  constructor(tag = "div") {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.dataset = {};
    this.style = { setProperty() {}, removeProperty() {} };
    this.attributes = new Map();
    this.listeners = new Map();
    this.hidden = true;
    this.value = "";
    this.className = "";
    this.textContent = "";
    const classes = new Set();
    this.classList = {
      add: (...names) => { names.forEach((name) => classes.add(name)); },
      remove: (...names) => { names.forEach((name) => classes.delete(name)); },
      contains: (name) => classes.has(name),
      toggle: (name, force) => {
        const add = force === undefined ? !classes.has(name) : force;
        if (add) classes.add(name); else classes.delete(name);
        return add;
      },
    };
  }
  append(...children) { for (const child of children) { child.parentElement = this; this.children.push(child); } }
  prepend(...children) { this.append(...children); }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  remove() {}
  addEventListener(name, handler) { this.listeners.set(name, [...(this.listeners.get(name) ?? []), handler]); }
  removeEventListener() {}
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  querySelector(selector) { return selector === 'button[type="submit"]' ? new FakeNode("button") : null; }
  querySelectorAll() { return []; }
  contains(target) { return this === target || this.children.some((child) => child.contains?.(target)); }
  getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0 }; }
  getContext() { return {}; }
  focus() { document.activeElement = this; }
  blur() { if (document.activeElement === this) document.activeElement = null; }
  setPointerCapture() {}
}
class FakeInput extends FakeNode { constructor() { super("input"); } }
globalThis.HTMLInputElement = FakeInput;
globalThis.HTMLSelectElement = class extends FakeNode {};
globalThis.HTMLTextAreaElement = class extends FakeNode {};
globalThis.HTMLButtonElement = class extends FakeNode {};
globalThis.HTMLElement = FakeNode;
const elements = new Map();
const documentListeners = new Map();
globalThis.document = {
  activeElement: null,
  pointerLockElement: null,
  head: new FakeNode("head"),
  body: new FakeNode("body"),
  documentElement: new FakeNode("html"),
  createElement(tag) { return tag === "input" ? new FakeInput() : new FakeNode(tag); },
  createElementNS(_namespace, tag) { return this.createElement(tag); },
  createTextNode(text) { return { textContent: text }; },
  getElementById(id) {
    if (!elements.has(id)) {
      const element = id === "chat-input" ? new FakeInput() : new FakeNode();
      element.id = id;
      elements.set(id, element);
    }
    return elements.get(id);
  },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener(name, handler) { documentListeners.set(name, [...(documentListeners.get(name) ?? []), handler]); },
  exitPointerLock() { this.pointerLockElement = null; },
};
const windowListeners = new Map();
globalThis.window = {
  innerWidth: 1024, innerHeight: 768, devicePixelRatio: 1,
  location: { protocol: "http:", hostname: "localhost" },
  addEventListener(name, handler) { windowListeners.set(name, [...(windowListeners.get(name) ?? []), handler]); },
  removeEventListener() {},
  fire(name, event) { for (const handler of windowListeners.get(name) ?? []) handler(event); },
};
globalThis.location = window.location;
globalThis.localStorage = { getItem() { return null; }, setItem() {} };
globalThis.MutationObserver = class { observe() {} disconnect() {} };

// One clock for both runs: the facing throttle and every timer read it.
const clock = { now: 1000 };
const realNow = performance.now;
performance.now = () => clock.now;
test.after(() => { performance.now = realNow; });

const { game } = await import("../dist/code/browser/game/Context.js");
const { usePanelHost } = await import("../dist/code/browser/ui/Widgets.js");
const dom = await import("../dist/code/browser/ui/Dom.js");
const movement = await import("../dist/code/browser/input/Movement.js");
const commands = await import("../dist/code/browser/input/MovementCommands.js");
// 3.11: the real CameraRig module was read only by the follow arithmetic test, gone with advanceCameraFollow.
const { CameraViews, cameraViews, cameraYawOffFlip } = await import("../dist/code/browser/game/CameraViews.js"); // 3.11: cameraViews
const { CAMERA_DEFAULT_DISTANCE, CAMERA_DEFAULT_PITCH } = await import("../dist/code/browser/ui/SimpleScene.js");
const { OPCODES } = await import("../dist/code/generated/opcodes.js");
usePanelHost({ viewport: document.body, attach() {} });

// ---- the DEC-B 3.11 hooks of Controls.ts --------------------------------------------------------------------
// 13.09 (09.12, second wave, lane input): the baseline was Controls.ts and CameraRig.ts recompiled with each hook's
// exact lines (comments included) replaced by what stood there at git HEAD d25bc8f, so any edit next to a hook broke
// the file. What it proved is shown now in three parts: each hook is the old expression with `cameraYawOffFlip(rig)`
// for `rig.yaw` and `rig.flipYaw ?? 0` for `0` (pinned below by the `controls` part's functions); both are exactly
// the old values without a flip (the rule test below); and the real session runs the same, number for number,
// whether the flip is absent, undefined or 0 (the session test). CameraRig.ts's hook was the optional `flipYaw` field
// alone, a type the typecheck holds.

/** The press that turns the character to the camera (syncButtons, holdButton): its guard, its turn and its home. */
function assertTurnHook(source, name) {
  const terms = guardOf(source, "game.camera.yaw = game.camera.flipYaw ?? 0");
  for (const term of ["cameraYawOffFlip(game.camera) !== 0", "turnCharacterBy(cameraYawOffFlip(game.camera))"]) {
    assert.ok(terms.includes(term), `${name}: turns by the yaw off the flip, then the camera comes home to the flip (${term})`);
  }
}


// ---- the fake world and the session ----------------------------------------------------------------------------

const canvas = dom.worldCanvas;
canvas.requestPointerLock = () => { document.pointerLockElement = canvas; };
const fireCanvas = (name, event) => { for (const handler of canvas.listeners.get(name) ?? []) handler(event); };
const pointer = (name, buttons, movementX = 0, movementY = 0) => fireCanvas(name, {
  pointerId: 1, clientX: 40, clientY: 40, movementX, movementY, button: buttons & 2 ? 2 : 0, buttons, preventDefault() {},
});
const key = (type, code) => window.fire(type, {
  code, target: document.body, defaultPrevented: false, repeat: false,
  ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, preventDefault() {},
});
const wheel = (deltaY) => fireCanvas("wheel", { deltaY, deltaMode: 0, preventDefault() {} });

function worldWithMover(sent) {
  const mover = { guid: 1n, typeId: 4, position: { x: 0, y: 0, z: 0, orientation: 0.25 }, fields: new Map() };
  return {
    mover, mapId: 0, movementReady: true,
    state: { selfGuid: 1n, objects: new Map([[1n, mover]]) },
    movementState: {
      rooted: false, waterWalking: false, featherFall: false, hovering: false,
      canFly: false, gravityDisabled: false, collisionHeight: 0,
    },
    speeds: new Map(), targetGuid: undefined, chatLog: [],
    sendMovement: (opcode, flags, position) => {
      sent.push([opcode, flags, position?.x, position?.y, position?.z, position?.orientation]);
      mover.position = { ...mover.position };
    },
    selectTarget() {}, aurasFor: () => [], displayName: () => "", closeLoot() {},
  };
}

/** The scripted session with one Controls module: every camera number, the facing and the packets after each step. */
function session(controls, flip, start) {
  clock.now = start;
  const sent = [];
  const world = worldWithMover(sent);
  movement.forgetMovementState();
  game.world = world;
  game.worldLoading = false;
  const camera = game.camera;
  Object.assign(camera, { yaw: 0, pitch: CAMERA_DEFAULT_PITCH, distance: CAMERA_DEFAULT_DISTANCE });
  if (flip === "absent") delete camera.flipYaw;
  else camera.flipYaw = flip;
  // 3.11: one camera for the session's views (a new world object is a new camera), and the follow's word taken as it
  // stands, with no subject (nothing glides), so each session starts from the same edge.
  const viewWorld = {};
  cameraViews.frame(camera, clock.now, viewWorld, undefined);
  controls.advanceCameraAutoFollow(clock.now, undefined);
  const steps = [];
  const snap = (step) => {
    steps.push([step, camera.yaw, camera.pitch, camera.distance, world.mover.position.orientation, sent.length, ...sent.flat()]);
    sent.length = 0;
  };
  const tick = (ms) => { clock.now += ms; };
  try {
    // The right button with the camera looked aside: the character turns to it, the camera comes behind.
    camera.yaw = 0.7;
    pointer("pointerdown", 2);
    snap("right down");
    for (let move = 0; move < 3; move += 1) {
      tick(120);
      pointer("pointermove", 2, 12, -5);
      snap(`steer ${move}`);
    }
    tick(50);
    pointer("pointerup", 0);
    snap("right up");
    // The left button looks around alone.
    pointer("pointerdown", 1);
    tick(16);
    pointer("pointermove", 1, -20, 4);
    pointer("pointermove", 1, -35, 2);
    pointer("pointerup", 0);
    snap("left look");
    // Running with the camera aside: the follow brings it home at cameraYawSmoothSpeed (style 4 by default).
    key("keydown", "KeyW");
    for (let frame = 0; frame < 8; frame += 1) {
      tick(16);
      // 3.11: the follow on the input word's edges, then the views' glide (Loop.ts), was `advanceCameraAutoFollow(0.016)`.
      controls.advanceCameraAutoFollow(clock.now, world.mover);
      cameraViews.frame(camera, clock.now, viewWorld, undefined);
      snap(`follow ${frame}`);
    }
    key("keyup", "KeyW");
    snap("stop");
    // Behind the back, both buttons: the two-button run and its steering.
    camera.yaw = -2.9;
    tick(300);
    pointer("pointerdown", 3);
    tick(16);
    pointer("pointermove", 3, 30, 0);
    tick(300);
    pointer("pointerup", 0);
    snap("mouse run");
    // The follow standing still: style 4 waits for movement.
    camera.yaw = 0.4;
    controls.advanceCameraAutoFollow(clock.now, world.mover); // 3.11: was `(0.016)`
    cameraViews.frame(camera, clock.now, viewWorld, undefined); // 3.11
    snap("follow still");
    // The wheel, in and out, to first person and back.
    wheel(300);
    wheel(-120);
    for (let notch = 0; notch < 12; notch += 1) wheel(-400);
    snap("wheel in");
    wheel(200);
    snap("wheel out");
    // TurnOrAction from Lua (MovementCommands): the right button's turn without a button.
    camera.yaw = 1.1;
    tick(300);
    commands.movementCommandInput().button(commands.TURN_OR_ACTION, true);
    snap("lua right down");
    tick(300);
    commands.movementCommandInput().button(commands.TURN_OR_ACTION, false);
    snap("lua right up");
    // A press with the camera already behind turns nothing on the press; the drag then steers.
    camera.yaw = 0;
    tick(300);
    pointer("pointerdown", 2);
    snap("right down behind");
    pointer("pointermove", 2, -9, 3);
    tick(300);
    pointer("pointerup", 0);
    snap("steer from behind");
  } finally {
    pointer("pointerup", 0);
    key("keyup", "KeyW");
    controls.clearHeldKeys();
    movement.forgetMovementState();
    game.world = undefined;
    delete camera.flipYaw;
  }
  return steps;
}

/** Each session starts a long while after the last one: Movement's facing throttle remembers the last send. */
let sessionStart = 0;
const nextStart = () => (sessionStart += 1_000_000);

/** Wires one Controls copy on fresh listener maps and runs the session for each flip state. */
function runAll(controls) {
  canvas.listeners = new Map();
  windowListeners.clear();
  documentListeners.clear();
  controls.wireControls();
  return {
    absent: session(controls, "absent", nextStart()),
    undefined: session(controls, undefined, nextStart()),
    zero: session(controls, 0, nextStart()),
  };
}

test("without a flip the DEC-B hooks read exactly the old values", () => {
  const yaws = [0, -0, 0.7, -2.9, Math.PI, -Math.PI, 1e-12, 123.456, Number.NaN];
  for (const yaw of yaws) {
    for (const rig of [{ yaw }, { yaw, flipYaw: undefined }, { yaw, flipYaw: 0 }]) {
      assert.ok(Object.is(cameraYawOffFlip(rig), yaw), `cameraYawOffFlip is the yaw itself (${yaw}, flip ${rig.flipYaw})`);
      assert.ok(Object.is(rig.flipYaw ?? 0, 0), "and the home is 0");
    }
  }
  assert.notEqual(cameraYawOffFlip({ yaw: 0.7, flipYaw: Math.PI }), 0.7, "with a flip it is not");
});

test("the ordinary camera with the DEC-B hooks is exactly the camera before them", async () => {
  assertTurnHook(await familyFunction("controls", "syncButtons"), "syncButtons");
  assertTurnHook(await familyFunction("controls", "holdButton"), "holdButton");
  const wire = await familyFunction("controls", "wireMouse");
  const steer = allCallArguments(wire, "worldCanvas.addEventListener").find((args) => args[0] === "\"pointermove\"")[1];
  assert.deepEqual(guardOf(steer, "camera.yaw = camera.flipYaw ?? 0"), ["turnCharacterBy(-event.movementX * perPixel)"],
    "the steering drag brings the camera home to the flip (was 0)");
  // The real module, wired and run once per no-flip form: every number and packet the same.
  const controls = await import("../dist/code/browser/input/Controls.js");
  const after = runAll(controls);
  for (const flip of ["undefined", "zero"]) {
    assert.deepStrictEqual(after[flip], after.absent, `flipYaw ${flip}: every number and packet as with no flip at all`);
  }
  // The session did what it is meant to exercise.
  const steps = new Map(after.absent.map((row) => [row[0], row]));
  assert.ok(steps.get("right down")[5] > 0, "the right button sent the facing");
  assert.equal(steps.get("right down")[1], 0, "and brought the camera behind");
  assert.ok(steps.get("right up").includes(OPCODES.MSG_MOVE_SET_FACING), "the release reported the facing");
  assert.notEqual(steps.get("left look")[1], 0, "the left button looked aside");
  assert.equal(steps.get("follow 7")[1], 0, "the follow brought it home while running");
  assert.equal(steps.get("follow still")[1], 0.4, "and waits while standing (style 4)");
  assert.equal(steps.get("wheel in")[3], 0, "the wheel reached first person");
  assert.ok(steps.get("lua right down")[5] > 0, "TurnOrAction turned the character");
});

// 3.11: "the follow's arithmetic without a flip is the baseline's, bit for bit" compared CameraRig.advanceCameraFollow
// with its DEC-B-free copy; that function is gone (the follow is CameraFollow.ts, tests/camera-follow.test.mjs).

test("the loop's idle view frame writes nothing on the camera and never holds the follow back", () => {
  const writes = [];
  const camera = { yaw: 0.3, pitch: -0.4, distance: 21.31, view: 21.31, viewPitch: -0.4, zoom: 21.31 };
  const rig = new Proxy(camera, { set(target, name, value) { writes.push(name); target[name] = value; return true; } });
  const views = new CameraViews(null);
  const worldA = {};
  const worldB = {};
  for (let frame = 0; frame < 50; frame += 1) views.frame(rig, frame * 16, worldA, "Tester");
  views.frame(rig, 900, worldB, "Tester");
  views.frame(rig, 916, worldB, undefined);
  for (let frame = 0; frame < 50; frame += 1) views.frame(rig, 1000 + frame * 16, worldB, undefined);
  assert.deepEqual(writes, [], "no switch, no flip: the rig is not touched, a new world included");
  assert.equal(views.gliding, false, "and nothing glides"); // 3.11: was "so Loop.ts runs advanceCameraAutoFollow every frame, as before"
  assert.deepEqual([camera.yaw, camera.pitch, camera.distance], [0.3, -0.4, 21.31]);
});
