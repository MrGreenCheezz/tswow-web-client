import assert from "node:assert/strict";
import test, { after } from "node:test";

// MPQ-backed: the real Blizzard_TalentUI and Blizzard_GlyphUI loaded on demand by the lazy stock
// talent owner and its glyph extension (FrameXmlWorldMount.ts, FrameXmlGlyphOwner.ts) over the vertical
// corpus and the canned glyph fixture (FrameXmlGlyphCanned.ts): the TOGGLEINSCRIPTION entry, the
// «Символы» (Glyphs) tab over the six sockets, a glyph item's USE_GLYPH → cursor → PlaceGlyphInSocket, the
// removal, the GLYPH_* edges and the socket tooltip.

// FrameXmlWorldMount imports the normal UI module graph; give it a harmless DOM while it evaluates.
const style = { setProperty() {}, removeProperty() {} };
const classList = { add() {}, remove() {}, toggle() { return false; }, contains() { return false; } };
const domNode = () => new Proxy({
  style, classList, dataset: {}, children: [], hidden: false, value: "", textContent: "",
  querySelector: () => domNode(), querySelectorAll: () => [], addEventListener() {}, removeEventListener() {},
  append() {}, appendChild() {}, replaceChildren() {}, remove() {}, setAttribute() {}, getAttribute: () => null,
  removeAttribute() {}, getContext: () => ({ setTransform() {}, clearRect() {} }),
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
  head: documentNode, body: documentNode, documentElement: documentNode, createElement: () => domNode(),
  getElementById: () => domNode(), querySelector: () => domNode(), querySelectorAll: () => [],
};
globalThis.window = {
  innerWidth: 1024, innerHeight: 768, devicePixelRatio: 1, location: { protocol: "http:", hostname: "localhost" },
  addEventListener() {}, removeEventListener() {}, requestAnimationFrame: () => 1, cancelAnimationFrame() {},
};
globalThis.location = globalThis.window.location;
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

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

const { FrameXmlBoot } = await import("../dist/code/browser/framexml/runtime/FrameXmlBoot.js");
const { CannedWorldSeam } = await import("../dist/code/browser/framexml/runtime/CannedWorldSeam.js");
const { FRAMEXML_VERTICAL_TOC } = await import("../dist/code/browser/framexml/runtime/FrameXmlCorpus.js");
const { createLazyFrameXmlTalentOwner, createFrameXmlTalentOwners } = await import(
  "../dist/code/browser/framexml/runtime/FrameXmlWorldMount.js");
const { createFrameXmlGlyphExtension } = await import("../dist/code/browser/framexml/talents/FrameXmlGlyphOwner.js");
const { frameXmlEntryPointReplaced } = await import("../dist/code/browser/framexml/runtime/FrameXmlStockEntryPoints.js");
const { publishFrameXmlTalent, frameXmlTalentOpen, toggleFrameXmlTalent } = await import(
  "../dist/code/browser/framexml/talents/FrameXmlTalentController.js");
const decoder = new TextDecoder("utf-8");

function renderer() {
  const elements = new Map();
  return {
    elementFor(frame) {
      if (!elements.has(frame)) {
        const attributes = new Map([["data-framexml-name", frame.name], ["data-framexml-type", frame.type]]);
        elements.set(frame, { dataset: {}, getAttribute: (name) => attributes.get(name) ?? null });
      }
      return elements.get(frame);
    },
    addRoots() {},
    sync() {},
  };
}

function lua(boot, code, results = 1) {
  const fn = boot.vm.compileFunction(code, "glyph-test", []);
  assert.ok(fn, `compiles: ${code.slice(0, 60)}`);
  try { return boot.vm.call(fn, [], results); } finally { boot.vm.release(fn); }
}

const settle = async () => { for (let i = 0; i < 40; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); };
/**
 * Lua failures from the glyph add-on or this lane's chunks. Blizzard_TalentUI.lua:968 (PlayerSpecTab's
 * GetCheckedTexture on a CheckButton with none) is the talent frame's own, raised with or without glyphs.
 */
const glyphErrors = (boot, from) => boot.errors.slice(from)
  .filter((error) => /glyph|sparkle|talentframebase|talentframetemplates/i.test(String(error.file)))
  .map((error) => `${error.file}:${error.line} ${error.message}`);

async function mounted() {
  const seam = new CannedWorldSeam();
  const reads = [];
  const boot = new FrameXmlBoot({
    provider: {
      async read(path) {
        const data = await chain.read(path);
        if (data) reads.push(path.toLowerCase().replaceAll("\\", "/"));
        return data ? decoder.decode(data) : undefined;
      },
    },
    locale: "ruRU", subset: FRAMEXML_VERTICAL_TOC, seam, exercise: true, screen: () => ({ width: 1365, height: 768 }),
  });
  await boot.load();
  // 9.10: the stock vertical leaves UIParent.lua's three entry points as they are — N keeps the stock owner.
  for (const name of ["ToggleTalentFrame", "ToggleGlyphFrame", "OpenGlyphFrame"]) {
    assert.equal(frameXmlEntryPointReplaced(boot, name), false, name);
  }
  const view = renderer();
  const failures = [];
  const extension = createFrameXmlGlyphExtension({ seam, boot, renderer: view, onFailure: (reason) => failures.push(reason) });
  assert.ok(extension, "the UIParent entry points were taken over");
  const owner = createLazyFrameXmlTalentOwner(seam, boot, view, () => failures.push("talent"), extension);
  const cleanup = publishFrameXmlTalent(owner);
  return { seam, boot, reads, extension, owner, cleanup, failures };
}

test("TOGGLEINSCRIPTION loads both add-ons, opens the talent frame on its «Символы» (Glyphs) tab and draws the sockets", withClient, async () => {
  const { seam, boot, reads, extension, owner, cleanup, failures } = await mounted();
  try {
    const errors = boot.errors.length;
    assert.equal(boot.bridge.getFrame("GlyphFrame")?.name, undefined, "nothing loads at boot");
    assert.equal(seam.glyphs.owned, true, "a glyph item raises the glyph cursor from publication on");
    lua(boot, "ToggleGlyphFrame()", 0);
    await settle();
    assert.deepEqual(failures, []);
    assert.equal(extension.state, "ready");
    assert.ok(reads.includes("interface/addons/blizzard_glyphui/blizzard_glyphui.lua"));
    assert.ok(reads.includes("interface/framexml/sparkleframe.lua"), "SparkleFrame.xml ran before the add-on");
    const glyphFrame = boot.bridge.getFrame("GlyphFrame");
    const talent = boot.bridge.getFrame("PlayerTalentFrame");
    assert.equal(glyphFrame.parent, talent, "GlyphFrame_OnEvent(ADDON_LOADED) parented it to PlayerTalentFrame");
    assert.equal(owner.isOpen(), true);
    assert.equal(frameXmlTalentOpen(), true);
    assert.equal(glyphFrame.visible, true, "GlyphFrame_Toggle selected the glyph tab");
    const [tab, title] = lua(boot, "return PanelTemplates_GetSelectedTab(PlayerTalentFrame), GlyphFrameTitleText:GetText()", 2);
    assert.equal(tab, 4, "GLYPH_TALENT_TAB");
    assert.equal(title, "Символы", "one talent group: GLYPHS (Blizzard_TalentUI.lua:205-209)");
    // GlyphFrameGlyph_UpdateSlot over GetGlyphSocketInfo: the canned mage is level 60 (sockets 1-4 open).
    const [rune1, rune2, shown3, locked5, glyph3] = lua(boot, `
      return GlyphFrameGlyph1Glyph:GetTexture(), GlyphFrameGlyph2Glyph:GetTexture(),
        GlyphFrameGlyph3Background:IsShown() and 1 or 0, GlyphFrameGlyph5Setting:GetTexture(),
        GlyphFrameGlyph3Glyph:IsShown() and 1 or 0
    `, 5);
    assert.match(String(rune1), /UI-Glyph-Rune-11$/i, "socket 1: Glyph of Frostbolt's SpellIcon");
    assert.match(String(rune2), /UI-Glyph-Rune-20$/i, "socket 2: Glyph of Slow Fall's SpellIcon");
    assert.equal(shown3, 1, "socket 3 open and empty");
    assert.equal(glyph3, 0);
    assert.match(String(locked5), /UI-GlyphFrame-Locked$/i, "socket 5 locked until 70");
    const [major, minor] = lua(boot, "return GlyphFrameGlyph1.glyphType, GlyphFrameGlyph3.glyphType", 2);
    assert.deepEqual([major, minor], [1, 2], "GlyphSlot.Type 0/1 as GLYPHTYPE_MAJOR/MINOR");
    assert.deepEqual(glyphErrors(boot, errors), []);

    lua(boot, "ToggleGlyphFrame()", 0);
    await settle();
    assert.equal(talent.visible, false, "a second press on the glyph tab closes the talent frame (stock toggle)");
    assert.deepEqual(glyphErrors(boot, errors), []);
  } finally {
    cleanup();
    boot.close();
  }
});

test("a glyph item: USE_GLYPH opens the tab, the cursor matches its kind, the click inscribes it, Shift-right-click removes", withClient, async () => {
  const { seam, boot, extension, cleanup, failures } = await mounted();
  try {
    const errors = boot.errors.length;
    // The first use loads everything through OpenGlyphFrame (UIParent.lua:1053-1054 → the hook).
    assert.equal(seam.glyphWorld.use(56593), true, "Glyph of Ice Lance, a major glyph");
    await settle();
    assert.deepEqual(failures, []);
    assert.equal(extension.state, "ready");
    assert.equal(boot.bridge.getFrame("GlyphFrame").visible, true, "USE_GLYPH opened the glyph tab");
    const [targeting, matches] = lua(boot, `
      local matches = {}
      for index = 1, 6 do matches[#matches + 1] = GlyphMatchesSocket(index) and 1 or 0 end
      return SpellIsTargeting() and 1 or 0, table.concat(matches, "")
    `, 2);
    assert.equal(targeting, 1);
    assert.equal(matches, "100100", "major sockets 1 and 4 are open at 60");

    lua(boot, `GlyphFrameGlyph_OnClick(GlyphFrameGlyph4, "LeftButton")`, 0);
    seam.tick(1);
    assert.deepEqual(seam.glyphWorld.sent, [["place", 322, 3]], "PlaceGlyphInSocket(4): the item with socket index 3");
    assert.deepEqual(seam.glyphWorld.sockets(), [319, 451, 0, 322, 0, 0]);
    const [spell4, targetingAfter] = lua(boot,
      `return select(3, GetGlyphSocketInfo(4)), SpellIsTargeting() and 1 or 0`, 2);
    assert.equal(spell4, 56377, "GLYPH_ADDED(4) redrew the socket from the realm's answer");
    assert.equal(targetingAfter, 0, "the cursor is spent");
    assert.match(String(lua(boot, "return GlyphFrameGlyph4Glyph:GetTexture()")[0]), /UI-Glyph-Rune-20$/i);

    // GlyphFrameGlyph_OnClick's Shift-right-click shows CONFIRM_REMOVE_GLYPH; its OnAccept removes.
    lua(boot, `
      local dialog = StaticPopup_Show("CONFIRM_REMOVE_GLYPH", "x")
      dialog.data = 1
      StaticPopupDialogs["CONFIRM_REMOVE_GLYPH"].OnAccept(dialog)
      StaticPopup_Hide("CONFIRM_REMOVE_GLYPH")
    `, 0);
    seam.tick(2);
    assert.deepEqual(seam.glyphWorld.sent.at(-1), ["remove", 0]);
    assert.equal(lua(boot, "return select(3, GetGlyphSocketInfo(1))")[0], undefined, "GLYPH_REMOVED(1)");
    assert.equal(lua(boot, "return GlyphFrameGlyph1Glyph:IsShown() and 1 or 0")[0], 0);

    // The socket tooltip (GameTooltip:SetGlyph) over GlobalStrings.lua.
    const [emptyTitle, lockedTitle, lockedLine] = lua(boot, `
      GlyphFrameGlyph_OnEnter(GlyphFrameGlyph3)
      local empty = GameTooltipTextLeft1:GetText()
      GlyphFrameGlyph_OnLeave(GlyphFrameGlyph3)
      GlyphFrameGlyph_OnEnter(GlyphFrameGlyph6)
      local locked, line = GameTooltipTextLeft1:GetText(), GameTooltipTextLeft3:GetText()
      GlyphFrameGlyph_OnLeave(GlyphFrameGlyph6)
      return empty, locked, line
    `, 3);
    assert.equal(emptyTitle, "Свободно", "GLYPH_EMPTY");
    assert.equal(lockedTitle, "Заблокировано", "GLYPH_LOCKED");
    assert.equal(lockedLine, "Требуется 80-й уровень", "GLYPH_SLOT_TOOLTIP6");

    // Escape: stock ToggleGameMenu stops at SpellStopTargeting first.
    seam.glyphWorld.use(58241);
    assert.equal(lua(boot, "return SpellStopTargeting() and 1 or 0, SpellIsTargeting() and 1 or 0", 2).join(","), "1,0");
    assert.deepEqual(glyphErrors(boot, errors), []);
  } finally {
    cleanup();
    boot.close();
  }
});

// 3.26: a synthetic TSAddon block (no real module needed) whose ToggleTalentFrame shows its own window,
// as a talent-tree module does. In Wow.exe it leaves ToggleGlyphFrame stock: the glyph key loads both
// Blizzard add-ons and opens PlayerTalentFrame on its glyph tab while N opens the module's window.
const SIDE_MODULE = "glyph-side-talents";
const SIDE_DIRECTORY = `interface/framexml/tsaddons/${SIDE_MODULE}/addon/`;
const SIDE_FILES = {
  [`${SIDE_DIRECTORY}addon.xml`]: '<Ui><Script file="addon.lua"/></Ui>',
  [`${SIDE_DIRECTORY}addon.lua`]: `
    local window
    function ToggleTalentFrame()
      if not window then
        window = CreateFrame("Frame", "GlyphSideTalentWindow", UIParent)
        window:SetWidth(400)
        window:SetHeight(300)
        window:SetPoint("CENTER", UIParent, "CENTER")
        window:Hide()
      end
      if window:IsShown() then window:Hide() else window:Show() end
    end
  `,
};

async function mountedBesideAddon() {
  const seam = new CannedWorldSeam();
  const boot = new FrameXmlBoot({
    provider: {
      async read(path) {
        const key = path.toLowerCase().replaceAll("\\", "/");
        if (key in SIDE_FILES) return SIDE_FILES[key];
        const data = await chain.read(path);
        if (!data) return undefined;
        const source = decoder.decode(data);
        if (key !== "interface/framexml/framexml.toc") return source;
        // The installed modules' generated blocks out, this fixture's block in.
        let inside = false;
        const stock = source.split(/\r?\n/).filter((line) => {
          if (/^\s*##\s*tsaddon-begin(?:-lib|\s*:)/i.test(line)) { inside = true; return false; }
          if (/^\s*##\s*tsaddon-end(?:-lib|\s*:)/i.test(line)) { inside = false; return false; }
          return !inside;
        });
        return [...stock, `## tsaddon-begin: ${SIDE_MODULE}`, `TSAddons/${SIDE_MODULE}/addon/addon.xml`,
          `## tsaddon-end: ${SIDE_MODULE}`].join("\n");
      },
    },
    locale: "ruRU", subset: FRAMEXML_VERTICAL_TOC, seam, includeActiveTsAddons: true, exercise: true,
    screen: () => ({ width: 1365, height: 768 }),
  });
  await boot.load();
  const failures = [];
  const owners = createFrameXmlTalentOwners(seam, boot, renderer(), {
    onFailure: () => failures.push("talent"),
    onGlyphFailure: (reason) => failures.push(reason),
  });
  const cleanup = publishFrameXmlTalent(owners.talent);
  return { seam, boot, owners, cleanup, failures };
}

test("beside an add-on's ToggleTalentFrame, TOGGLEINSCRIPTION opens stock PlayerTalentFrame on its glyph tab and N the add-on's window", withClient, async () => {
  const { boot, owners, cleanup, failures } = await mountedBesideAddon();
  try {
    assert.equal(boot.isModuleLoaded(SIDE_MODULE), true); // 3.46
    assert.ok(owners.glyphTalent, "the glyph key keeps a stock talent frame of its own");
    const errors = boot.errors.length;
    const sideWindow = () => boot.bridge.getFrame("GlyphSideTalentWindow");
    if (sideWindow()?.visible) boot.bridge.Hide(sideWindow());
    lua(boot, "ToggleGlyphFrame()", 0);
    await settle();
    assert.deepEqual(failures, []);
    const talent = boot.bridge.getFrame("PlayerTalentFrame");
    const glyphFrame = boot.bridge.getFrame("GlyphFrame");
    assert.equal(talent?.visible, true, "Blizzard_TalentUI loaded and PlayerTalentFrame is shown");
    assert.equal(glyphFrame?.parent, talent);
    assert.equal(glyphFrame.visible, true, "on its glyph tab");
    assert.equal(lua(boot, "return PanelTemplates_GetSelectedTab(PlayerTalentFrame)")[0], 4, "GLYPH_TALENT_TAB");
    assert.equal(owners.glyphTalent.isOpen(), true);
    assert.equal(frameXmlTalentOpen(), false, "N's owner is the add-on's and was not opened");
    assert.notEqual(sideWindow()?.visible, true);

    assert.equal(toggleFrameXmlTalent(), true, "N");
    assert.equal(sideWindow()?.visible, true, "N opens the add-on's window, not the stock frame");
    assert.equal(talent.visible, true, "the stock frame stays as it was");

    lua(boot, "ToggleGlyphFrame()", 0);
    await settle();
    assert.equal(talent.visible, false, "a second glyph key on the glyph tab closes the stock frame");
    assert.equal(sideWindow()?.visible, true);
    assert.deepEqual(glyphErrors(boot, errors), []);
  } finally {
    cleanup();
    owners.glyphTalent?.dispose?.();
    boot.close();
  }
});

test("dispose gives the UIParent entry points back and a glyph item is used as before", withClient, async () => {
  const { seam, boot, extension, owner, cleanup } = await mounted();
  try {
    lua(boot, "__glyphTestHooked = ToggleGlyphFrame", 0);
    cleanup();
    owner.dispose();
    assert.equal(extension.state, "disposed");
    assert.equal(seam.glyphs.owned, false);
    assert.equal(seam.glyphWorld.use(56593), false, "no USE_GLYPH without the stock owner");
    assert.equal(lua(boot, "return (ToggleGlyphFrame ~= __glyphTestHooked and type(ToggleGlyphFrame) == 'function') and 1 or 0")[0], 1,
      "the stock function is back");
  } finally {
    boot.close();
  }
});
