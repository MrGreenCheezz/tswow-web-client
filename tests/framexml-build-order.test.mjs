import assert from "node:assert/strict";
import test from "node:test";
import { FrameXmlBuildOrder } from "../dist/code/browser/ui/framexml_compat/FrameXmlBuildOrder.js";
import { FrameXmlPictureWarmup, frameXmlFramePictures } from "../dist/code/browser/ui/framexml_compat/FrameXmlPictureWarmup.js";
import { runFrameXmlIdleWork } from "../dist/code/browser/framexml/runtime/FrameXmlIdleWork.js";

// 12.25: the three small pieces the deferring renderer stands on.

/** A host element as `FrameXmlBuildOrder.place` reads one. */
function host() {
  const node = {
    children: [],
    get lastElementChild() { return node.children[node.children.length - 1] ?? null; },
    append(child) { detach(child); child.parent = node; node.children.push(child); },
    insertBefore(child, before) {
      detach(child);
      child.parent = node;
      node.children.splice(node.children.indexOf(before), 0, child);
    },
  };
  return node;
}
function detach(child) {
  const at = child.parent?.children.indexOf(child) ?? -1;
  if (at >= 0) child.parent.children.splice(at, 1);
}
function element(name) {
  const node = {
    name, parent: undefined,
    get previousElementSibling() {
      const siblings = node.parent?.children ?? [];
      return siblings[siblings.indexOf(node) - 1] ?? null;
    },
  };
  return node;
}
const names = (node) => node.children.map((child) => child.name);

test("an element built late goes where its frame was first met", () => {
  const order = new FrameXmlBuildOrder();
  const parent = { name: "parent" };
  const frames = ["a", "b", "c", "d", "e"].map((name) => ({ name, parent }));
  // One walk meets all five; only b and d are built in it.
  const met = frames.map((frame) => order.see(frame));
  assert.deepEqual(met, [1, 2, 3, 4, 5]);
  const box = host();
  order.place(box, element("b"), met[1]);
  order.place(box, element("d"), met[3]);
  assert.deepEqual(names(box), ["b", "d"]);
  // Built later, in any order, each sits where the walk met it.
  order.place(box, element("e"), order.see(frames[4]));
  order.place(box, element("a"), order.see(frames[0]));
  order.place(box, element("c"), order.see(frames[2]));
  assert.deepEqual(names(box), ["a", "b", "c", "d", "e"]);
  assert.equal(order.see(frames[2]), 3, "meeting a frame again does not move it");
});

test("a frame under another parent is met anew, and a moved element goes last", () => {
  const order = new FrameXmlBuildOrder();
  const first = { name: "first" };
  const second = { name: "second" };
  const a = { name: "a", parent: first };
  const b = { name: "b", parent: second };
  const c = { name: "c", parent: second };
  assert.deepEqual([order.see(a), order.see(b), order.see(c)], [1, 2, 3]);
  // Lua moves `a` under the second parent: a walk meets it there after the frames that were there.
  a.parent = second;
  assert.equal(order.see(a), 4);
  const box = host();
  order.place(box, element("a"), order.see(a));
  order.place(box, element("c"), order.see(c));
  order.place(box, element("b"), order.see(b));
  assert.deepEqual(names(box), ["b", "c", "a"]);
  // A built element that changes host (a strata layer made or dropped) is appended, as it always was.
  const moving = box.children[0];
  order.place(box, moving, order.moved(b));
  assert.deepEqual(names(box), ["c", "a", "b"]);
});

test("nodes the order did not place are stepped over, and a host without the reads gets an append", () => {
  const order = new FrameXmlBuildOrder();
  const parent = { name: "parent" };
  const early = { name: "early", parent };
  const late = { name: "late", parent };
  order.see(early);
  order.see(late);
  const box = host();
  box.append(element("private-first"));
  order.place(box, element("late"), order.see(late));
  box.append(element("private-last"));
  order.place(box, element("early"), order.see(early));
  assert.deepEqual(names(box), ["private-first", "early", "late", "private-last"]);

  const plain = { children: [], append(child) { plain.children.push(child); } };
  order.place(plain, element("late"), order.see(late));
  order.place(plain, element("early"), order.see(early));
  assert.deepEqual(names(plain), ["late", "early"]);
});

/** A texture source that counts what is held. */
function counting() {
  const held = new Map();
  const edges = new Map();
  const change = (map, path, by) => {
    const next = (map.get(path) ?? 0) + by;
    assert.ok(next >= 0, `released more than taken: ${path}`);
    if (next === 0) map.delete(path);
    else map.set(path, next);
  };
  return {
    held, edges,
    acquire(path) { change(held, path, 1); return undefined; },
    peek() { return undefined; },
    release(path) { change(held, path, -1); },
    acquireEdge(path) { change(edges, path, 1); return undefined; },
    peekEdge() { return undefined; },
    releaseEdge(path) { change(edges, path, -1); },
  };
}

const frame = (type, extra = {}) => ({ type, texture: "", statusBar: { texture: "" }, backdrop: undefined, attributes: {}, ...extra });

test("a frame's pictures are its texture, its bar fill, and its backdrop's two files", () => {
  assert.deepEqual(frameXmlFramePictures(frame("Frame")), { pictures: [], edge: undefined });
  assert.equal(frameXmlFramePictures(frame("Texture", { texture: " Interface\\Icons\\A " })).pictures.length, 1);
  assert.deepEqual(frameXmlFramePictures(frame("Texture", { texture: "   " })).pictures, [], "a colour texture names no file");
  assert.deepEqual(frameXmlFramePictures(frame("Frame", { texture: "Interface\\Icons\\A" })).pictures, [], "only a Texture binds its texture");
  assert.equal(frameXmlFramePictures(frame("StatusBar", { statusBar: { texture: "Interface\\Bar" } })).pictures.length, 1);
  const backed = frameXmlFramePictures(frame("Frame", { backdrop: { bgFile: "Interface\\Bg", edgeFile: "Interface\\Edge" } }));
  assert.equal(backed.pictures.length, 1);
  assert.ok(backed.edge);
  assert.notEqual(backed.edge, backed.pictures[0]);
});

test("pictures taken ahead are held once per frame and given back when the frame is built", () => {
  const source = counting();
  const warmup = new FrameXmlPictureWarmup(source);
  const icon = frame("Texture", { texture: "Interface\\Icons\\A" });
  const twin = frame("Texture", { texture: "Interface\\Icons\\A" });
  const panel = frame("Frame", { backdrop: { bgFile: "Interface\\Bg", edgeFile: "Interface\\Edge" } });
  const empty = frame("Frame");
  for (const each of [icon, twin, panel, empty, icon, panel]) warmup.warm(each);
  assert.equal(warmup.size, 3, "a frame with no picture holds nothing");
  assert.deepEqual([...source.held.values()].sort(), [1, 2], "two frames share one file; asking twice takes once");
  assert.deepEqual([...source.edges.values()], [1]);

  // Lua gives the frame another file before it is built: what was taken is what goes back.
  icon.texture = "Interface\\Icons\\B";
  warmup.release(icon);
  assert.deepEqual([...source.held.values()].sort(), [1, 1]);
  warmup.release(icon);
  assert.deepEqual([...source.held.values()].sort(), [1, 1], "giving back twice gives back once");
  warmup.clear();
  assert.equal(source.held.size, 0);
  assert.equal(source.edges.size, 0);
  assert.equal(warmup.size, 0);
});

/** A page whose idle callbacks and timers are run by hand. */
function idleHost(idle) {
  const queue = [];
  const page = {
    queue,
    setTimeout(callback) { const entry = { callback, kind: "timer" }; queue.push(entry); return entry; },
    clearTimeout(entry) { const at = queue.indexOf(entry); if (at >= 0) queue.splice(at, 1); },
  };
  if (idle) {
    page.requestIdleCallback = (callback, options) => { const entry = { callback, kind: "idle", options }; queue.push(entry); return queue.length; };
    page.cancelIdleCallback = () => { queue.length = 0; };
  }
  return page;
}

test("idle work runs a slice at a time until the step says it is done", () => {
  const page = idleHost(true);
  let left = 10;
  let slices = 0;
  let spent = 0;
  runFrameXmlIdleWork(page, (hasTime) => {
    slices += 1;
    while (left > 0) {
      left -= 1;
      spent += 1;
      if (!hasTime()) return false;
    }
    return true;
  });
  assert.equal(slices, 0, "nothing runs in the caller's turn");
  assert.equal(page.queue[0].options.timeout > 0, true, "a page that is never idle still gets a slice");
  // Each idle period is 4 ms and a unit takes 1 ms: the slice ends when 1 ms is left, after three units.
  while (page.queue.length > 0) {
    spent = 0;
    page.queue.shift().callback({ timeRemaining: () => 4 - spent });
  }
  assert.equal(left, 0);
  assert.equal(slices, 4, "three units a slice, ten units");
});

test("a page with no idle time still advances, and stopping ends the work", () => {
  const page = idleHost(true);
  let clock = 0;
  let units = 0;
  const stop = runFrameXmlIdleWork(page, (hasTime) => {
    do { units += 1; clock += 1; } while (hasTime());
    return false;
  }, () => clock);
  page.queue.shift().callback({ timeRemaining: () => 0 });
  assert.equal(units, 2, "a timed-out callback is given a short slice of its own");
  assert.equal(page.queue.length, 1, "and asks for the next one");
  stop();
  assert.equal(page.queue.length, 0);

  const timers = idleHost(false);
  let done = 0;
  const stopTimers = runFrameXmlIdleWork(timers, () => { done += 1; return done >= 2; }, () => 0);
  assert.equal(timers.queue[0].kind, "timer", "without idle callbacks a timer drives it");
  timers.queue.shift().callback();
  timers.queue.shift().callback();
  assert.equal(done, 2);
  assert.equal(timers.queue.length, 0, "done: nothing more is asked for");
  stopTimers();

  // A host with no idle callbacks and no timers (a Node test's bare window): the work is not started.
  let ran = 0;
  const stopBare = runFrameXmlIdleWork({}, () => { ran += 1; return true; });
  stopBare();
  assert.equal(ran, 0);
});
