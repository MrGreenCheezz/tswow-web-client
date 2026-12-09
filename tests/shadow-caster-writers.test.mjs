import assert from "node:assert/strict";
import test from "node:test";
import { rendererSource } from "./source-pins.mjs";

// P2-01a: the cascades draw only what is registered in the caster list, so a `castShadow` written
// anywhere without its `#shadowCasters.set(...)` beside it is a shadow that silently disappears.
// P2-02a: the scenery walk became per-mesh and per-room helpers.
// 13.09 (09.12): the scan reads the whole renderer family (`rendererSource`) and asks for the registration in the
// writer's own member, not within three lines of it: a reformat or a comment between them is no longer a failure,
// a writer in a member that never registers still is.
const WRITERS = new Set(["#syncSceneryShadows", "#applySceneryShadowFlags", "#syncWmoRoomShadow", "#applyUnitShadow"]);

export function castShadowWriters(text) {
  const lines = text.split("\n");
  // Class members sit at two spaces: `#name(`, `name(`, `readonly #name = (`, `get name(`, `* #name(`.
  const memberLine = /^ {2}(?:(?:private|public|static|readonly|async|get|set|override)\s+|\*\s*)*(#?[A-Za-z_$][\w$]*)\s*(?:[(<=]|:)/;
  const members = [];
  lines.forEach((line, index) => {
    const member = memberLine.exec(line);
    if (member) members.push({ name: member[1], start: index });
  });
  const found = [];
  let current = -1;
  for (let index = 0; index < lines.length; index++) {
    while (current + 1 < members.length && members[current + 1].start <= index) current++;
    const line = lines[index];
    if (!/\.castShadow\s*=(?!=)/.test(line)) continue;
    if (/this\.#sun\.castShadow\s*=/.test(line)) continue;
    const owner = members[current];
    const end = current + 1 < members.length ? members[current + 1].start : lines.length;
    const body = owner ? lines.slice(owner.start, end).join("\n") : "";
    found.push({ line: index + 1, method: owner?.name ?? "", registered: body.includes("#shadowCasters.set(") });
  }
  return found;
}

test("every castShadow writer in the renderer registers the caster list beside it", async () => {
  const writers = castShadowWriters(await rendererSource());
  assert.ok(writers.length > 0, "the scan finds the writers");
  for (const writer of writers) {
    assert.ok(WRITERS.has(writer.method), `line ${writer.line}: castShadow written in ${writer.method}`);
    assert.ok(writer.registered, `line ${writer.line} (${writer.method}): no #shadowCasters.set( in the same member`);
  }
});

test("the scan sees a writer added in another method", async () => {
  const source = await rendererSource();
  const mutated = source.replace("\n  #applyUnitShadow(",
    "\n  #elsewhere(mesh: THREE.Mesh): void {\n    mesh.castShadow = true;\n  }\n\n  #applyUnitShadow(");
  assert.notEqual(mutated, source);
  const stray = castShadowWriters(mutated).filter((writer) => !WRITERS.has(writer.method) || !writer.registered);
  assert.equal(stray.length, 1);
  assert.equal(stray[0].method, "#elsewhere");
  // And a writer in a listed member that does not register is seen too.
  const unregistered = castShadowWriters(source.replace("\n  #applyUnitShadow(",
    "\n  #syncSceneryShadowsless(mesh: THREE.Mesh): void {\n    mesh.castShadow = true;\n  }\n\n  #applyUnitShadow("))
    .filter((writer) => !writer.registered);
  assert.deepEqual(unregistered.map((writer) => writer.method), ["#syncSceneryShadowsless"]);
});
