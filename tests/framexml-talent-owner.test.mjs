import test from "node:test";
import assert from "node:assert/strict";

// FrameXmlWorldMount also imports the normal UI module graph.  Give that graph a harmless DOM
// during module evaluation; the owner harness below supplies the only rendered element it uses.
const style = { setProperty() {}, removeProperty() {} };
const classList = { add() {}, remove() {}, toggle() { return false; }, contains() { return false; } };
const domNode = () => new Proxy({
  style,
  classList,
  dataset: {},
  children: [],
  hidden: false,
  value: "",
  textContent: "",
  querySelector: () => domNode(),
  querySelectorAll: () => [],
  addEventListener() {},
  removeEventListener() {},
  append() {},
  appendChild() {},
  replaceChildren() {},
  remove() {},
  setAttribute() {},
  getAttribute: () => null,
  removeAttribute() {},
  getContext: () => ({ setTransform() {}, clearRect() {} }),
}, { get(target, property) {
  if (property in target) return target[property];
  if (property === "ownerDocument") return globalThis.document;
  if (property === "parentNode" || property === "parentElement" || property === "nextSibling") return null;
  if (property === "clientWidth" || property === "clientHeight") return 1024;
  if (property === "getBoundingClientRect") return () => ({ left: 0, top: 0, width: 0, height: 0 });
  if (property === "focus" || property === "blur" || property === "click") return () => {};
  return undefined;
} });
const documentNode = domNode();
globalThis.document = {
  head: documentNode,
  body: documentNode,
  documentElement: documentNode,
  createElement: () => domNode(),
  getElementById: () => domNode(),
  querySelector: () => domNode(),
  querySelectorAll: () => [],
};
globalThis.window = {
  innerWidth: 1024,
  innerHeight: 768,
  devicePixelRatio: 1,
  location: { protocol: "http:", hostname: "localhost" },
  addEventListener() {},
  removeEventListener() {},
  requestAnimationFrame: () => 1,
  cancelAnimationFrame() {},
};
globalThis.location = globalThis.window.location;
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const { createLazyFrameXmlTalentOwner, createPatchedFrameXmlTalentOwner } = await import(
  "../dist/code/browser/framexml/runtime/FrameXmlWorldMount.js",
);
const {
  publishFrameXmlTalent,
  toggleFrameXmlTalent,
  closeFrameXmlTalent,
} = await import("../dist/code/browser/framexml/talents/FrameXmlTalentController.js");

function deferred() {
  let resolve;
  const promise = new Promise((value) => { resolve = value; });
  return { promise, resolve };
}

function harness() {
  const root = {
    type: "Frame",
    name: "PlayerTalentFrame",
    named: true,
    parent: undefined,
    children: [],
    attributes: {},
    points: [],
    scriptSources: new Map(),
    registeredEvents: new Set(),
    scripts: new Map([["OnLoad", () => {}], ["OnShow", () => {}], ["OnHide", () => {}]]),
    visible: false,
  };
  let loadCalls = 0;
  let visible = false;
  const wait = deferred();
  const element = {
    getAttribute(name) {
      return name === "data-framexml-name" ? "PlayerTalentFrame"
        : name === "data-framexml-type" ? "Frame" : null;
    },
  };
  const boot = {
    bridge: {
      getFrame(name) { return name === "PlayerTalentFrame" ? root : undefined; },
      isVisible() { return visible; },
      Hide() { visible = false; root.visible = false; },
      Show() { visible = true; root.visible = true; return true; },
      hasScript(frame, name) { return frame === root && root.scripts.has(name); },
    },
    vm: {
      globalFunction() { return undefined; },
    },
    async loadAddon(name) {
      assert.equal(name, "Blizzard_TalentUI");
      loadCalls += 1;
      return await wait.promise;
    },
  };
  const renderer = {
    added: [],
    addRoots(roots) { this.added.push(...roots); },
    elementFor(frame) { return frame === root ? element : undefined; },
  };
  const seam = {
    talentSnapshot: () => ({ activeTalentGroup: 1 }),
    learnTalent() {},
  };
  return { boot, renderer, seam, root, wait, get loadCalls() { return loadCalls; } };
}

async function settle() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

// 9.10: the add-on owner knows no module or frame name. Its window is whatever drawable frame the
// add-on's ToggleTalentFrame showed (FrameXmlAddonTalentOwner.ts); «replaced» is the Lua identity probe
// (FrameXmlStockEntryPoints.ts), answered here by the fake VM.
function patchedHarness({ rendered = true, replaced = true } = {}) {
  const windowName = "AnyAddonWindow";
  const frame = (name, parent, extra = {}) => ({
    type: "Frame", name, named: true, parent, children: [], attributes: {}, points: [],
    scriptSources: new Map(), registeredEvents: new Set(), scripts: new Map(), visible: true, ...extra,
  });
  const uiParent = frame("UIParent", undefined);
  const root = frame(windowName, uiParent, { points: [{ point: "CENTER" }], visible: false });
  const toggleRef = { kind: "addon-toggle" };
  const probeRef = { kind: "replaced-probe" };
  let created = false;
  let toggleCalls = 0;
  let releases = 0;
  const element = {
    getAttribute(name) {
      return name === "data-framexml-name" ? windowName
        : name === "data-framexml-type" ? "Frame" : null;
    },
  };
  const boot = {
    errorCount: 0,
    bridge: {
      get frames() { return created ? [uiParent, root] : [uiParent]; },
      runInMutationBatch(callback) { return callback(); },
      isVisible(target) {
        for (let current = target; current; current = current.parent) if (!current.visible) return false;
        return true;
      },
      Hide(target) { target.visible = false; },
    },
    vm: {
      compileFunction() { return probeRef; },
      globalFunction(name) { return name === "ToggleTalentFrame" ? toggleRef : undefined; },
      call(ref, args) {
        if (ref === probeRef) return [replaced && args[0] === "ToggleTalentFrame"];
        assert.equal(ref, toggleRef);
        toggleCalls += 1;
        created = true;
        root.visible = !root.visible;
        return [];
      },
      release(ref) { if (ref === toggleRef) releases += 1; },
    },
  };
  const renderer = {
    elementFor(target) { return rendered && target === root ? element : undefined; },
  };
  return {
    boot, renderer, root,
    get toggleCalls() { return toggleCalls; },
    get releases() { return releases; },
  };
}

test("an add-on's ToggleTalentFrame owns N and opens the window it showed, never the stock root", () => {
  const h = patchedHarness();
  let nativeOpen = true;
  const owner = createPatchedFrameXmlTalentOwner(
    h.boot, h.renderer, () => { nativeOpen = false; },
  );
  assert.ok(owner);
  const cleanup = publishFrameXmlTalent(owner);
  try {
    assert.equal(toggleFrameXmlTalent(), true);
    assert.equal(nativeOpen, false, "native fallback closes before the patched Show path");
    assert.equal(h.root.visible, true);
    assert.equal(owner.isOpen(), true, "the shown window is learned without its name");
    assert.equal(h.toggleCalls, 1);

    assert.equal(toggleFrameXmlTalent(), true);
    assert.equal(h.root.visible, false, "second N closes the one patched owner directly");
    assert.equal(h.toggleCalls, 1, "closing does not invoke a competing stock/global toggle");

    assert.equal(toggleFrameXmlTalent(), true);
    assert.equal(h.root.visible, true);
    assert.equal(h.toggleCalls, 2);
  } finally {
    cleanup();
  }
  assert.equal(h.root.visible, false);
  assert.equal(h.releases, 1, "the captured Lua function is released with the mount owner");
});

test("a ToggleTalentFrame that is still UIParent's own gives N no add-on owner", () => {
  const h = patchedHarness({ replaced: false });
  assert.equal(createPatchedFrameXmlTalentOwner(h.boot, h.renderer), undefined);
  assert.equal(h.toggleCalls, 0, "the probe alone decides; the stock toggle is never called for it");
});

test("a malformed patched talent root is hidden and demoted for native fallback", () => {
  const h = patchedHarness({ rendered: false });
  let failures = 0;
  const owner = createPatchedFrameXmlTalentOwner(
    h.boot, h.renderer, undefined, () => { failures += 1; },
  );
  assert.ok(owner);
  const cleanup = publishFrameXmlTalent(owner);
  try {
    assert.equal(toggleFrameXmlTalent(), false,
      "the caller may open native from the same key/button press after demotion");
    assert.equal(h.root.visible, false, "a partial custom root cannot overlap the native fallback");
    assert.equal(failures, 1);
  } finally {
    cleanup();
  }
  assert.equal(h.releases, 1);
});

test("3.62, 3.64: N closes the stock talent frame through HideUIPanel, so its slot does not stay taken", async () => {
  const h = harness();
  const calls = [];
  h.boot.bridge.runInMutationBatch = (run) => run();
  h.boot.vm.globalFunction = (name) => (name === "HideUIPanel" ? { name } : undefined);
  h.boot.vm.call = (ref, args) => { calls.push([ref.name, args[0]]); h.boot.bridge.Hide(); return []; };
  h.boot.vm.release = () => {};
  const owner = createLazyFrameXmlTalentOwner(h.seam, h.boot, h.renderer);
  owner.show();
  h.wait.resolve({ ok: true, roots: [h.root] });
  await settle();
  h.boot.bridge.Show();
  owner.hide();
  assert.deepEqual(calls, [["HideUIPanel", h.root]]);
  assert.equal(h.root.visible, false);
  owner.dispose();
});

test("pending talent toggle N then N coalesces one load and keeps late frame hidden", async () => {
  const h = harness();
  const owner = createLazyFrameXmlTalentOwner(h.seam, h.boot, h.renderer);
  const cleanup = publishFrameXmlTalent(owner);
  try {
    assert.equal(toggleFrameXmlTalent(), true);
    assert.equal(owner.isOpen(), true, "pending open intent is observable to the controller");
    assert.equal(toggleFrameXmlTalent(), true);
    assert.equal(owner.isOpen(), false, "second toggle cancels the pending open intent");
    assert.equal(h.loadCalls, 1);

    h.wait.resolve({ ok: true, roots: [h.root] });
    await settle();
    assert.equal(h.root.visible, false, "a canceled pending open never pops the late root");
    assert.equal(owner.isOpen(), false);
  } finally {
    cleanup();
  }
});

test("pending talent open then Escape cancels intent without opening the game menu", async () => {
  const h = harness();
  const owner = createLazyFrameXmlTalentOwner(h.seam, h.boot, h.renderer);
  const cleanup = publishFrameXmlTalent(owner);
  try {
    assert.equal(toggleFrameXmlTalent(), true);
    assert.equal(closeFrameXmlTalent(), true);
    assert.equal(owner.isOpen(), false);
    assert.equal(h.loadCalls, 1);

    h.wait.resolve({ ok: true, roots: [h.root] });
    await settle();
    assert.equal(h.root.visible, false, "Escape before load prevents a late stock window");
    assert.equal(owner.isOpen(), false);
  } finally {
    cleanup();
  }
});
