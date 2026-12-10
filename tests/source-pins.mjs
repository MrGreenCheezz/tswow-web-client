// 13.09 (pins9): the few text pins that stay — what behaviour cannot show without a whole renderer (an order inside
// one method, a guard on one call) — are written through these helpers, so a pin names the least text that says it:
// the call it guards and the terms of its condition, not a window of characters around them. A lane that moves,
// reformats or extends the surrounding lines does not break such a pin; one that drops the rule does.
// 09.12 (lane helpers): the one helper module. The five lanes' own helper files of 09.12 were folded in here, one helper
// per job; `tests/source-pins.test.mjs` shows each failing when the rule it pins is gone.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sources = new Map();

/** The text of a file under `src/`, read once per test process. */
export async function readSource(path) {
  let text = sources.get(path);
  if (text === undefined) {
    text = (await readFile(new URL(`../src/${path}`, import.meta.url), "utf8")).replace(/\r\n/g, "\n");
    sources.set(path, text);
  }
  return text;
}

/* --- Where a piece of text is: members, functions, declarations, blocks ------------------------------------------ */

const MODIFIERS = "(?:(?:private|public|protected|static|readonly|declare|override|async|get|set) )*";

function escaped(text) {
  return text.replace(/[.*+?^${}()|[\]\\#]/g, "\\$&");
}

/**
 * A class member's declaration at class indentation: a method, getter or setter (`  #name(`, `  async name(`,
 * `  get name(`), a generator (`  *#name(`, `  * name(`) or a field with an initializer (`  readonly #name: T = …`).
 */
function memberDeclaration(name) {
  return new RegExp(`\\n  ${MODIFIERS}(?:\\*\\s*)?${escaped(name)}(?:\\(|[?!]?(?::[^\\n;]*?)? = )`, "g");
}

/**
 * The first declaration of class member `name` in `source` that has a body or an initializer. A signature without a
 * body (`  dispose(): void;` in an interface above the class, or an overload) is passed over: 09.12, a pin on
 * `dispose` of a file that declares an interface first read the interface's line as the member.
 */
function classMemberMatch(source, name) {
  const declaration = memberDeclaration(name);
  for (let match = declaration.exec(source); match; match = declaration.exec(source)) {
    if (!match[0].endsWith("(")) return match;
    const close = skipCode(source, match.index + match[0].length, ")");
    if (close < 0) return match;
    // After the parameter list a signature reaches its `;` before any `{`; a method reaches the `{` of its body.
    const rest = source.slice(close + 1, source.indexOf("\n", close) < 0 ? source.length : source.indexOf("\n", close));
    if (!/^[^{]*;\s*(?:\/\/.*)?$/.test(rest)) return match;
  }
  return null;
}

const OBJECT_MEMBER_PARAMETERS = "\\([^)]*\\)";
function objectMemberDeclaration(name) {
  return new RegExp(`[\\s{,.]${escaped(name)}(?:\\s*[:=]\\s*(?:async\\s*)?${OBJECT_MEMBER_PARAMETERS}\\s*=>\\s*\\{|${OBJECT_MEMBER_PARAMETERS}\\s*(?::\\s*[\\w<>[\\]|. ]+)?\\{)`);
}

/**
 * The text of one member of `source`, from its declaration:
 * - a class member (method, getter, setter, generator) up to its closing brace at class indentation (`\n  }`), and a
 *   class field up to the `;` that ends its initializer;
 * - when no class member has the name, an object-literal method or an assigned hook at any indent (`name(…) {`,
 *   `name: (…) => {`, `x.name = (…) => {`; the first one) up to its balanced closing brace.
 * Throws when the member is not there, so a renamed member fails loudly.
 */
export function memberSource(source, name) {
  const match = classMemberMatch(source, name);
  if (!match) return objectMemberSource(source, name);
  const start = match.index + 1;
  if (!match[0].endsWith("(")) return source.slice(start, statementEnd(source, match.index + match[0].length, `field ${name}`) + 1);
  // A class member closes with `\n  }\n`; a method of an object literal at the same indent with `\n  },\n`.
  const close = /\n {2}\},?\n/g;
  close.lastIndex = start;
  const end = close.exec(source);
  assert.ok(end, `member ${name} has a body`);
  return source.slice(start, end.index + 4) + "\n";
}

function objectMemberSource(source, name) {
  const match = objectMemberDeclaration(name).exec(source);
  assert.ok(match, `member ${name} is declared`);
  const open = match.index + match[0].length - 1; // the match ends at the block's `{`
  return source.slice(match.index + 1, closingBrace(source, open) + 1);
}

/** The index of the `;` that ends the statement whose text continues at `from` (brackets balanced). */
function statementEnd(source, from, what) {
  let depth = 0;
  for (let index = from; index < source.length; index++) {
    const char = source[index];
    if (char === "(" || char === "[" || char === "{") depth++;
    else if (char === ")" || char === "]" || char === "}") depth--;
    else if (char === ";" && depth === 0) return index;
  }
  assert.fail(`${what} ends`);
}

/** The index of the `}` that closes the `{` at `open`, skipping strings, template literals and comments. */
function closingBrace(source, open) {
  const end = skipCode(source, open + 1, "}");
  assert.ok(end >= 0, `the block at ${open} is closed`);
  return end;
}

/**
 * From `from`, the index of the first `close` at depth 0, where strings, template literals (with their `${…}`) and
 * comments are skipped; -1 when the text ends first.
 */
function skipCode(source, from, close) {
  let depth = 0;
  for (let index = from; index < source.length; index++) {
    const char = source[index];
    if (char === "/" && source[index + 1] === "/") index = source.indexOf("\n", index) < 0 ? source.length : source.indexOf("\n", index);
    else if (char === "/" && source[index + 1] === "*") index = source.indexOf("*/", index + 2) + 1 || source.length;
    else if (char === "\"" || char === "'") {
      for (index++; index < source.length && source[index] !== char && source[index] !== "\n"; index++) if (source[index] === "\\") index++;
    } else if (char === "`") {
      for (index++; index < source.length && source[index] !== "`"; index++) {
        if (source[index] === "\\") index++;
        else if (source[index] === "$" && source[index + 1] === "{") index = skipCode(source, index + 2, "}");
        if (index < 0) return -1;
      }
    } else if (char === "{" || char === "(" || char === "[") depth++;
    else if (char === "}" || char === ")" || char === "]") {
      if (depth === 0 && char === close) return index;
      depth--;
    }
  }
  return -1;
}

/**
 * 09.12: the files the world renderer's members live in. A pin names a member, not a file, so a member moved out of
 * `WorldRenderer3D.ts` into a file listed here keeps its pins: this list is the one place a split has to touch.
 */
export const RENDERER_FAMILY = ["browser/render/WorldRenderer3D.ts"];

/** The text of every file of the renderer family, joined: for the rare pin that has to search all of it. */
export async function rendererSource(family = RENDERER_FAMILY) {
  return (await Promise.all(family.map((path) => readSource(path)))).join("\n");
}

/**
 * The class member `name` (see {@link memberSource}) from whichever of `texts` (file texts) declares it. Throws when
 * none does, and when more than one does: a pin must not pass on another class's member of the same name.
 */
export function memberAmong(texts, name) {
  let declaring = texts.filter((text) => classMemberMatch(text, name));
  // No class of the family has it: an object literal's method or an assigned hook may (as {@link memberSource} reads).
  if (declaring.length === 0) declaring = texts.filter((text) => objectMemberDeclaration(name).test(text));
  assert.equal(declaring.length, 1, `member ${name} is declared in exactly one file of the family (found ${declaring.length})`);
  return memberSource(declaring[0], name);
}

/** The renderer's member `name` (method, generator, getter or field), wherever in the renderer family it is declared. */
export async function rendererMember(name, family = RENDERER_FAMILY) {
  return memberAmong(await Promise.all(family.map((path) => readSource(path))), name);
}

/**
 * The text of one module-level function (`function name(` or `function name<`, optionally `export`/`async`), from its
 * declaration to the closing brace at column 0. Throws when the function is not there, so a renamed function fails
 * loudly. For files such as `game/Loop.ts` whose logic lives in module functions rather than class members.
 * A function whose body holds code at column 0 (`installRenderBenchmarkConsoles` in `browser/main.ts` wraps module
 * code without indenting it) is cut at the first column-0 brace: read the piece you pin with {@link blockAfter}.
 */
export function functionSource(source, name) {
  const match = functionDeclaration(name).exec(source);
  assert.ok(match, `function ${name} is declared`);
  const start = match.index + 1;
  const end = source.indexOf("\n}\n", start);
  assert.ok(end > start, `function ${name} has a body`);
  return source.slice(start, end + 3);
}

function functionDeclaration(name) {
  return new RegExp(`\\n(?:export )?(?:async )?function ${escaped(name)}\\s*[(<]`);
}

/**
 * 09.12, second wave: the files each part of the client is written in. A pin names the part and a member or a module
 * function of it, not a file: when a split moves code into a new file of the part, that file is added here and no
 * test changes. A part that is one file today is listed all the same.
 */
export const SOURCE_FAMILIES = {
  renderer: RENDERER_FAMILY,
  enterWorld: ["browser/app/EnterWorld.ts"],
  worldMount: ["browser/framexml/runtime/FrameXmlWorldMount.ts"],
  login: ["browser/app/Login.ts"],
  page: ["browser/main.ts"],
  loop: ["browser/game/Loop.ts"],
  controls: ["browser/input/Controls.ts"],
  movement: ["browser/input/Movement.ts"],
  gateway: ["gateway/Gateway.ts"],
  gatewayConfiguration: ["gateway/GatewayConfiguration.ts"],
  // The class, then its packet handlers by topic (13.13): a handler is a module function `handle…(client, packet)`.
  worldClient: [
    "world/WorldClient.ts",
    "world/AuctionHandlers.ts", "world/CalendarHandlers.ts", "world/ChannelHandlers.ts",
    "world/CharacterProgressHandlers.ts", "world/ChatHandlers.ts", "world/CombatHandlers.ts",
    "world/ContactHandlers.ts", "world/CooldownHandlers.ts", "world/DeathHandlers.ts", "world/DuelHandlers.ts",
    "world/GameObjectHandlers.ts", "world/GossipHandlers.ts", "world/GroupHandlers.ts", "world/GuildBankHandlers.ts",
    "world/GuildHandlers.ts", "world/ItemHandlers.ts", "world/LfgHandlers.ts", "world/LfgQueueHandlers.ts",
    "world/LootHandlers.ts", "world/LootRollHandlers.ts", "world/MailHandlers.ts", "world/MovementControlHandlers.ts",
    "world/PartyHandlers.ts", "world/PetHandlers.ts", "world/PetitionHandlers.ts", "world/PvpHandlers.ts",
    "world/QuestLogHandlers.ts", "world/SessionHandlers.ts", "world/SpellCastHandlers.ts",
    "world/SpellLogHandlers.ts", "world/TimeHandlers.ts", "world/TradeHandlers.ts", "world/TrainerHandlers.ts",
    "world/WorldHandlers.ts",
  ],
  terrain: ["browser/terrain/Terrain.ts"],
  glueStage: ["browser/glue/GlueModelStage.ts"],
};

function familyFiles(family) {
  const files = typeof family === "string" ? SOURCE_FAMILIES[family] : family;
  assert.ok(Array.isArray(files) && files.length > 0, `source family ${String(family)} is listed in SOURCE_FAMILIES`);
  return files;
}

async function familyTexts(family) {
  return Promise.all(familyFiles(family).map((path) => readSource(path)));
}

/** The text of every file of a family (a name from {@link SOURCE_FAMILIES}, or a list of paths), joined. */
export async function familySource(family) {
  return (await familyTexts(family)).join("\n");
}

/** The class member `name` from whichever file of the family declares it; exactly one must ({@link memberAmong}). */
export async function familyMember(family, name) {
  return memberAmong(await familyTexts(family), name);
}

/** The module function `name` ({@link functionSource}) from whichever of `texts` declares it; exactly one must. */
export function functionAmong(texts, name) {
  const declaring = texts.filter((text) => functionDeclaration(name).test(text));
  assert.equal(declaring.length, 1, `function ${name} is declared in exactly one file of the family (found ${declaring.length})`);
  return functionSource(declaring[0], name);
}

/** The module function `name` from whichever file of the family declares it. */
export async function familyFunction(family, name) {
  return functionAmong(await familyTexts(family), name);
}

/**
 * The text of one module-level declaration that starts a line with `head` (`interface WmoGroupGeometryEntry`,
 * `const FOO`, `class Bar`, optionally `export`ed), up to its closing brace at column 0. For a type whose fields a pin
 * names.
 */
export function topLevelSource(source, head) {
  const at = source.indexOf(`\n${head}`) >= 0 ? source.indexOf(`\n${head}`) + 1 : source.indexOf(`\nexport ${head}`) + 1;
  assert.ok(at > 0, `${head} is declared`);
  const end = source.indexOf("\n}", at);
  assert.ok(end > at, `${head} has a body`);
  return source.slice(at, end + 2);
}

/**
 * The inside of the `{ … }` block that opens right after `head` (only whitespace between; `head` may end with the `{`
 * itself), braces balanced: one branch of an `if`/`else` by its syntax, not by a window of characters. `head` must
 * occur once in `source`; with `from`, the first `head` at or after that index is taken (an `else` right after a block
 * this helper returned).
 */
export function blockAfter(source, head, from) {
  const at = source.indexOf(head, from ?? 0);
  assert.ok(at >= 0, `${head} is there`);
  if (from === undefined) assert.equal(source.indexOf(head, at + 1), -1, `${head} is there once`);
  const after = at + head.length - (head.endsWith("{") ? 1 : 0);
  const open = source.indexOf("{", after);
  assert.ok(open >= 0 && /^\s*$/.test(source.slice(after, open)), `${head} opens a block`);
  return source.slice(open + 1, closingBrace(source, open));
}

/* --- What an expression is made of ------------------------------------------------------------------------------- */

/** The top-level parts of `text` split at `separator`, each trimmed and with its whitespace collapsed. */
function topLevelParts(text, separator) {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === "(" || char === "[" || char === "{") depth++;
    else if (char === ")" || char === "]" || char === "}") depth--;
    else if (depth === 0 && text.startsWith(separator, index)) {
      parts.push(text.slice(from, index));
      from = index + separator.length;
      index += separator.length - 1;
    }
  }
  parts.push(text.slice(from));
  return parts.map((part) => part.replace(/\s+/g, " ").trim());
}

/** The top-level `&&` terms of a condition, each trimmed and with its whitespace collapsed. */
export function conditionTerms(condition) {
  return topLevelParts(condition, "&&");
}

/** The top-level `||` terms of an expression, each trimmed and with its whitespace collapsed. */
export function alternativeTerms(expression) {
  return topLevelParts(expression, "||");
}

/** The top-level `*` factors of an expression, each trimmed and with its whitespace collapsed. */
export function productFactors(expression) {
  const factors = [];
  let depth = 0;
  let from = 0;
  for (let index = 0; index < expression.length; index++) {
    const char = expression[index];
    if (char === "(" || char === "[" || char === "{") depth++;
    else if (char === ")" || char === "]" || char === "}") depth--;
    else if (depth === 0 && char === "*" && expression[index + 1] !== "*" && expression[index - 1] !== "*") {
      factors.push(expression.slice(from, index));
      from = index + 1;
    }
  }
  factors.push(expression.slice(from));
  return factors.map((factor) => factor.replace(/\s+/g, " ").trim());
}

/** Whitespace-free text without `//` comments, for a short pin that must not care how a call is wrapped. */
export function squeezed(text) {
  return text.replace(/\/\/[^\n]*/g, "").replace(/\s+/g, "");
}

function withoutComments(text) {
  return text.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
}

/** The text between the parentheses of `open` (the index of a `(`), balanced. */
function balanced(source, open) {
  let depth = 0;
  for (let index = open; index < source.length; index++) {
    const char = source[index];
    if (char === "(") depth++;
    else if (char === ")" && --depth === 0) return source.slice(open + 1, index);
  }
  throw new Error("unbalanced parentheses");
}

/* --- Guards ------------------------------------------------------------------------------------------------------ */

/**
 * The innermost `if (…)` whose own statement (its block, or its single statement) holds the text at `at`: the
 * condition, and where its block's braces are (`open`/`close`, -1 for a single statement).
 */
function enclosingIf(source, at, what) {
  for (let start = source.lastIndexOf("if (", at); start >= 0; start = source.lastIndexOf("if (", start - 1)) {
    if (/[\w$]/.test(source[start - 1] ?? "")) continue;
    const condition = balanced(source, start + 3);
    const after = start + 3 + condition.length + 2;
    if (after > at) continue; // the text is inside this condition, not under it
    const head = /^\s*/.exec(source.slice(after))[0].length + after;
    if (source[head] === "{") {
      const close = closingBrace(source, head);
      if (at < close) return { condition, open: head, close };
    } else if (at < singleStatementEnd(source, head)) {
      return { condition, open: -1, close: -1, statement: [head, singleStatementEnd(source, head)] };
    }
  }
  assert.fail(`no if (…) guards ${what}`);
}

/** The end of the single statement starting at `from`: its `;` at depth 0, or the `}` that closes a block it opened. */
function singleStatementEnd(source, from) {
  let depth = 0;
  for (let index = from; index < source.length; index++) {
    const char = source[index];
    if (char === "(" || char === "[" || char === "{") depth++;
    else if (char === ")" || char === "]" || char === "}") {
      if (--depth < 0) return index;
      if (depth === 0 && char === "}" && !/^\s*else\b/.test(source.slice(index + 1, index + 12))) return index + 1;
    } else if (char === ";" && depth === 0) return index + 1;
  }
  return source.length;
}

function onlyOnce(source, text) {
  const at = source.indexOf(text);
  assert.ok(at >= 0, `the call ${text} is made`);
  assert.equal(source.indexOf(text, at + 1), -1, `the call ${text} is made once`);
  return at;
}

/**
 * The terms of the condition of the innermost `if (…)` whose statement holds `call` (the call text must occur once in
 * `source`), anywhere in its block — the first statement or a later one. Comments in the condition are dropped. Pins a
 * guard by its terms, so the order of the terms, the formatting and the statements around the call are free.
 */
export function guardOf(source, call) {
  const found = enclosingIf(source, onlyOnce(source, call), call);
  return conditionTerms(found.condition.replace(/(^|\s)\/\/[^\n]*/g, "$1").replace(/\/\*[\s\S]*?\*\//g, ""));
}

/** Asserts that a guard holds every term in `terms` (it may hold more). */
export function assertGuard(source, call, terms, message) {
  const held = guardOf(source, call);
  for (const term of terms) assert.ok(held.includes(term), `${message}: the guard of ${call} holds ${term} (it holds ${held.join(" && ")})`);
}

/**
 * The `if (…) { … }` that holds `statement` (which must occur once in `source`): its condition's terms (as
 * {@link guardOf} gives them), the text between its braces and the text of the `else { … }` straight after it, when
 * there is one. For a pin on what else a guard covers, and on what its other branch does.
 */
export function guardedBlock(source, statement) {
  const terms = guardOf(source, statement);
  const found = enclosingIf(source, source.indexOf(statement), statement);
  if (found.open < 0) return { terms, body: source.slice(...found.statement), elseBody: undefined };
  const otherwise = /^\s*else\s*\{/.exec(source.slice(found.close + 1));
  const elseOpen = otherwise ? found.close + otherwise[0].length : -1;
  return {
    terms,
    body: source.slice(found.open + 1, found.close),
    elseBody: elseOpen < 0 ? undefined : source.slice(elseOpen + 1, closingBrace(source, elseOpen)),
  };
}

/**
 * The condition of the `if (…)` whose condition starts with `head` (that `if (head` must occur once in `source`),
 * balanced, without comments and with its whitespace collapsed: for a guard on a block that holds no single call.
 */
export function ifCondition(source, head) {
  const at = onlyOnce(source, `if (${head}`);
  return withoutComments(balanced(source, at + 3)).replace(/\s+/g, " ").trim();
}

/**
 * The `&&` terms of every `if (…)` in `source`, in order. For a guard whose statements are not unique in the member
 * (so {@link guardOf} cannot name it by a call): with {@link assertSomeGuard}, some `if` holds all the terms of the rule.
 */
export function ifConditions(source) {
  const all = [];
  for (let open = source.indexOf("if ("); open >= 0; open = source.indexOf("if (", open + 1)) {
    if (/[\w$]/.test(source[open - 1] ?? "")) continue;
    all.push(conditionTerms(balanced(source, open + 3)));
  }
  return all;
}

/** Asserts that one `if (…)` of `source` holds every term of `terms` (it may hold more). */
export function assertSomeGuard(source, terms, message) {
  const found = ifConditions(source).some((held) => terms.every((term) => held.includes(term)));
  assert.ok(found, `${message}: an if (…) holds ${terms.join(" && ")}`);
}

/* --- Calls and assignments --------------------------------------------------------------------------------------- */

/** The arguments inside the balanced parentheses at `open`, split at top-level commas, without comments, collapsed. */
function argumentsAt(source, open) {
  const parts = topLevelParts(withoutComments(balanced(source, open)), ",");
  return parts.filter((part, index, all) => part !== "" || index < all.length - 1);
}

/**
 * 15.11 (tests9): the arguments of the call `callee(` (it must occur once in `source`), split at top-level commas, each
 * without comments and with its whitespace collapsed. Pins what goes into a parameter by its position, whatever is added
 * after it or how the call is wrapped.
 */
export function callArguments(source, callee) {
  return argumentsAt(source, onlyOnce(source, `${callee}(`) + callee.length);
}

/**
 * {@link callArguments} for a callee that is called more than once in `source`: the arguments of the one call whose
 * text starts with `needle` (e.g. `"updateBatchColours(visual.built.animatedBatches, visual.sequenceMs"`), which must
 * occur once. `callee` is the call's name as it appears at the start of `needle`.
 */
export function callArgumentsAt(source, needle, callee) {
  assert.ok(needle.startsWith(`${callee}(`), `${needle} starts with ${callee}(`);
  return argumentsAt(source, onlyOnce(source, needle) + callee.length);
}

/** The arguments of every call `callee(` in `source`, in order (each as {@link callArguments} gives them). */
export function allCallArguments(source, callee) {
  const all = [];
  for (let at = source.indexOf(`${callee}(`); at >= 0; at = source.indexOf(`${callee}(`, at + 1)) {
    if (/[\w$#]/.test(source[at - 1] ?? "") && !callee.startsWith(".")) continue;
    all.push(argumentsAt(source, at + callee.length));
  }
  return all;
}

/** The expression that starts at `from` and ends at its `;` at depth 0, without comments, collapsed. */
function expressionAt(source, from, what) {
  return withoutComments(source.slice(from, statementEnd(source, from, what))).replace(/\s+/g, " ").trim();
}

function assignmentsOf(source, target) {
  return [...source.matchAll(new RegExp(`(?<![\\w$.#])${escaped(target)} = (?!=)`, "g"))];
}

/**
 * The right-hand side of `target = …;` (it must occur once in `source`), up to the `;` that ends it at depth 0,
 * without comments and with its whitespace collapsed. `target` is written as in the source (`visual.frame.visible`,
 * `this.#x`, `const until`); it is not matched as the tail of a longer name (`x.visible` does not match `y.x.visible`).
 */
export function assignedExpression(source, target) {
  const found = assignmentsOf(source, target);
  assert.equal(found.length, 1, `${target} is assigned once (found ${found.length})`);
  return expressionAt(source, found[0].index + found[0][0].length, `${target}'s assignment`);
}

/** Every right-hand side of `target = …;` in `source`, in order (see {@link assignedExpression}). */
export function assignedExpressions(source, target) {
  const found = assignmentsOf(source, target);
  assert.ok(found.length > 0, `${target} is assigned`);
  return found.map((match) => expressionAt(source, match.index + match[0].length, `${target}'s assignment`));
}

/**
 * The initializer of the declaration of `name` in `source`, without comments and with its whitespace collapsed: a
 * local `const name = …;` / `let name: T = …;`, or, when there is no such local, a class field
 * `  readonly #name: T = …;`. The declaration must occur once. Pins what a value is computed from, wherever the
 * statement moves or wraps.
 */
export function initializerOf(source, name) {
  let matches = [...source.matchAll(new RegExp(`\\b(?:const|let) ${escaped(name)}(?::[^=]+)? = `, "g"))];
  if (matches.length === 0) {
    matches = [...source.matchAll(new RegExp(`\\n  ${MODIFIERS}${escaped(name)}[?!]?(?::[^\\n;]*?)? = `, "g"))];
  }
  assert.equal(matches.length, 1, `${name} is declared once (found ${matches.length})`);
  return expressionAt(source, matches[0].index + matches[0][0].length, `the declaration of ${name}`);
}

/* --- Order and sites --------------------------------------------------------------------------------------------- */

/** Asserts that each needle occurs in `source`, in this order; returns their indices. */
export function assertOrder(source, needles, message) {
  const found = [];
  let from = 0;
  for (const needle of needles) {
    const at = typeof needle === "string" ? source.indexOf(needle, from) : searchFrom(source, needle, from);
    assert.ok(at >= 0, `${message}: ${String(needle)} follows ${found.length ? String(needles[found.length - 1]) : "the start"}`);
    found.push(at);
    from = at + 1;
  }
  return found;
}

function searchFrom(source, pattern, from) {
  const at = source.slice(from).search(pattern);
  return at < 0 ? -1 : from + at;
}

/**
 * Asserts that every place `site` (a string or a RegExp, searched in `source`) occurs is followed by `hook` before the
 * end of the class member it sits in (the next `\n  }\n`) and before the next occurrence of `site`. At least one site
 * must exist; returns how many there are. A new attach site without its hook fails; a second hooked site, a move or a
 * reformat does not.
 */
export function assertEverySiteHooked(source, site, hook, message) {
  const pattern = typeof site === "string" ? new RegExp(escaped(site), "g") : new RegExp(site.source, "g");
  const sites = [...source.matchAll(pattern)].map((match) => match.index);
  assert.ok(sites.length > 0, `${message}: ${String(site)} occurs`);
  sites.forEach((at, index) => {
    const memberEnd = source.indexOf("\n  }\n", at);
    const nextSite = index + 1 < sites.length ? sites[index + 1] : Infinity;
    const end = Math.min(memberEnd < 0 ? source.length : memberEnd, nextSite);
    const hooked = source.indexOf(hook, at);
    assert.ok(hooked >= 0 && hooked < end,
      `${message}: the site ${String(site)} at ${at} is followed by ${hook} in its member (${source.slice(at, at + 80)}…)`);
  });
  return sites.length;
}

/**
 * The text of `source` with `from` replaced by `to` once, failing when `from` is not there: for an in-memory mutation
 * that shows a pin or a harness still sees its rule.
 */
export function mutated(source, from, to) {
  const next = source.replace(from, to);
  assert.notEqual(next, source, `the mutation of ${String(from)} applies`);
  return next;
}

/* --- Harnesses: the source's own code, run ----------------------------------------------------------------------- */

/**
 * A value that absorbs anything a harnessed method does with a collaborator the test does not care about: every
 * property is another inert value, a call answers inert, it iterates as empty and reads as 0 / "" / false-ish in
 * comparisons (`x.size > 0` is false). Returned by {@link withInertFields} for each field a harness did not set.
 */
export const inert = new Proxy(function inertValue() {}, {
  get(_target, key) {
    if (key === Symbol.iterator) return function* empty() {};
    if (key === Symbol.toPrimitive) return (hint) => (hint === "string" ? "" : 0);
    if (key === "then") return undefined; // not a thenable: `await inert` is inert itself
    return inert;
  },
  apply: () => inert,
  construct: () => inert,
});

/**
 * 13.09 (pins9): a harness instance (a class built from the renderer's own method text) whose unset fields are
 * {@link inert}. A method harness checks the method's real behaviour on the fields the test sets; a collaborator a
 * later lane adds to the method (a new `this.#x.publish(…)`) no longer breaks every such harness with
 * "Cannot read properties of undefined". Fields the rule under test reads must still be set explicitly.
 */
export function withInertFields(instance) {
  return new Proxy(instance, {
    get(target, key, receiver) {
      // 09.12: an unset `then` stays undefined. Answered with `inert` it made the instance a thenable whose `then`
      // never settles, so a test that awaited the instance (or returned it from an async function) hung.
      if (key in target || typeof key === "symbol" || key === "then") return Reflect.get(target, key, receiver);
      return inert;
    },
  });
}

/**
 * 13.09 (pins9): a class of the named members of `className` in `source`, `#` stripped, compiled as they are — so a
 * test calls the method's real code. Module-level names the members use (imports, top-level functions and constants
 * of the file) are {@link inert} unless `dependencies` gives them; give every one the rule under test depends on — the
 * file's own module-level constants and functions through {@link topLevelDeclarations}. Instances should go through
 * {@link withInertFields}.
 */
export async function methodHarness(source, className, names, dependencies = {}) {
  const { default: ts } = await import("typescript");
  return methodHarnessWith(ts, source, className, names, dependencies);
}

/** {@link methodHarness} over the renderer family's text, with the real `three` given as `THREE`. */
export async function rendererHarness(names, dependencies = {}) {
  const THREE = await import("three");
  return methodHarness(await rendererSource(), "WorldRenderer3D", names, { THREE, ...dependencies });
}

const parsedSources = new Map();

/** The parsed `source`, once per text and test process (the renderer is parsed once, not once per harness). */
function parsedSource(ts, source) {
  let parsed = parsedSources.get(source);
  if (parsed === undefined) {
    parsed = ts.createSourceFile("source.ts", source, ts.ScriptTarget.ES2022, true);
    parsedSources.set(source, parsed);
  }
  return parsed;
}

/** The names a file declares at module level: its imports, functions, classes and variables. */
function moduleNamesOf(ts, parsed) {
  const moduleNames = new Set();
  for (const statement of parsed.statements) {
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      if (clause?.name) moduleNames.add(clause.name.text);
      const bindings = clause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) moduleNames.add(element.name.text);
      else if (bindings) moduleNames.add(bindings.name.text);
    } else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) {
      moduleNames.add(statement.name.text);
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) moduleNames.add(declaration.name.text);
      }
    }
  }
  return moduleNames;
}

/** `body` compiled with the module-level names it uses: `dependencies` where given, {@link inert} otherwise. */
function compiled(body, moduleNames, dependencies, declared) {
  const deps = {};
  for (const name of moduleNames) {
    if (!declared.has(name) && new RegExp(`(?<![\\w$.])${name.replace(/\$/g, "\\$")}(?![\\w$])`).test(body)) deps[name] = inert;
  }
  for (const [name, value] of Object.entries(dependencies)) if (!declared.has(name)) deps[name] = value;
  return Function(...Object.keys(deps), body)(...Object.values(deps));
}

/** {@link methodHarness} for a test that already holds `typescript` and builds its harness synchronously. */
export function methodHarnessWith(ts, source, className, names, dependencies = {}) {
  const parsed = parsedSource(ts, source);
  const owner = parsed.statements.find((node) => ts.isClassDeclaration(node) && node.name?.text === className);
  assert.ok(owner, `class ${className}`);
  const members = names.map((name) => {
    const member = owner.members.find((each) => each.name?.getText(parsed) === name);
    assert.ok(member, name);
    return member.getText(parsed).replaceAll("#", "");
  });
  const moduleNames = moduleNamesOf(ts, parsed);
  moduleNames.delete(className);
  const body = ts.transpileModule(`class Harness { ${members.join("\n")} }`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  return compiled(`${body}; return Harness;`, moduleNames, dependencies, new Set());
}

/**
 * The module-level declarations `names` of `source` — functions, classes, `const`/`let` constants — compiled as they
 * are, in the file's order and in one scope (a constant may use another), as an object by name: a harness that needs
 * the file's own helper (`gameObjectEntry`) or constant (`EFFECT_RANGE`, a scratch `IDENTITY_MATRIX`) gets the real
 * one, not a copy in the test, typically as `methodHarnessWith(ts, source, cls, members, { ...deps,
 * ...topLevelDeclarations(ts, source, constants, deps) })`. Other module-level names they use are {@link inert} unless
 * `dependencies` gives them. Each call compiles fresh values (a scratch object is not shared between two harnesses).
 */
export function topLevelDeclarations(ts, source, names, dependencies = {}) {
  const parsed = parsedSource(ts, source);
  const found = names.map((name) => {
    const statements = parsed.statements.filter((node) => (
      (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name?.text === name && (node.body || node.members))
      || (ts.isVariableStatement(node) && node.declarationList.declarations.some((each) => each.name.getText(parsed) === name)));
    assert.equal(statements.length, 1, `${name} is declared once at module level (found ${statements.length})`);
    const statement = statements[0];
    if (!ts.isVariableStatement(statement)) return { at: statement.pos, text: statement.getText(parsed).replace(/^export\s+/, "") };
    const declaration = statement.declarationList.declarations.find((each) => each.name.getText(parsed) === name);
    const keyword = statement.declarationList.flags & ts.NodeFlags.Const ? "const" : "let";
    return { at: declaration.pos, text: `${keyword} ${declaration.getText(parsed)};` };
  }).sort((a, b) => a.at - b.at);
  const body = ts.transpileModule(`${found.map((each) => each.text).join("\n")}\nreturn { ${names.join(", ")} };`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  return compiled(body, moduleNamesOf(ts, parsed), dependencies, new Set(names));
}
