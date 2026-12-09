// 12.19 (09.12): the interface load's checkpoint (src/browser/glue/GlueLoadScheduler.ts). It gives the thread back
// after its budget of work, once for any number of callers, through scheduler.yield() or a message port rather than a
// clamped setTimeout(0); the budget may be a function asked at every checkpoint.
import assert from "node:assert/strict";
import test from "node:test";
import { GlueLoadScheduler, yieldToBrowserTask } from "../dist/code/browser/glue/GlueLoadScheduler.js";

/** A fake clock and a yield that only counts. */
function fakeLoad(milliseconds) {
  const state = { now: 0, yields: 0 };
  const scheduler = new GlueLoadScheduler({
    now: () => state.now,
    yieldTask: async () => { state.yields += 1; },
    ...(milliseconds === undefined ? {} : { milliseconds }),
  });
  /** `steps` checkpoints, one fake millisecond of work before each; awaits whatever a checkpoint returns. */
  state.run = async (steps) => {
    for (let step = 0; step < steps; step += 1) {
      state.now += 1;
      const pending = scheduler.checkpoint();
      if (pending) await pending;
    }
  };
  state.scheduler = scheduler;
  return state;
}

/** Runs `body` with `globalThis[name]` replaced (or removed when `value` is undefined), then restores it. */
async function withGlobal(name, value, body) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, name);
  if (value === undefined) delete globalThis[name];
  else Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  try {
    return await body();
  } finally {
    if (saved) Object.defineProperty(globalThis, name, saved);
    else delete globalThis[name];
  }
}

test("the checkpoint does not yield before its budget and yields once after it", async () => {
  for (const milliseconds of [undefined, 8]) { // the default budget is 8 ms
    const load = fakeLoad(milliseconds);
    load.now = 7;
    assert.equal(load.scheduler.checkpoint(), undefined, "7 ms of work: no yield");
    assert.equal(load.yields, 0);
    load.now = 8;
    const pending = load.scheduler.checkpoint();
    assert.ok(pending instanceof Promise, "8 ms of work: a yield");
    await pending;
    assert.equal(load.yields, 1);
    load.now = 15;
    assert.equal(load.scheduler.checkpoint(), undefined, "the budget counts again from the end of the yield");
    assert.equal(load.yields, 1);
  }
});

test("a budget function is asked at every checkpoint: a longer budget, fewer yields over the same clock", async () => {
  let budget = 8;
  let asked = 0;
  const load = fakeLoad(() => { asked += 1; return budget; });
  await load.run(64);
  assert.equal(load.yields, 8, "8 ms turns over 64 ms");
  assert.equal(asked, 64, "asked at each of the 64 checkpoints");
  budget = 32;
  await load.run(64);
  assert.equal(load.yields - 8, 2, "32 ms turns over the next 64 ms");
  assert.equal(asked, 128);
});

test("concurrent checkpoints share one pending yield", async () => {
  let release;
  let yields = 0;
  let now = 0;
  const scheduler = new GlueLoadScheduler({
    now: () => now,
    yieldTask: () => { yields += 1; return new Promise((resolve) => { release = resolve; }); },
  });
  now = 9;
  const first = scheduler.checkpoint();
  const second = scheduler.checkpoint();
  now = 40;
  const third = scheduler.checkpoint();
  assert.ok(first instanceof Promise);
  assert.equal(second, first, "a second caller waits on the same yield");
  assert.equal(third, first, "even past another budget while the yield is pending");
  assert.equal(yields, 1);
  release();
  await first;
  assert.equal(scheduler.checkpoint(), undefined, "the yield is over: the clock starts again at its end");
  assert.equal(yields, 1);
});

test("yieldToBrowserTask takes scheduler.yield() when the global has one; it is the scheduler's default yield", async () => {
  let calls = 0;
  const yielded = Promise.resolve();
  const scheduler = { yield: () => { calls += 1; return yielded; } };
  await withGlobal("scheduler", scheduler, async () => {
    assert.equal(yieldToBrowserTask(), yielded, "the browser's own yield, as it is");
    assert.equal(calls, 1);
    let now = 0;
    const load = new GlueLoadScheduler({ now: () => now });
    now = 8;
    await load.checkpoint();
    assert.equal(calls, 2, "a scheduler without a yieldTask gives the thread back through yieldToBrowserTask");
  });
});

test("without scheduler.yield, yieldToBrowserTask resolves through a message port and leaves nothing holding the process", async () => {
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  await withGlobal("scheduler", undefined, async () => {
    const NativeChannel = globalThis.MessageChannel;
    let channels = 0;
    class CountedChannel extends NativeChannel {
      constructor() { super(); channels += 1; }
    }
    const timers = [];
    const nativeTimeout = globalThis.setTimeout;
    await withGlobal("MessageChannel", CountedChannel, async () => {
      await settle();
      const before = process.getActiveResourcesInfo().filter((name) => name !== "Immediate").sort();
      globalThis.setTimeout = (...args) => { timers.push(args[1]); return nativeTimeout(...args); };
      try {
        await yieldToBrowserTask();
      } finally {
        globalThis.setTimeout = nativeTimeout;
      }
      // A closed port leaves the loop's list a couple of turns after close(); an open one never does.
      const holding = () => process.getActiveResourcesInfo().filter((name) => name !== "Immediate").sort();
      for (let turn = 0; turn < 20 && holding().length !== before.length; turn += 1) await settle();
      const after = holding();
      assert.equal(channels, 1, "one message channel");
      assert.deepEqual(timers, [], "no timer");
      assert.deepEqual(after, before, "the port is closed once its message arrived");
    });
  });
});

test("with neither scheduler.yield nor MessageChannel, yieldToBrowserTask falls back to setTimeout(0)", async () => {
  await withGlobal("scheduler", undefined, () => withGlobal("MessageChannel", undefined, async () => {
    const timers = [];
    const nativeTimeout = globalThis.setTimeout;
    globalThis.setTimeout = (...args) => { timers.push(args[1]); return nativeTimeout(...args); };
    try {
      await yieldToBrowserTask();
    } finally {
      globalThis.setTimeout = nativeTimeout;
    }
    assert.deepEqual(timers, [0]);
  }));
});
