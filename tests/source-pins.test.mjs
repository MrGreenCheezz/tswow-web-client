// 13.09 (pins9): the pin helpers fail when the rule they pin is gone, and only then.
import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";

import {
  allCallArguments, alternativeTerms, assertEverySiteHooked, assertGuard, assertOrder, assertSomeGuard,
  assignedExpression, assignedExpressions, blockAfter, callArguments, callArgumentsAt, conditionTerms, familyFunction,
  familyMember, familySource, functionAmong, functionSource,
  guardedBlock, guardOf, ifCondition, ifConditions, inert, initializerOf, memberAmong, memberSource, methodHarness,
  methodHarnessWith, mutated, productFactors, rendererHarness, rendererMember, rendererSource, SOURCE_FAMILIES, squeezed,
  topLevelDeclarations, topLevelSource, withInertFields,
} from "./source-pins.mjs";

const SOURCE = [
  "class A {",
  "  #first(): void {",
  "    const viewed = a && !b;",
  "    if (!fromCamera && viewed && check(x, y && z)) {",
  "      selected = this.#walk(placed, player);",
  "    }",
  "    if (binds) this.#bind(placed, 1);",
  "    other();",
  "  }",
  "",
  "  async #second(value: number): Promise<void> {",
  "    one();",
  "    two();",
  "  }",
  "}",
  "",
].join("\n");

test("a member's body runs from its declaration to its own closing brace", () => {
  const first = memberSource(SOURCE, "#first");
  assert.ok(first.startsWith("  #first(): void {"));
  assert.ok(first.endsWith("    other();\n  }\n"));
  assert.ok(memberSource(SOURCE, "#second").includes("two();"));
  assert.throws(() => memberSource(SOURCE, "#third"), "a renamed member fails loudly");
});

// 09.12 (lane helpers): the gap three lanes worked around (`generatorMember`, `rendererGenerator`, `rendererField`,
// `fieldSource`, `objectMemberSource`, `methodAt`): a generator, a field and an object literal's method are members too.
test("a generator, a field and an object literal's method or hook are found as members", () => {
  const source = [
    "class B {",
    "  readonly #table: Record<string, number> = {",
    "    \"a.b\": 0, // the start",
    "  };",
    "  #scale = 1;",
    "  * #meshes(unit: Unit): Generator<Mesh> {",
    "    yield unit.mesh;",
    "  }",
    "  *#steps() {",
    "    yield 1;",
    "  }",
    "}",
    "const bench = {",
    "  prepare() {",
    "    return 1;",
    "  },",
    "  async run() {",
    "    const start = await frame();",
    "    return { start };",
    "  },",
    "};",
    "function enter() {",
    "  client.onLoaded = () => {",
    "    coordinator.loaded();",
    "  };",
    "  hooks({ onSwing: (swing) => { react(swing, \"}\"); }, other: 1 });",
    "}",
    "",
  ].join("\n");
  assert.ok(memberSource(source, "#meshes").includes("yield unit.mesh;") && !memberSource(source, "#meshes").includes("#steps"));
  assert.ok(memberSource(source, "#steps").startsWith("  *#steps() {"));
  assert.equal(memberSource(source, "#table"), "  readonly #table: Record<string, number> = {\n    \"a.b\": 0, // the start\n  };");
  assert.equal(memberSource(source, "#scale"), "  #scale = 1;");
  const run = memberSource(source, "run");
  assert.ok(run.startsWith("  async run() {") && run.includes("return { start };") && !run.includes("prepare"), "an object literal's method at class indent");
  assert.equal(memberSource(source, "onLoaded"), "onLoaded = () => {\n    coordinator.loaded();\n  }", "an assigned hook");
  assert.equal(memberSource(source, "onSwing"), "onSwing: (swing) => { react(swing, \"}\"); }", "a hook in a literal; a brace in a string is text");
  assert.throws(() => memberSource(source, "#gone"), /is declared/, "a renamed member fails loudly");
  assert.throws(() => memberSource(source.replace("  * #meshes(", "  * #meshList("), "#meshes"), /is declared/, "a renamed generator fails loudly");
  assert.throws(() => memberSource(source.replace("  #scale = 1;", "  #scale: number;"), "#scale"), /is declared/,
    "a field without its initializer is not read as one");
  assert.ok(memberAmong(["class C {\n  #x = 2;\n}\n", source], "#steps").includes("yield 1;"), "the family search knows generators");
});

test("a module function and a module declaration are read by name, to their brace at column 0", () => {
  const source = "const LIMIT = 3;\nexport async function load<T>(url: string): Promise<T> {\n  if (x) {\n    return y;\n  }\n}\n"
    + "interface Entry {\n  key: string;\n}\nfunction other() {}\n";
  assert.equal(functionSource(source, "load"), "export async function load<T>(url: string): Promise<T> {\n  if (x) {\n    return y;\n  }\n}\n");
  assert.throws(() => functionSource(source, "loaded"), /is declared/);
  assert.equal(topLevelSource(source, "interface Entry"), "interface Entry {\n  key: string;\n}");
  assert.throws(() => topLevelSource(source, "interface Gone"), /is declared/);
});

test("a block is read by the head that opens it, once, braces balanced", () => {
  const source = "if (hold) {\n  a();\n  if (b) { c(); }\n} else {\n  d();\n}\nif (other) x();\n";
  assert.equal(blockAfter(source, "if (hold) {"), "\n  a();\n  if (b) { c(); }\n");
  assert.equal(blockAfter(source, "if (hold)"), "\n  a();\n  if (b) { c(); }\n");
  assert.equal(blockAfter(source, "else {", source.indexOf("if (b)")), "\n  d();\n");
  assert.throws(() => blockAfter(source, "if (gone)"), /is there/);
  assert.throws(() => blockAfter(`${source}if (hold) {}\n`, "if (hold)"), /once/, "a second such head is not a guess");
  assert.throws(() => blockAfter(source, "if (other)"), /opens a block/, "a single statement is not a block");
});

test("a guard is read as its top-level terms, whatever their order and formatting", () => {
  assert.deepEqual(conditionTerms("a &&\n  b(c && d) && !e"), ["a", "b(c && d)", "!e"]);
  assert.deepEqual(guardOf(SOURCE, "this.#walk(placed, player)"), ["!fromCamera", "viewed", "check(x, y && z)"]);
  assert.deepEqual(guardOf(SOURCE, "this.#bind(placed, 1)"), ["binds"]);
  assertGuard(SOURCE, "this.#walk(placed, player)", ["viewed", "!fromCamera"], "held");
  assert.throws(() => assertGuard(SOURCE, "this.#walk(placed, player)", ["!entered"], "missing"), /holds !entered/);
  assert.throws(() => guardOf(SOURCE, "other()"), /no if/, "an unguarded call has no guard");
  assert.throws(() => guardOf(SOURCE, "this.#gone()"), /is made/);
});

// 09.12 (lane helpers): the gap `guardedBlock` and `assertSomeGuard` were written around: a guard covers every statement
// of its block, after a comment too; the innermost `if` that holds the call is the guard.
test("a guard covers its whole block: a later statement, a comment before the call, an inner if", () => {
  const source = [
    "  #update(): void {",
    "    if (cinematic && ready) { // the faithful profile skips it",
    "      this.#pump();",
    "      this.#glows.update(a, b);",
    "      if (near) this.#pools.update();",
    "    } else {",
    "      this.#glows.clear();",
    "    }",
    "    if (a // why",
    "      && b) {",
    "      // first a comment",
    "      this.#late();",
    "    }",
    "    this.#after();",
    "  }",
  ].join("\n");
  assert.deepEqual(guardOf(source, "this.#glows.update(a, b)"), ["cinematic", "ready"], "a later statement of the block");
  assert.deepEqual(guardOf(source, "this.#pools.update()"), ["near"], "the innermost if");
  assert.deepEqual(guardOf(source, "this.#late()"), ["a", "b"], "comments in the condition and before the call");
  assert.throws(() => guardOf(source, "this.#glows.clear()"), /no if/, "the else branch is not under the condition");
  assert.throws(() => guardOf(source, "this.#after()"), /no if/, "a statement after the block is not under it");
  assert.throws(() => guardOf(source.replace("    } else {", "    }\n    {"), "this.#glows.clear()"), /no if/);
  const block = guardedBlock(source, "this.#glows.update(a, b)");
  assert.deepEqual(block.terms, ["cinematic", "ready"]);
  assertOrder(block.body, ["this.#pump()", "this.#glows.update("], "the block holds both");
  assert.equal(block.elseBody.trim(), "this.#glows.clear();");
  assert.equal(guardedBlock(source, "this.#late()").elseBody, undefined);
  assert.throws(() => guardedBlock(source.replace("    if (cinematic && ready) {", "    {"), "this.#glows.update(a, b)"), /no if/,
    "a block that lost its guard fails");
});

test("an if is found by the head of its condition; every if's terms, and some if holding all of them", () => {
  const source = "if (warmDue(serial, at) && !held) { prune(); }\nif (x) y();\nif (x) {\n  z();\n  if (deep && /* c */ more) w();\n}\n";
  assert.equal(ifCondition(source, "warmDue("), "warmDue(serial, at) && !held");
  assert.throws(() => ifCondition(source, "coldDue("), /is made/);
  assert.throws(() => ifCondition(`${source}if (warmDue(1)) {}\n`, "warmDue("), /once/);
  assert.deepEqual(ifConditions(source), [["warmDue(serial, at)", "!held"], ["x"], ["x"], ["deep", "/* c */ more"]]);
  assertSomeGuard(source, ["!held", "warmDue(serial, at)"], "held");
  assert.throws(() => assertSomeGuard(source, ["!held", "x"], "split"), /an if/, "terms of two different ifs are not one guard");
  assert.deepEqual(alternativeTerms("a || (b || c) ||\n d && e"), ["a", "(b || c)", "d && e"]);
  assert.equal(squeezed("call(a,\n  b) // why\n"), "call(a,b)");
});

test("a product is read as its top-level factors", () => {
  assert.deepEqual(productFactors("a(b * c, d)\n  * (e ? f : g * h) * 2 ** 3"), ["a(b * c, d)", "(e ? f : g * h)", "2 ** 3"]);
});

test("a call's arguments are read by position: of the one call, of the call that starts so, of every call", () => {
  const source = "draw(a, /* why */ b(c, d),\n  e);\nfoo.draw(x);\nredraw(q);\npaint(1, 2);\npaint(3, // n\n 4);\n";
  assert.deepEqual(callArguments(source, "redraw"), ["q"]);
  assert.throws(() => callArguments(source, "paint"), /once/, "a callee called twice is not a guess");
  assert.deepEqual(callArgumentsAt(source, "paint(3", "paint"), ["3", "4"]);
  assert.throws(() => callArgumentsAt(source, "paint(5", "paint"), /is made/);
  assert.throws(() => callArgumentsAt(source, "paint(", "paint"), /once/);
  assert.deepEqual(allCallArguments(source, "draw"), [["a", "b(c, d)", "e"], ["x"]], "foo.draw too; redraw is another callee");
  assert.deepEqual(allCallArguments(source, ".draw"), [["x"]]);
  assert.deepEqual(allCallArguments(source, "paint"), [["1", "2"], ["3", "4"]]);
});

test("an assignment and a declaration are read by their target, to their own semicolon", () => {
  const source = [
    "class A {",
    "  readonly #strength = 1;",
    "  #enabled: boolean = false;",
    "  #update(): void {",
    "    const until = this.#serial +",
    "      LIMIT; // why",
    "    let held: Set<number> | undefined = pick(a, { b: 1; });",
    "    visual.frame.visible = shown && admitted;",
    "    other.visual.frame.visible = never;",
    "    unit.height = 1;",
    "    unit.height = scale * 2;",
    "  }",
  ].join("\n");
  assert.equal(assignedExpression(source, "const until"), "this.#serial + LIMIT");
  assert.equal(assignedExpression(source, "visual.frame.visible"), "shown && admitted", "not the tail of a longer target");
  assert.throws(() => assignedExpression(source, "unit.height"), /once/);
  assert.throws(() => assignedExpression(source, "unit.width"), /once \(found 0\)/);
  assert.deepEqual(assignedExpressions(source, "unit.height"), ["1", "scale * 2"]);
  assert.throws(() => assignedExpressions(source, "unit.width"), /is assigned/);
  assert.equal(initializerOf(source, "until"), "this.#serial + LIMIT");
  assert.equal(initializerOf(source, "held"), "pick(a, { b: 1; })");
  assert.equal(initializerOf(source, "#strength"), "1", "a class field");
  assert.equal(initializerOf(source, "#enabled"), "false");
  assert.throws(() => initializerOf(source, "#gone"), /declared once/);
  assert.throws(() => initializerOf(`${source}\nconst until = 2;`, "until"), /declared once \(found 2\)/);
});

test("an order holds only when every needle follows the one before", () => {
  assertOrder(SOURCE, ["one();", "two();"], "in order");
  assert.throws(() => assertOrder(SOURCE, ["two();", "one();"], "reversed"));
  assertOrder(SOURCE, [/const viewed/, "this.#bind("], "a pattern and a string");
});

test("every site of a call is followed by its hook in its own member", () => {
  const source = "  #a(): void {\n    mesh.castShadow = true;\n    this.#register(mesh);\n  }\n"
    + "  #b(): void {\n    leaf.castShadow = false;\n    this.#register(leaf);\n  }\n";
  assert.equal(assertEverySiteHooked(source, ".castShadow = ", "this.#register(", "hooked"), 2);
  assert.equal(assertEverySiteHooked(source, /\.castShadow = /, "this.#register(", "hooked"), 2);
  const unhooked = mutated(source, "    this.#register(leaf);\n", "");
  assert.throws(() => assertEverySiteHooked(unhooked, ".castShadow = ", "this.#register(", "unhooked"), /is followed by/,
    "a hook in the next member does not count");
  assert.throws(() => assertEverySiteHooked(source, ".receiveShadow = ", "this.#register(", "none"), /occurs/);
  assert.throws(() => mutated(source, "absent", "x"), /applies/, "a mutation that misses its target fails");
});

test("a method harness runs the member's own code; what the test did not set is inert", async () => {
  const source = "import { helper } from \"./x.js\";\nconst LIMIT = 3;\nexport class Owner {\n  #count = 0;\n  #step(value: number): number {\n    this.#sink.publish(helper(value));\n    if (this.#other.size > 0) return -1;\n    for (const item of this.#list) value += item;\n    return Math.min(value, LIMIT);\n  }\n}\n";
  const Harness = await methodHarness(source, "Owner", ["#step"], { LIMIT: 3 });
  const harness = withInertFields(new Harness());
  assert.equal(harness.step(1), 1, "helper, sink, other and list are inert");
  harness.list = [5];
  assert.equal(harness.step(1), 3, "a field the test sets is the method's own");
  assert.equal(inert.size > 0, false);
  assert.deepEqual([...inert], []);
  assert.equal(await harness, harness, "a harness instance is not a thenable: awaiting it gives it back");
});

// 09.12 (lane helpers): the file's own module-level constants and functions, compiled from its text for a harness (was
// `topLevelFunctions`, functions only, and twenty constants lifted by hand in tests/spell-matrix-propagation.test.mjs).
test("module-level constants and functions come from the source itself, fresh per call", () => {
  const source = [
    "import { clamp } from \"./math.js\";",
    "const RANGE = 4, SPARE = 1;",
    "const RANGE_SQUARED = RANGE ** 2;",
    "const _scratch = { x: 0 };",
    "export function within(distance: number): boolean {",
    "  return distance * distance <= RANGE_SQUARED && clamp(distance) >= 0;",
    "}",
    "export class Owner {",
    "  #near(distance: number): boolean {",
    "    _scratch.x = distance;",
    "    return within(distance) && _scratch.x === distance;",
    "  }",
    "}",
    "",
  ].join("\n");
  const own = topLevelDeclarations(ts, source, ["within", "_scratch", "RANGE_SQUARED", "RANGE"], { clamp: (x) => x });
  assert.equal(own.RANGE_SQUARED, 16, "a constant sees the one it is computed from");
  assert.equal(own.within(4), true);
  assert.equal(own.within(5), false, "the function's own rule");
  assert.notEqual(topLevelDeclarations(ts, source, ["_scratch"])._scratch, own._scratch, "each call compiles fresh values");
  assert.equal(topLevelDeclarations(ts, source, ["within"]).within(1), false, "an unlisted name is inert (RANGE_SQUARED, clamp)");
  assert.throws(() => topLevelDeclarations(ts, source, ["GONE"]), /declared once/);
  const Harness = methodHarnessWith(ts, source, "Owner", ["#near"], { ...own });
  const h = withInertFields(new Harness());
  assert.equal(h.near(3), true);
  assert.equal(h.near(6), false, "the harness runs on the source's own constant and function");
  const broken = mutated(source, "<= RANGE_SQUARED", "<= RANGE_SQUARED * 4");
  const Mutant = methodHarnessWith(ts, broken, "Owner", ["#near"], topLevelDeclarations(ts, broken, ["within", "_scratch", "RANGE_SQUARED", "RANGE"], { clamp: (x) => x }));
  assert.equal(new Mutant().near(6), true, "a broken rule in the source is the harness's rule");
});

test("a member is found in whichever file of the family declares it, and only when exactly one does", async () => {
  const moved = "export class Part {\n  #second(value: number): void {\n    three();\n  }\n}\n";
  const rest = SOURCE.replace(/  async #second[\s\S]*?\n  }\n/, "");
  assert.ok(memberAmong([rest, moved], "#second").includes("three();"), "the member moved to another file is still found");
  assert.ok(memberAmong([rest, moved], "#first").includes("this.#walk("), "a member that stayed is found where it was");
  assert.throws(() => memberAmong([SOURCE, moved], "#second"), /exactly one file/, "two declarations are an error, not a guess");
  assert.throws(() => memberAmong([rest], "#second"), /exactly one file/, "a renamed member fails loudly");
  const whole = await rendererSource();
  assert.ok(whole.includes("export class WorldRenderer3D"), "the family's text holds the renderer");
  assert.ok((await rendererMember("#updateUnits")).includes("#updateUnits("), "a real member of the renderer is found");
  const Harness = await rendererHarness(["#unitOpacityMeshes"]);
  assert.equal(typeof Harness.prototype.unitOpacityMeshes, "function", "a renderer harness compiles the family's member");
  await assert.rejects(rendererHarness(["#noSuchMember"]), /#noSuchMember/);
});

test("a signature without a body is not the member; an object literal's method is found at any depth", () => {
  const text = [
    "export interface Stage {",
    "  dispose(): void;",
    "  resize(width: number, height: number): void; // called by the host",
    "}",
    "",
    "export class RealStage implements Stage {",
    "  resize(width: number): void;",
    "  resize(width: number, height?: number): void {",
    "    this.#apply(width, height);",
    "  }",
    "",
    "  dispose(): void {",
    "    this.#release();",
    "  }",
    "}",
    "",
  ].join("\n");
  const onlySignature = "export interface Other {\n  dispose(): void;\n}\n";
  assert.ok(memberSource(text, "dispose").includes("this.#release();"), "the interface's line above the class is passed over");
  assert.ok(memberSource(text, "resize").includes("this.#apply(width, height);"), "so is an overload and a signature with a comment");
  assert.ok(memberAmong([onlySignature, text], "dispose").includes("this.#release();"),
    "a file that only declares the signature is not the file that declares the member");
  assert.throws(() => memberSource(onlySignature, "dispose"), /dispose is declared/, "a signature alone is no member");
  const literal = "export function make(): Host {\n  return {\n    hooks: {\n      returnFromWorld(reason: string): void {\n        leave(reason);\n      },\n    },\n  };\n}\n";
  assert.ok(memberAmong([text, literal], "returnFromWorld").includes("leave(reason);"),
    "an object literal's method deeper than class indentation is found in its file of the family");
  assert.throws(() => memberAmong([literal, literal], "returnFromWorld"), /exactly one file/);
  assert.throws(() => memberAmong([text], "returnFromWorld"), /exactly one file/);
});

test("a part outside the renderer is a named family: its member or module function is found in whichever file holds it", async () => {
  const stayed = "import { x } from \"./x.js\";\n\nexport function first(): void {\n  one();\n}\n\nasync function second(value: number): Promise<void> {\n  two();\n}\n";
  const moved = "// the part's new file\nexport async function second(value: number): Promise<void> {\n  two();\n  three();\n}\n";
  const rest = stayed.replace(/\nasync function second[\s\S]*?\n}\n/, "\n");
  assert.ok(functionAmong([rest, moved], "second").includes("three();"), "the function moved to another file is still found");
  assert.ok(functionAmong([rest, moved], "first").includes("one();"), "a function that stayed is found where it was");
  assert.throws(() => functionAmong([stayed, moved], "second"), /exactly one file/, "two declarations are an error, not a guess");
  assert.throws(() => functionAmong([rest], "second"), /exactly one file/, "a renamed function fails loudly");
  assert.ok((await familyFunction("enterWorld", "enterWorld")).startsWith("export async function enterWorld("),
    "a real module function of a part is found by the part's name");
  assert.ok((await familySource("loop")).includes("export function recentFrameHitches("), "the part's text holds its file");
  assert.equal(await familyMember("renderer", "#updateUnits"), await rendererMember("#updateUnits"),
    "the renderer is one of the families");
  assert.ok((await familyFunction(["browser/game/Loop.ts"], "lastFrameHitch")).includes("FrameHitch"), "a list of paths is a family too");
  await assert.rejects(familySource("noSuchPart"), /listed in SOURCE_FAMILIES/, "an unlisted part fails loudly");
  for (const [name, files] of Object.entries(SOURCE_FAMILIES)) {
    assert.ok((await familySource(name)).length > 0, `every file of ${name} exists: ${files.join(", ")}`);
  }
});
