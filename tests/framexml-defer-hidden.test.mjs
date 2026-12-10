import assert from "node:assert/strict";
import test from "node:test";
import { FrameXmlBoot } from "../dist/code/browser/framexml/runtime/FrameXmlBoot.js";
import { createFixtureProvider } from "../dist/code/browser/glue/GlueLoader.js";
import { FrameXmlDomRenderer } from "../dist/code/browser/ui/framexml_compat/FrameXmlDomRenderer.js";
import { layoutDocument, layoutHost } from "./fixtures/framexml-layout-document.mjs";

// Element identity is asserted with ===: a failed assert.equal of two document stubs prints both trees.
// 12.25: `deferHidden` builds a hidden frame when something first needs its element. What is drawn —
// every shown element's tag, styles, attributes, text and its place among its siblings — is the page
// of a renderer that builds everything in its first walk, after the same Lua.

const FRAMES = `<Ui>
  <Frame name="Root" width="1000" height="800">
    <Anchors><Anchor point="TOPLEFT"/></Anchors>
    <Frames>
      <Frame name="Bar" width="300" height="40">
        <Anchors><Anchor point="TOPLEFT"><Offset><AbsDimension x="10" y="-10"/></Offset></Anchor></Anchors>
        <Layers><Layer level="ARTWORK">
          <Texture name="Glow" file="Interface\\Icons\\Glow" hidden="true"><Size x="34" y="34"/><Anchors><Anchor point="LEFT"/></Anchors></Texture>
          <Texture name="Icon" file="Interface\\Icons\\A"><Size x="30" y="30"/><Anchors><Anchor point="LEFT"/></Anchors></Texture>
          <Texture name="Mark" file="Interface\\Icons\\Mark" hidden="true"><Size x="10" y="10"/><Anchors><Anchor point="LEFT"/></Anchors></Texture>
          <FontString name="Label" text="label"><Size x="100" y="20"/>
            <Anchors><Anchor point="LEFT" relativeTo="Icon" relativePoint="RIGHT"/></Anchors></FontString>
        </Layer></Layers>
      </Frame>
      <Frame name="Ghost" width="50" height="10" hidden="true">
        <Anchors><Anchor point="TOPLEFT"><Offset><AbsDimension x="10" y="-300"/></Offset></Anchor></Anchors>
      </Frame>
      <Frame name="Follower" width="30" height="10">
        <Anchors><Anchor point="LEFT" relativeTo="Ghost" relativePoint="RIGHT"/></Anchors>
      </Frame>
      <Frame name="Window" width="400" height="300" hidden="true">
        <Anchors><Anchor point="CENTER"/></Anchors>
        <Backdrop bgFile="Interface\\Window\\Background" edgeFile="Interface\\Window\\Edge"><EdgeSize val="16"/></Backdrop>
        <Layers><Layer level="BACKGROUND">
          <Texture name="$parentArt" file="Interface\\Window\\Art"><Size x="400" y="300"/><Anchors><Anchor point="TOPLEFT"/></Anchors></Texture>
        </Layer></Layers>
        <Frames>
          <Frame name="$parentTab1" width="60" height="20">
            <Anchors><Anchor point="TOPLEFT"><Offset><AbsDimension x="8" y="-8"/></Offset></Anchor></Anchors>
          </Frame>
          <Frame name="$parentTab2" width="60" height="20" hidden="true">
            <Anchors><Anchor point="LEFT" relativeTo="$parentTab1" relativePoint="RIGHT"/></Anchors>
          </Frame>
          <Frame name="$parentTab3" width="60" height="20">
            <Anchors><Anchor point="LEFT" relativeTo="$parentTab2" relativePoint="RIGHT"/></Anchors>
          </Frame>
          <Frame name="$parentPop" frameStrata="DIALOG" width="50" height="50">
            <Anchors><Anchor point="BOTTOMRIGHT"/></Anchors>
          </Frame>
          <StatusBar name="$parentBar" width="100" height="10" minValue="0" maxValue="10" defaultValue="4">
            <Anchors><Anchor point="BOTTOMLEFT"/></Anchors>
            <BarTexture file="Interface\\Window\\Fill"/>
          </StatusBar>
          <Frame name="$parentPage2" width="200" height="100" hidden="true">
            <Anchors><Anchor point="BOTTOM"/></Anchors>
            <Layers><Layer level="ARTWORK">
              <FontString name="$parentText" text="second page"><Size x="150" y="14"/><Anchors><Anchor point="TOP"/></Anchors></FontString>
            </Layer></Layers>
          </Frame>
        </Frames>
      </Frame>
      <Frame name="Drawer" width="200" height="100" hidden="true">
        <Anchors><Anchor point="BOTTOMLEFT"/></Anchors>
        <Frames>
          <Frame name="$parentInner" width="100" height="50" hidden="true">
            <Anchors><Anchor point="TOPLEFT"/></Anchors>
          </Frame>
        </Frames>
      </Frame>
      <Frame name="Mover" width="40" height="40">
        <Anchors><Anchor point="TOPRIGHT"/></Anchors>
        <Layers><Layer level="ARTWORK">
          <Texture name="$parentIcon" file="Interface\\Icons\\Mover"><Size x="20" y="20"/><Anchors><Anchor point="CENTER"/></Anchors></Texture>
        </Layer></Layers>
      </Frame>
      <Frame name="PopUp" frameStrata="TOOLTIP" width="80" height="30" hidden="true">
        <Anchors><Anchor point="BOTTOMRIGHT"/></Anchors>
      </Frame>
      <Frame name="Notice" frameStrata="TOOLTIP" width="80" height="30">
        <Anchors><Anchor point="TOPRIGHT"><Offset><AbsDimension x="-60" y="0"/></Offset></Anchor></Anchors>
      </Frame>
    </Frames>
  </Frame></Ui>`;

/** A texture source that counts what is held and answers a URL at once. */
function countingTextures() {
  const held = new Map();
  const edges = new Map();
  const take = (map, path) => map.set(path, (map.get(path) ?? 0) + 1);
  const give = (map, path) => {
    const count = (map.get(path) ?? 0) - 1;
    assert.ok(count >= 0, `released more than taken: ${path}`);
    if (count === 0) map.delete(path);
    else map.set(path, count);
  };
  const edgeSet = (path) => Object.fromEntries(["TOP", "BOTTOM", "LEFT", "RIGHT", "TOPLEFT", "TOPRIGHT", "BOTTOMLEFT", "BOTTOMRIGHT"]
    .map((piece) => [piece, `edge:${path}:${piece}`]));
  return {
    held, edges,
    acquire(path) { take(held, path); return `picture:${path}`; },
    peek(path) { return held.has(path) ? `picture:${path}` : undefined; },
    release(path) { give(held, path); },
    acquireEdge(path) { take(edges, path); return edgeSet(path); },
    peekEdge(path) { return edges.has(path) ? edgeSet(path) : undefined; },
    releaseEdge(path) { give(edges, path); },
  };
}

async function mount(deferHidden, textures) {
  const boot = new FrameXmlBoot({ exercise: false, provider: createFixtureProvider({
    "interface/framexml/framexml.toc": "Frames.xml",
    "interface/framexml/frames.xml": FRAMES,
  }) });
  await boot.load();
  const doc = layoutDocument();
  const host = layoutHost(doc, 1000, 800);
  const renderer = new FrameXmlDomRenderer(host, {
    bridge: boot.bridge, deferHidden,
    ...(textures ? { textures, textureResolver: (path) => `picture:${path}` } : {}),
  });
  renderer.mount(boot.roots);
  const run = (source) => {
    const errors = boot.vm.errors.length;
    boot.bridge.runInMutationBatch(() => { boot.vm.execute(source, "@defer"); });
    assert.equal(boot.vm.errors.length, errors, `${source}: ${boot.vm.errors.at(-1)?.message}`);
  };
  return { boot, renderer, host, run, frame: (name) => boot.bridge.getFrame(name), close() { renderer.destroy(); boot.close(); } };
}

const nameOf = (node) => node.getAttribute("data-framexml-name") ?? (node.getAttribute("data-framexml-strata-layer") !== null
  ? `layer:${node.getAttribute("data-framexml-strata-layer")}` : undefined);

/** Every named element in the document, by name. */
function built(host) {
  const names = new Map();
  const visit = (node) => {
    const name = node.getAttribute("data-framexml-name");
    if (name !== null) names.set(name, node);
    node.children.forEach(visit);
  };
  visit(host);
  return names;
}

/**
 * What is drawn: every element that is not hidden and has no hidden ancestor, depth first in
 * document order, by the path of names above it. Hidden elements are left out, so the list is the
 * same whether a hidden frame was built or not — and the order of what is drawn is in it.
 */
function drawn(host) {
  const out = [];
  const visit = (node, path) => {
    if (node.hidden) return;
    const here = `${path}/${nameOf(node) ?? node.tagName.toLowerCase()}`;
    const styles = Object.entries(node.style)
      .filter(([, value]) => typeof value !== "function" && value !== undefined && value !== "")
      .map(([key, value]) => `${key}=${value}`).sort();
    const attributes = node.attributeEntries.filter(([key]) => key !== "id" && key !== "aria-labelledby")
      .map(([key, value]) => `${key}=${value}`).sort();
    out.push(`${here} ${node.tagName} [${styles.join(";")}] {${attributes.join(";")}} "${node.children.length ? "" : node.textContent}"`);
    node.children.forEach((child) => visit(child, here));
  };
  host.children.forEach((child) => visit(child, ""));
  return out;
}

const STEPS = [
  "Glow:Show()",
  "Window:Show()",
  "WindowPage2:Show()",
  "WindowTab2:Show()",
  "Window:Hide()",
  "Ghost:SetPoint('TOPLEFT', 40, -320)",
  "Mark:Show() Glow:Hide()",
  "Mover:SetParent(DrawerInner) Mover:ClearAllPoints() Mover:SetPoint('CENTER')",
  "Drawer:Show()",
  "DrawerInner:Show()",
  "local late = CreateFrame('Frame', 'Late', Drawer) late:SetWidth(20) late:SetHeight(20) late:SetPoint('BOTTOMRIGHT') late:Hide()",
  "Late:Show() PopUp:Show()",
  "Window:Show() Ghost:Show()",
  "Drawer:Hide() Window:Hide() PopUp:Hide() Ghost:Hide()",
  "Window:Show()",
];

test("the drawn page of a deferring renderer is the page of one that builds everything, step by step", async () => {
  const eager = await mount(false);
  const lazy = await mount(true);
  try {
    assert.deepEqual(drawn(lazy.host), drawn(eager.host), "after the mount");
    for (const step of STEPS) {
      eager.run(step);
      lazy.run(step);
      assert.deepEqual(drawn(lazy.host), drawn(eager.host), `after ${step}`);
    }
  } finally {
    eager.close();
    lazy.close();
  }
});

test("a hidden frame is not built by the mount, and is built by its first show in its declared place", async () => {
  const eager = await mount(false);
  const lazy = await mount(true);
  try {
    const before = built(lazy.host);
    for (const name of ["Root", "Bar", "Icon", "Label", "Follower", "Mover", "Notice"]) assert.ok(before.has(name), `${name} is drawn`);
    for (const name of ["Glow", "Mark", "Window", "WindowArt", "WindowTab1", "WindowPage2", "Drawer", "DrawerInner", "PopUp"]) {
      assert.equal(before.has(name), false, `${name} is hidden and not built`);
    }
    // A hidden frame a drawn one is measured against is built, hidden, with nothing else.
    assert.ok(before.has("Ghost"), "Follower's anchor target is built");
    assert.equal(before.get("Ghost").hidden, true);
    assert.ok(built(eager.host).size > before.size + 10, "the eager renderer builds the hidden frames");

    lazy.run("Glow:Show() Mark:Show()");
    const order = lazy.renderer.elementFor(lazy.frame("Bar")).children.map(nameOf).filter(Boolean);
    assert.deepEqual(order, ["Glow", "Icon", "Mark", "Label"], "shown later, each texture sits where it was declared");

    lazy.run("Window:Show()");
    const after = built(lazy.host);
    for (const name of ["Window", "WindowArt", "WindowTab1", "WindowTab3", "WindowPop", "WindowBar"]) assert.ok(after.has(name), `${name} is built`);
    assert.equal(after.has("WindowPage2"), false, "a hidden page of a shown window still waits");
    assert.equal(after.has("WindowPage2Text"), false);
    assert.ok(after.has("WindowTab2"), "a hidden tab the next tab is anchored to is built");
    assert.equal(after.get("WindowTab2").hidden, true);
  } finally {
    eager.close();
    lazy.close();
  }
});

test("a host asking for a hidden frame's element gets it built, hidden, with the frames above it", async () => {
  const lazy = await mount(true);
  try {
    assert.equal(built(lazy.host).has("DrawerInner"), false);
    const element = lazy.renderer.elementFor(lazy.frame("DrawerInner"));
    assert.ok(element, "the element exists once asked for");
    assert.equal(element.getAttribute("data-framexml-name"), "DrawerInner");
    assert.equal(element.hidden, true);
    assert.equal(element.style.width, "100px", "its authored box is on it");
    const drawer = element.parentElement;
    assert.equal(drawer.getAttribute("data-framexml-name"), "Drawer", "inside its parent, built with it");
    assert.equal(drawer.hidden, true);
    assert.ok(drawer.parentElement === lazy.renderer.elementFor(lazy.frame("Root")), "inside the root");
    assert.ok(lazy.renderer.elementFor(lazy.frame("DrawerInner")) === element, "the same element the second time");
    // Asked for while still hidden, then shown: the reveal draws it like any other.
    lazy.run("Drawer:Show() DrawerInner:Show()");
    assert.equal(element.hidden, false);
    assert.equal(drawer.hidden, false);
    assert.equal(lazy.renderer.elementFor({ name: "Stranger", children: [], points: [] }), undefined, "a frame of no mounted tree has none");
  } finally {
    lazy.close();
  }
});

test("a built frame moved into a frame that is not built keeps its element", async () => {
  const lazy = await mount(true);
  try {
    const mover = lazy.renderer.elementFor(lazy.frame("Mover"));
    const icon = lazy.renderer.elementFor(lazy.frame("MoverIcon"));
    assert.equal(built(lazy.host).has("DrawerInner"), false);
    lazy.run("Mover:SetParent(DrawerInner)");
    assert.ok(lazy.renderer.elementFor(lazy.frame("Mover")) === mover, "the same element after the move");
    assert.ok(lazy.renderer.elementFor(lazy.frame("MoverIcon")) === icon, "and of what is drawn inside it");
    assert.equal(mover.parentElement?.getAttribute("data-framexml-name"), "DrawerInner", "held by the frame it moved into");
    assert.equal(mover.parentElement.hidden, true);
    lazy.run("Drawer:Show() DrawerInner:Show()");
    assert.ok(lazy.renderer.elementFor(lazy.frame("Mover")) === mover, "and after the reveal");
    assert.equal(mover.hidden, false);
  } finally {
    lazy.close();
  }
});

test("pictures of frames that are not built are taken ahead and handed over when the frame is built", async () => {
  const eagerTextures = countingTextures();
  const lazyTextures = countingTextures();
  const eager = await mount(false, eagerTextures);
  const lazy = await mount(true, lazyTextures);
  try {
    const art = "interface/window/art";
    const pathOf = (map, part) => [...map.keys()].find((path) => path.toLowerCase().replaceAll("\\", "/").includes(part));
    assert.ok(pathOf(eagerTextures.held, art), "the eager renderer holds a hidden window's art after the mount");
    assert.equal(pathOf(lazyTextures.held, art), undefined, "the deferring one has not asked for it yet");

    // A slice at a time: one frame per call, until every frame was visited.
    let slices = 0;
    while (!lazy.renderer.warmDeferredPictures(() => false)) slices += 1;
    assert.ok(slices > 5, "the walk is resumable");
    assert.deepEqual([...lazyTextures.held.keys()].sort(), [...eagerTextures.held.keys()].sort(), "the same pictures are held");
    assert.deepEqual([...lazyTextures.edges.keys()].sort(), [...eagerTextures.edges.keys()].sort(), "and the same edge files");
    assert.equal(lazy.renderer.warmDeferredPictures(() => true), true, "a second walk finds nothing new");
    assert.deepEqual([...lazyTextures.held.entries()].sort(), [...eagerTextures.held.entries()].sort(), "each held once");

    // Built by its show, a frame holds its own pictures and the ones taken ahead go back: the counts stay those of
    // a renderer that built everything.
    for (const step of ["Window:Show()", "Glow:Show() Mark:Show()", "Window:Hide()"]) {
      eager.run(step);
      lazy.run(step);
      assert.deepEqual([...lazyTextures.held.entries()].sort(), [...eagerTextures.held.entries()].sort(), `pictures after ${step}`);
      assert.deepEqual([...lazyTextures.edges.entries()].sort(), [...eagerTextures.edges.entries()].sort(), `edges after ${step}`);
    }
    lazy.renderer.destroy();
    assert.equal(lazyTextures.held.size, 0, "everything is given back when the renderer goes");
    assert.equal(lazyTextures.edges.size, 0);
    assert.equal(eager.renderer.warmDeferredPictures(() => true), true, "nothing to do without the deferral");
  } finally {
    eager.close();
    lazy.close();
  }
});
