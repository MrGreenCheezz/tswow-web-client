// Owner, 09.12 ("Yes, hold it"): the curtain of a world entry waits for the stock interface, within a limit.
import assert from "node:assert/strict";
import test from "node:test";
import { game } from "../dist/code/browser/game/Context.js";
import {
  INTERFACE_WAIT_LIMIT_MS, INTERFACE_WAIT_STATUS, curtainVerdict, curtainVerdictStatus,
} from "../dist/code/browser/ui/LoadingInterfaceRule.js";
import {
  awaitEntryInterface, entryInterfaceSettled, entryInterfaceState, holdForGround, holdingForGround, loadingScreenVisible,
  resetLoadingScreen, showLoadingScreen, updateLoadingScreen, worldPhysicsReady,
} from "../dist/code/browser/ui/LoadingScreen.js";
import { assertGuard, assertOrder, callArguments, familyFunction, squeezed } from "./source-pins.mjs";

function node() {
  const attributes = new Map();
  return {
    hidden: false, textContent: "", children: [],
    append(...children) { this.children.push(...children); },
    setAttribute(name, value) { attributes.set(name, String(value)); },
    getAttribute(name) { return attributes.get(name) ?? null; },
    removeAttribute(name) { attributes.delete(name); },
    style: { setProperty() {}, getPropertyValue() { return ""; } },
  };
}

const panel = node();
globalThis.document = {
  getElementById(id) { return id === "world-panel" ? panel : undefined; },
  createElement() { return node(); },
};

/** The curtain's status line (stage: picture, caption, status, bar). */
function statusText() {
  return panel.children[0].children[0].children[2].textContent;
}

let groundReady = true;
function world() {
  const self = { position: { x: 0, y: 0, z: 25, orientation: 0 }, fields: new Map(), motion: undefined };
  return { mapId: 1, state: { selfGuid: 1n, objects: new Map([[1n, self]]) }, sendMovement() {} };
}
function setUp(ready = true) {
  groundReady = ready;
  game.world = world();
  game.terrain = { isReady: () => groundReady };
  game.collision = { refresh() {}, isReady: () => groundReady, isReadyUnderfoot: () => groundReady };
}
function tearDown() {
  resetLoadingScreen();
  game.world = undefined;
  game.terrain = undefined;
  game.collision = undefined;
  game.worldLoading = false;
}

/** Frames from `from`, one ms apart, until the curtain is down or `frames` ran; the time of the last frame. */
function drain(from, frames = 10) {
  let now = from;
  for (let frame = 0; frame < frames && loadingScreenVisible(); frame++) updateLoadingScreen(now = from + frame);
  return now;
}

/** Frames from `from` until the first one that waits for the interface alone; its time. */
function untilInterfaceWait(from) {
  for (let frame = 0; frame < 20; frame++) {
    updateLoadingScreen(from + frame);
    if (statusText() === "Загрузка интерфейса…") return from + frame;
  }
  assert.fail("the curtain never waited for the interface");
}

test("the rule: ground first, then the interface while it loads and the limit has not passed, else release", () => {
  assert.equal(curtainVerdict(false, "loading", 0), "ground", "ground not ready");
  assert.equal(curtainVerdict(false, "up", 0), "ground", "the interface does not lift a curtain whose ground is not ready");
  assert.equal(curtainVerdict(false, "loading", INTERFACE_WAIT_LIMIT_MS * 2), "ground");
  assert.equal(curtainVerdict(true, "loading", 0), "interface", "ground ready, interface loading");
  assert.equal(curtainVerdict(true, "loading", INTERFACE_WAIT_LIMIT_MS - 1), "interface");
  assert.equal(curtainVerdict(true, "up", 0), "release", "interface up");
  assert.equal(curtainVerdict(true, "failed", 0), "release", "interface failed: its notice is not covered");
  assert.equal(curtainVerdict(true, "loading", INTERFACE_WAIT_LIMIT_MS), "release", "the limit");
  assert.equal(curtainVerdict(true, "none", 0), "release", "nothing awaited: an entry whose interface was already up");
  assert.equal(INTERFACE_WAIT_LIMIT_MS, 20_000);
  assert.equal(curtainVerdictStatus("interface"), "Загрузка интерфейса…");
  assert.equal(INTERFACE_WAIT_STATUS, "Загрузка интерфейса…");
  assert.equal(curtainVerdictStatus("ground"), undefined);
  assert.equal(curtainVerdictStatus("release"), undefined);
});

test("an entry's curtain outlasts its ground and soak while the interface loads, and lifts when it is up", () => {
  setUp(false);
  const start = performance.now();
  showLoadingScreen("Hero");
  awaitEntryInterface();
  updateLoadingScreen(start);
  assert.equal(loadingScreenVisible(), true);
  assert.equal(statusText(), "Загрузка ландшафта…", "ground not ready: the ground's own text");
  groundReady = true;
  drain(start + 1, 20);
  assert.equal(loadingScreenVisible(), true, "ground and soak done, interface still loading");
  assert.equal(statusText(), "Загрузка интерфейса…");
  assert.equal(worldPhysicsReady(), true, "physics settles under the curtain, as in the soak");
  assert.equal(game.worldLoading, true, "movement stays gated while the curtain is up");
  entryInterfaceSettled("up");
  updateLoadingScreen(start + 100);
  assert.equal(loadingScreenVisible(), false, "released the frame the interface is up");
  assert.equal(game.worldLoading, false);
  tearDown();
});

test("a failed interface lifts the curtain off its notice", () => {
  setUp();
  const start = performance.now();
  showLoadingScreen("Hero");
  awaitEntryInterface();
  drain(start, 20);
  assert.equal(loadingScreenVisible(), true);
  entryInterfaceSettled("failed");
  updateLoadingScreen(start + 100);
  assert.equal(loadingScreenVisible(), false);
  entryInterfaceSettled("up");
  assert.equal(entryInterfaceState(), "failed", "a failure is not overwritten by a later settle");
  tearDown();
});

test("the limit lifts the curtain 20 s after its own conditions held, and later curtains do not wait again", () => {
  setUp();
  const start = performance.now();
  showLoadingScreen("Hero");
  awaitEntryInterface();
  const reached = untilInterfaceWait(start);
  updateLoadingScreen(reached + INTERFACE_WAIT_LIMIT_MS - 1);
  assert.equal(loadingScreenVisible(), true, "not before the limit");
  updateLoadingScreen(reached + INTERFACE_WAIT_LIMIT_MS);
  assert.equal(loadingScreenVisible(), false, "a mount that neither finishes nor fails does not trap the player");
  assert.equal(entryInterfaceState(), "none");
  // A worldport while that mount still runs: the curtain behaves as before the rule.
  showLoadingScreen("Hero");
  drain(reached + INTERFACE_WAIT_LIMIT_MS + 1, 10);
  assert.equal(loadingScreenVisible(), false, "a later curtain is released by its ground and soak alone");
  entryInterfaceSettled("up");
  assert.equal(entryInterfaceState(), "none", "a late mount revives nothing");
  tearDown();
});

test("with the interface already up a curtain lifts after its soak exactly as before", () => {
  setUp();
  const start = performance.now();
  showLoadingScreen("Hero");
  awaitEntryInterface();
  entryInterfaceSettled("up");
  let frames = 0;
  while (loadingScreenVisible() && frames < 10) updateLoadingScreen(start + frames++);
  assert.equal(frames, 4, "the first frame past the barrier and its three soak frames");
  // A worldport later in the session: the same four frames.
  showLoadingScreen("Hero");
  frames = 0;
  while (loadingScreenVisible() && frames < 10) updateLoadingScreen(start + 10 + frames++);
  assert.equal(frames, 4);
  // A hop onto streaming ground is never a curtain, whatever the interface does.
  awaitEntryInterface();
  holdForGround("Hero");
  updateLoadingScreen(start + 50);
  assert.equal(holdingForGround(), false, "the unseen hold lets go with its ground");
  tearDown();
});

test("a worldport while the interface loads waits again, with the limit counted from its own conditions", () => {
  setUp();
  const start = performance.now();
  showLoadingScreen("Hero");
  awaitEntryInterface();
  const first = untilInterfaceWait(start);
  showLoadingScreen("Hero", "", undefined);
  const second = untilInterfaceWait(first + 10_000);
  updateLoadingScreen(second + INTERFACE_WAIT_LIMIT_MS - 1000);
  assert.equal(loadingScreenVisible(), true, "the first curtain's start does not shorten the second's wait");
  entryInterfaceSettled("up");
  updateLoadingScreen(second + INTERFACE_WAIT_LIMIT_MS - 999);
  assert.equal(loadingScreenVisible(), false);
  tearDown();
});

test("leaving the world drops the entry's wait, so the next curtain does not inherit it", () => {
  setUp();
  const start = performance.now();
  showLoadingScreen("Hero");
  awaitEntryInterface();
  drain(start, 20);
  assert.equal(entryInterfaceState(), "loading");
  resetLoadingScreen();
  assert.equal(entryInterfaceState(), "none");
  showLoadingScreen("Hero");
  drain(start + 100, 10);
  assert.equal(loadingScreenVisible(), false, "released by its ground and soak alone");
  tearDown();
});

test("world entry awaits its interface after raising the curtain and settles it only for its own session", async () => {
  const entry = await familyFunction("enterWorld", "enterWorld");
  assertOrder(entry, ["resetLoadingScreen()", "showLoadingScreen(character.name", "awaitEntryInterface()",
    "new FrameXmlInterfaceController(", "void stockInterface.start()"],
  "the wait is said after the reset and the curtain, and before the mount starts");
  assertOrder(entry, ["void stockInterface.start()", ".then(", 'entryInterfaceSettled("up")'], "up once start settles");
  assertGuard(entry, 'entryInterfaceSettled("up")', ["entryLifecycle.isCurrent(generation)", "game.world === world"],
    "a retired entry's mount does not settle the next entry's wait");
  const [, , failure] = callArguments(entry, "new FrameXmlInterfaceController");
  assertOrder(squeezed(failure), ["!entryLifecycle.isCurrent(generation)", "return;", 'entryInterfaceSettled("failed")',
    "showGlueLoadFailure("], "a failure of this session lifts the curtain off its notice");
  const reset = await familyFunction("login", "resetWorldUi");
  assert.ok(reset.includes("resetLoadingScreen();"), "every route out of a world resets the curtain and its wait");
});
