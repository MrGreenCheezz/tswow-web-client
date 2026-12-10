import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

// The bench draws with a player's settings through RendererGraphicsSettings.ts; the page draws with
// them through ui/Settings.ts. Both must push the same renderer setters with the same setting ids,
// or a bench run "with the owner's settings" quietly draws something else.

/**
 * Every renderer setter call and every setting id it reads, in source order. 09.12: digits in the name too — the
 * scan used to miss `setM2Relief` on both sides, which the running helper showed.
 */
function wiring(source, receiver) {
  const calls = [...source.matchAll(new RegExp(`${receiver}\\??\\.(set[A-Z][A-Za-z0-9]*)\\??\\.?\\(`, "g"))].map((match) => match[1]);
  return { calls, ids: [...source.matchAll(/setting(?:Boolean|Number)\(values, "([^"]+)"\)/g)].map((match) => match[1]) };
}

/**
 * 09.12 (13.09): the helper's wiring as it runs — the setters it calls on a recording renderer and the setting ids it
 * reads, in order — instead of its source text. The page's half stays text: ui/Settings.ts is the old HTML interface
 * (plan 4.17).
 */
async function runHelperWiring() {
  const { applyRendererGraphicsSettings } = await import("../dist/code/browser/render/RendererGraphicsSettings.js");
  const { setParticleDensity } = await import("../dist/code/browser/effects/Particles.js");
  const calls = [];
  const ids = [];
  const renderer = new Proxy({}, { get: (_target, name) => (...args) => { calls.push(String(name)); return args; } });
  const values = new Proxy({}, { get: (_target, id) => { ids.push(String(id)); return undefined; } });
  try {
    applyRendererGraphicsSettings(renderer, values, undefined);
  } finally {
    setParticleDensity(1); // the module global the call set from the defaults
  }
  return { calls, ids };
}

test("the bench's settings helper pushes exactly the renderer settings the page does", async () => {
  const page = await readFile(new URL("../src/browser/ui/Settings.ts", import.meta.url), "utf8");
  const start = page.indexOf("export function applySettings(");
  const end = page.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start, "applySettings is where the page pushes its settings");
  const pageWiring = wiring(page.slice(start, end), "game\\.renderer");
  const helperWiring = await runHelperWiring();
  assert.ok(pageWiring.calls.length >= 13, "the page's renderer setters were found");
  assert.deepEqual(helperWiring.calls, pageWiring.calls, "same setters, same order");
  const graphics = pageWiring.ids.filter((id) => helperWiring.ids.includes(id));
  assert.deepEqual(helperWiring.ids, graphics, "same setting ids read for the renderer");
  for (const id of ["experimentalSceneryShadows", "experimentalAmbientOcclusion", "grassRadius", "objectDistance"]) {
    assert.ok(helperWiring.ids.includes(id), id);
  }
});
