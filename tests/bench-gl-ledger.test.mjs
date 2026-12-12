import assert from "node:assert/strict";
import test from "node:test";

// 11.12 (12.29): the bench's `--links` mode names what a long frame asked of the driver (GlLedger) and tells a
// program's first link from the link of one that was destroyed before (ProgramLife).

const { GlLedger, ProgramLife, glPayloadBytes } = await import("../dist/code/browser/bench/GlLedger.js");

test("the ledger counts the wrapped calls with their time and bytes, and starts again when taken", () => {
  let now = 0;
  const seen = [];
  const context = {
    texImage2D(...args) { now += 4; seen.push(["texImage2D", this === context, args.length]); },
    bufferData() { now += 1; return "kept"; },
    drawElements() { now += 0.5; },
    untouched() { now += 100; },
  };
  const ledger = new GlLedger(context, ["texImage2D", "bufferData", "drawElements", "absent"], () => now);
  context.texImage2D(0, 0, 0, 0, 0, new Uint8Array(64));
  context.texImage2D(0, 0, 0, { width: 4, height: 2 });
  assert.equal(context.bufferData(0, 256, 0), "kept");
  context.drawElements();
  context.untouched();
  assert.deepEqual(seen, [["texImage2D", true, 6], ["texImage2D", true, 4]]);
  assert.deepEqual(ledger.take(), {
    texImage2D: { n: 2, ms: 8, maxMs: 4, bytes: 64 + 32 },
    bufferData: { n: 1, ms: 1, maxMs: 1, bytes: 256 },
    drawElements: { n: 1, ms: 0.5, maxMs: 0.5, bytes: 0 },
  });
  assert.deepEqual(ledger.take(), {});
});

test("a call that throws is still counted", () => {
  let now = 0;
  const context = { linkProgram() { now += 7; throw new Error("lost"); } };
  const ledger = new GlLedger(context, ["linkProgram"], () => now);
  assert.throws(() => context.linkProgram(), /lost/);
  assert.deepEqual(ledger.take(), { linkProgram: { n: 1, ms: 7, maxMs: 7, bytes: 0 } });
});

test("the bytes of a call are its array, its image or the storage it asks for", () => {
  assert.equal(glPayloadBytes("bufferData", [0, 1024, 0]), 1024);
  assert.equal(glPayloadBytes("bufferData", [0, new Float32Array(8), 0]), 32);
  assert.equal(glPayloadBytes("bufferSubData", [0, 0, new ArrayBuffer(12)]), 12);
  // 12.12 (ENV-6): a part of a view — source offset and length in elements — is what is sent, not the view.
  assert.equal(glPayloadBytes("bufferSubData", [0, 0, new Float32Array(64)]), 256);
  assert.equal(glPayloadBytes("bufferSubData", [0, 0, new Float32Array(64), 0, 16]), 64);
  assert.equal(glPayloadBytes("bufferSubData", [0, 128, new Float32Array(64), 32, 8]), 32);
  assert.equal(glPayloadBytes("bufferSubData", [0, 0, new Float32Array(64), 48]), 64, "no length: to the view's end");
  assert.equal(glPayloadBytes("bufferSubData", [0, 0, new Float32Array(64), 48, 0]), 64, "length 0 means the same");
  assert.equal(glPayloadBytes("bufferSubData", [0, 0, new Float32Array(64), 60, 100]), 16, "never past the view");
  assert.equal(glPayloadBytes("bufferSubData", [0, 0, new DataView(new ArrayBuffer(40)), 8, 12]), 12);
  assert.equal(glPayloadBytes("bufferData", [0, new Uint16Array(100), 35048, 10, 20]), 40);
  assert.equal(glPayloadBytes("bufferData", [0, new Uint16Array(100), 35048]), 200, "the usage is not an offset");
  assert.equal(glPayloadBytes("texStorage2D", [0, 1, 0, 16, 8]), 16 * 8 * 4);
  assert.equal(glPayloadBytes("texStorage3D", [0, 1, 0, 4, 4, 3]), 4 * 4 * 3 * 4);
  assert.equal(glPayloadBytes("compressedTexImage2D", [0, 0, 0, 8, 8, 0, new Uint8Array(40)]), 40);
  assert.equal(glPayloadBytes("texSubImage2D", [0, 0, 0, 0, 0, 0, { width: 2, height: 2 }]), 16);
  assert.equal(glPayloadBytes("texImage2D", [0, 0, 0, 4, 4, 0, 0, 0, null]), 0);
  assert.equal(glPayloadBytes("drawElements", [0, 6, 0, new Uint8Array(6)]), 0);
});

test("a program linked after one with its key was destroyed is a relink", () => {
  const life = new ProgramLife();
  const a = { cacheKey: "basic,one" }, b = { cacheKey: "standard,two" };
  life.scan([a, b], 10);
  life.scan([a, b], 11);
  assert.deepEqual(life.take().map((event) => [event.atMs, event.kind]), [[10, "link"], [10, "link"]]);
  life.scan([a], 20);
  const again = { cacheKey: "standard,two" }, other = { cacheKey: "standard,three" };
  life.scan([a, again, other], 30);
  const events = life.take();
  assert.deepEqual(events.map((event) => [event.atMs, event.kind]), [[20, "destroy"], [30, "relink"], [30, "link"]]);
  assert.equal(events[0].key, events[1].key);
  assert.notEqual(events[1].key, events[2].key);
  assert.match(events[1].key, /^[0-9a-f]{8}:standard,two$/);
  assert.deepEqual(life.take(), []);
});

test("a swap inside one scan — one program gone, one come, the list as long as before — is seen", () => {
  const life = new ProgramLife();
  const a = { cacheKey: "a" }, b = { cacheKey: "b" };
  life.scan([a], 1);
  life.take();
  life.scan([b], 2);
  assert.deepEqual(life.take().map((event) => event.kind), ["destroy", "link"]);
  // What was destroyed before a report was taken stays known.
  life.scan([{ cacheKey: "a" }, b], 3);
  assert.deepEqual(life.take().map((event) => event.kind), ["relink"]);
});
