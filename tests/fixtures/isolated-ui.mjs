// Loads one browser module on its own, with its imports replaced.
//
// A native panel imports the DOM handles, the world context and a dozen siblings, so testing one
// rule in it through the real module graph needs a browser. This transpiles the single file to
// CommonJS and hands it a `require` that answers from `modules`: every import the test names gets
// what the test passed, real or fake, and every other import gets an empty stub whose members are
// no-op functions. A module whose values the code under test really reads (ActionBarProtocol's
// arithmetic, the bindings table, the world context shared with another real module) therefore
// has to be passed in as is — the stub answers `undefined` to every call and is not iterable.
//
// A key of `modules` is the import as the module under test writes it. A key that none of its imports
// is written as replaces nothing, and the test would run on the empty stub without saying so — that is
// what a moved file leaves behind — so such a key is an error here.
import { readFile } from "node:fs/promises";
import ts from "typescript";

const sources = new URL("../../src/", import.meta.url);

/** Any module under src/, by its path without the extension: `isolatedModule("browser/input/Actions", …)`. */
export async function isolatedModule(path, modules = {}) {
  const asked = new Set();
  const exports = await load(path, modules, asked);
  refuseUnaskedKeys(path, modules, asked);
  return exports;
}

/** Loads the module and adds every import it writes, static or dynamic, to `asked`. */
async function load(path, modules, asked) {
  const source = await readFile(new URL(`${path}.ts`, sources), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } }).outputText;
  for (const match of js.matchAll(/\brequire\((["'])([^"']+)\1\)/g)) asked.add(match[2]);
  const exports = {};
  new Function("require", "exports", js)((name) => modules[name] ?? new Proxy({}, {
    get: () => () => {},
  }), exports);
  return exports;
}

function refuseUnaskedKeys(path, modules, asked) {
  const unasked = Object.keys(modules).filter((key) => !asked.has(key));
  if (unasked.length === 0) return;
  throw new Error(`${path}: ${unasked.map((key) => `"${key}"`).join(", ")} replace${unasked.length === 1 ? "s" : ""} nothing — `
    + `the module's imports are written ${[...asked].sort().map((name) => `"${name}"`).join(", ")}`);
}

/** A module under src/browser/ui/, by its file name: `isolatedUi("ActionBar", …)`. */
export function isolatedUi(file, modules) {
  return isolatedModule(`browser/ui/${file}`, modules);
}

/**
 * The action slots (ActionSlots.ts) and the HTML rows that draw them (ActionBar.ts), over one table of
 * replaced imports and wired to each other: both modules' exports, as one object.
 */
export async function isolatedActionBar(modules) {
  // One table serves both modules, so a key has to be asked for by either of them.
  const asked = new Set();
  const hosts = await isolatedUi("HtmlWindowHosts");
  const slots = await load("browser/ui/ActionSlots", { "./HtmlWindowHosts.js": hosts, ...modules }, asked);
  const rows = await load("browser/ui/ActionBar", { "./HtmlWindowHosts.js": hosts, "./ActionSlots.js": slots, ...modules }, asked);
  refuseUnaskedKeys("browser/ui/ActionSlots and browser/ui/ActionBar", modules, asked);
  return { ...slots, ...rows };
}
