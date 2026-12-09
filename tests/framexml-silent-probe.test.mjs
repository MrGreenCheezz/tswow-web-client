// 12.19 (09.12): inside a span opened by beginFrameXmlProbeBatching (the world mount's gates) a window owner's silent
// probe runs its chunk as one mutation batch. Run bare, every change the chunk made was announced on its own and the
// renderer reconciled the page after each one. Outside a span, and for a probe that asks for it, nothing changed.
import assert from "node:assert/strict";
import test, { after } from "node:test";

const { GlueLuaVm } = await import("../dist/code/browser/glue/GlueLua.js");
const {
  FRAMEXML_PROBE_PUBLISHES_SCROLL_RANGE, beginFrameXmlProbeBatching, frameXmlSilentProbe,
} = await import("../dist/code/browser/framexml/FrameXmlGameMenuOwner.js");

/** A bridge stand-in that only knows how deep in a batch the caller is. */
function countingBridge() {
  const bridge = {
    depth: 0,
    batches: 0,
    runInMutationBatch(operation) {
      bridge.batches += 1;
      bridge.depth += 1;
      try {
        return operation();
      } finally {
        bridge.depth -= 1;
      }
    },
  };
  return bridge;
}

/** Runs `operation` inside a probe batching span and closes the span whatever happens. */
function inSpan(operation) {
  const end = beginFrameXmlProbeBatching();
  try {
    return operation();
  } finally {
    end();
  }
}

test("inside a span the chunk runs in one batch of the boot's bridge and its values come back", () => {
  const vm = new GlueLuaVm();
  try {
    const bridge = countingBridge();
    const seen = [];
    vm.registerGlobal("ProbeDepth", () => { seen.push(bridge.depth); });
    const values = inSpan(() => frameXmlSilentProbe({ vm, bridge }, "@t/probe", "ProbeDepth() ProbeDepth() return 7, 'ok'", 2));
    assert.deepEqual(values, [7, "ok"]);
    assert.deepEqual(seen, [1, 1], "both calls of the chunk ran inside the batch");
    assert.equal(bridge.batches, 1, "one batch for the whole chunk");
    assert.equal(bridge.depth, 0);
  } finally {
    vm.close();
  }
});

test("outside a span the chunk runs bare, as before the mount's gates were batched", () => {
  const vm = new GlueLuaVm();
  try {
    const bridge = countingBridge();
    const seen = [];
    vm.registerGlobal("ProbeDepth", () => { seen.push(bridge.depth); });
    assert.deepEqual(frameXmlSilentProbe({ vm, bridge }, "@t/probe", "ProbeDepth() return 1", 1), [1]);
    assert.deepEqual(seen, [0]);
    assert.equal(bridge.batches, 0);
  } finally {
    vm.close();
  }
});

test("a probe that publishes a scroll range is rendered change by change inside a span too", () => {
  const vm = new GlueLuaVm();
  try {
    const bridge = countingBridge();
    const seen = [];
    vm.registerGlobal("ProbeDepth", () => { seen.push(bridge.depth); });
    assert.equal(FRAMEXML_PROBE_PUBLISHES_SCROLL_RANGE.renderEachChange, true);
    const values = inSpan(() => frameXmlSilentProbe({ vm, bridge }, "@t/probe", "ProbeDepth() return 2", 1,
      FRAMEXML_PROBE_PUBLISHES_SCROLL_RANGE));
    assert.deepEqual(values, [2]);
    assert.deepEqual(seen, [0], "not inside a batch");
    assert.equal(bridge.batches, 0);
  } finally {
    vm.close();
  }
});

test("a span ends when it is closed, once, and spans nest", () => {
  const vm = new GlueLuaVm();
  try {
    const bridge = countingBridge();
    const probe = () => frameXmlSilentProbe({ vm, bridge }, "@t/probe", "return 1", 1);
    const outer = beginFrameXmlProbeBatching();
    const inner = beginFrameXmlProbeBatching();
    probe();
    assert.equal(bridge.batches, 1);
    inner();
    inner(); // closing twice closes once: the outer span is still open
    probe();
    assert.equal(bridge.batches, 2, "the outer span still batches");
    outer();
    probe();
    assert.equal(bridge.batches, 2, "no span is open any more");
  } finally {
    vm.close();
  }
});

test("PlaySound is silent for the chunk and is the caller's own again after it, batched or not", () => {
  for (const batched of [true, false]) {
    const vm = new GlueLuaVm();
    try {
      const played = [];
      vm.registerGlobal("PlaySound", (args) => { played.push(args[0]); });
      const boot = { vm, bridge: countingBridge() };
      const run = () => frameXmlSilentProbe(boot, "@t/probe", "PlaySound('igMainMenuOpen') return 1", 1);
      assert.deepEqual(batched ? inSpan(run) : run(), [1]);
      assert.equal(boot.bridge.batches, batched ? 1 : 0);
      assert.deepEqual(played, [], "the chunk's sound is not played");
      assert.equal(vm.execute("PlaySound('after')", "@t/after").ok, true);
      assert.deepEqual(played, ["after"]);
    } finally {
      vm.close();
    }
  }
});

test("a chunk that raises answers undefined and leaves the batch closed", () => {
  const vm = new GlueLuaVm();
  try {
    const bridge = countingBridge();
    assert.equal(inSpan(() => frameXmlSilentProbe({ vm, bridge }, "@t/probe", "error('no such window')", 1)), undefined);
    assert.equal(bridge.depth, 0, "the batch is closed after a failure");
    assert.equal(bridge.batches, 1);
  } finally {
    vm.close();
  }
});

test("a boot without a batching bridge runs the chunk bare inside a span", () => {
  const vm = new GlueLuaVm();
  try {
    inSpan(() => {
      assert.deepEqual(frameXmlSilentProbe({ vm }, "@t/probe", "return 1 + 1", 1), [2], "no bridge at all");
      // Callers narrow the boot they hand over (FrameXmlUnitModelBoot's bridge has no runInMutationBatch).
      const narrowed = { resolve() {}, isVisible() { return false; } };
      assert.deepEqual(frameXmlSilentProbe({ vm, bridge: narrowed }, "@t/probe", "return 'bare'", 1), ["bare"]);
    });
  } finally {
    vm.close();
  }
});

// MPQ-backed: on the real bridge the chunk's changes are announced once inside a span, and one by one outside it.
let clientDirectory;
try {
  const paths = await import("../tools/paths.mjs");
  clientDirectory = paths.clientDirectory();
} catch {
  clientDirectory = undefined;
}
const withClient = { skip: clientDirectory ? false : "no 3.3.5a client on this machine", concurrency: false };
const { clientArchives } = await import("../tools/mpq.mjs");
const chain = clientDirectory ? await clientArchives(clientDirectory) : undefined;
after(() => chain?.close());

test("on the stock interface a probe's changes reach the renderer as one announcement inside a span", withClient, async () => {
  const { FrameXmlBoot } = await import("../dist/code/browser/framexml/FrameXmlBoot.js");
  const { CannedWorldSeam } = await import("../dist/code/browser/framexml/CannedWorldSeam.js");
  const { FRAMEXML_VERTICAL_TOC } = await import("../dist/code/browser/framexml/FrameXmlCorpus.js");
  const decoder = new TextDecoder("utf-8");
  const boot = new FrameXmlBoot({
    provider: { async read(path) { const data = await chain.read(path); return data ? decoder.decode(data) : undefined; } },
    locale: "ruRU", subset: FRAMEXML_VERTICAL_TOC, seam: new CannedWorldSeam(), exercise: true,
    screen: () => ({ width: 1365, height: 768 }),
  });
  try {
    await boot.load();
    let announcements = 0;
    const release = boot.bridge.subscribe(() => { announcements += 1; });
    // What a gate does: show a stock window, read it, hide it again; and make a frame of its own.
    const chunk = `
      local frame = CreateFrame("Frame", "WebClientProbe1219" .. tostring(GetTime()), UIParent)
      frame:SetWidth(40) frame:SetHeight(20) frame:SetPoint("CENTER")
      frame:Show() frame:Hide() frame:Show()
      GameMenuFrame:Show()
      local shown = GameMenuFrame:IsShown()
      GameMenuFrame:Hide()
      return shown and 1 or 0, frame:GetWidth()`;
    const count = (run) => {
      announcements = 0;
      assert.deepEqual(run(), [1, 40]);
      return announcements;
    };
    try {
      const batched = count(() => inSpan(() => frameXmlSilentProbe(boot, "@t/probe-batched", chunk, 2)));
      const bare = count(() => frameXmlSilentProbe(boot, "@t/probe-bare", chunk, 2));
      const rendered = count(() => inSpan(() => frameXmlSilentProbe(boot, "@t/probe-rendered", chunk, 2,
        FRAMEXML_PROBE_PUBLISHES_SCROLL_RANGE)));
      assert.equal(batched, 1, `one announcement for the whole chunk, not ${batched}`);
      assert.ok(bare > 3, `outside a span the same chunk announces every change (${bare})`);
      assert.equal(rendered, bare, "a probe that asks to be rendered announces as outside a span");
      assert.equal(boot.errors.length, 0);
    } finally {
      release();
    }
  } finally {
    boot.close();
  }
});
