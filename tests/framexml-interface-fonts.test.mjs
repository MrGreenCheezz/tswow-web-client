// 12.19 (09.12): the world interface is built with its own fonts in the page. The mount asks for the font objects'
// files as soon as they exist and waits for them, for a bounded time, before it builds the page; the loader fetches
// and publishes a file once however often it is asked.
import assert from "node:assert/strict";
import test from "node:test";

const { FRAMEXML_FONT_WAIT_LIMIT_MS, startFrameXmlInterfaceFonts } = await import("../dist/code/browser/framexml/runtime/FrameXmlInterfaceFonts.js");
const { FrameXmlFontLoader } = await import("../dist/code/browser/ui/framexml_compat/FrameXmlFonts.js");

/** A loader stand-in whose loads finish when the test says so. */
function manualLoader() {
  const asked = [];
  const finish = [];
  const loads = [];
  return {
    asked,
    load(file, family) {
      asked.push(`${file} as ${family}`);
      const load = new Promise((resolve) => { finish.push(() => resolve({ file, family, status: "loaded" })); });
      loads.push(load);
      return load;
    },
    async settled() { await Promise.all(loads); },
    finishAll() { for (const done of finish.splice(0)) done(); },
  };
}

/** Timers the test fires by hand. */
function manualTimers() {
  const pending = new Map();
  let next = 1;
  return {
    pending,
    setTimer(callback, ms) { const id = next++; pending.set(id, { callback, ms }); return id; },
    clearTimer(id) { pending.delete(id); },
    fire() { for (const [id, { callback }] of [...pending]) { pending.delete(id); callback(); } },
  };
}

const family = (file) => `framexml-${file.replace(/^.*\\/, "").replace(/\..*$/, "")}`;
const styles = [
  { name: "GameFontNormal", file: "Fonts\\FRIZQT__.TTF" },
  { name: "GameFontHighlight", file: " Fonts\\FRIZQT__.TTF " },
  { name: "NumberFontNormal", file: "Fonts\\ARIALN.TTF" },
  { name: "SameFileOtherCase", file: "fonts\\arialn.ttf" },
  { name: "NoFile" },
  { name: "EmptyFile", file: "  " },
];

test("every font file the font objects name is asked for once, under the renderer's family name", async () => {
  const loader = manualLoader();
  const timers = manualTimers();
  const wait = startFrameXmlInterfaceFonts({ loader, styles, family, ...timers });
  assert.deepEqual(loader.asked, ["Fonts\\FRIZQT__.TTF as framexml-FRIZQT__", "Fonts\\ARIALN.TTF as framexml-ARIALN"]);
  loader.finishAll();
  assert.equal(await wait, "arrived");
});

test("the wait ends when the fonts have arrived, and its limit's timer is cleared", async () => {
  const loader = manualLoader();
  const timers = manualTimers();
  const wait = startFrameXmlInterfaceFonts({ loader, styles, family, ...timers });
  assert.equal(timers.pending.size, 1);
  assert.equal([...timers.pending.values()][0].ms, FRAMEXML_FONT_WAIT_LIMIT_MS, "the default limit");
  let ended;
  void wait.then((how) => { ended = how; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(ended, undefined, "still waiting: no font has arrived and the limit has not passed");
  loader.finishAll();
  assert.equal(await wait, "arrived");
  assert.equal(timers.pending.size, 0, "no timer is left to hold the page or a test process");
});

test("a font that never answers does not hold the mount past the limit", async () => {
  const loader = manualLoader();
  const timers = manualTimers();
  const wait = startFrameXmlInterfaceFonts({ loader, styles, family, limitMs: 750, ...timers });
  assert.equal([...timers.pending.values()][0].ms, 750);
  timers.fire();
  assert.equal(await wait, "late");
  loader.finishAll(); // arriving afterwards changes nothing about the answer
  assert.equal(await wait, "late");
});

test("with no font files there is nothing to wait for", async () => {
  const loader = manualLoader();
  const timers = manualTimers();
  assert.equal(await startFrameXmlInterfaceFonts({ loader, styles: [{ name: "NoFile" }], family, ...timers }), "arrived");
  assert.deepEqual(loader.asked, []);
  assert.equal(timers.pending.size, 0);
});

test("the font loader fetches and publishes a file once, however often and whenever it is asked", async (t) => {
  // The loader publishes through the page's FontFace and document.fonts.
  const published = [];
  const hadFontFace = "FontFace" in globalThis;
  const realFontFace = globalThis.FontFace;
  const realDocument = globalThis.document;
  globalThis.FontFace = class { constructor(name, buffer) { this.family = name; this.bytes = buffer.byteLength; } async load() { return this; } };
  globalThis.document = { ...(realDocument ?? {}), fonts: { add(face) { published.push(face.family); } } };
  t.after(() => {
    if (hadFontFace) globalThis.FontFace = realFontFace; else delete globalThis.FontFace;
    if (realDocument === undefined) delete globalThis.document; else globalThis.document = realDocument;
  });
  const fetched = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const loader = new FrameXmlFontLoader({
    resolve: (file) => `http://gateway.test/client/file?path=${encodeURIComponent(file)}`,
    fetch: async (url) => {
      fetched.push(String(url));
      await gate;
      return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(64) };
    },
  });
  const file = "Fonts\\ARIALN.TTF";
  const first = loader.load(file, "framexml-ARIALN");
  const second = loader.load("fonts\\arialn.ttf", "framexml-ARIALN"); // asked again while the first is in flight
  assert.equal(loader.arrived(file), false);
  let settled = false;
  void loader.settled().then(() => { settled = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false, "not settled while a load is in flight");
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a, b, "one outcome for both questions");
  assert.equal(a.status, "loaded");
  await loader.settled();
  assert.equal(loader.arrived("FONTS\\ARIALN.TTF"), true);
  const third = await loader.load(file, "framexml-ARIALN"); // and after it has arrived
  assert.equal(third, a);
  assert.equal(fetched.length, 1, "one fetch");
  assert.deepEqual(published, ["framexml-ARIALN"], "one face in the page");
  assert.equal(loader.outcomes.length, 1);
});
