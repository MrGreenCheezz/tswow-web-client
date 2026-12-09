// 13.09 (09.12, second wave, lane input): one helper the loop's tests share. The shared module (`source-pins.mjs`)
// has `topLevelDeclarations` to compile a module function; this runs the loop's `animate` with it, with every
// collaborator the frame's order is about recording what it is asked.
import ts from "typescript";
import { familySource, topLevelDeclarations } from "./source-pins.mjs";

/**
 * One call of the `loop` part's own `animate(1000)`: the formal benchmark's exclusive gate answers `exclusive`, the
 * live `frame` throws when `frameThrows`. Returns the order of what it asked: `due`, `capture`, `gate`, `clock`,
 * `resources-begin`, `frame`, `resources-end`, `clock-end`, `raf`. Every other module name it uses is inert.
 */
export async function animateRun({ exclusive, frameThrows = false }) {
  const log = [];
  const { animate } = topLevelDeclarations(ts, await familySource("loop"), ["animate"], {
    frameLimiter: { due: () => { log.push("due"); return true; } },
    beginPerformanceCaptureFrame: () => { log.push("capture"); },
    formalRenderBenchmarkExclusiveActive: () => { log.push("gate"); return exclusive; },
    fullFrameClock: {
      begin: () => { log.push("clock"); },
      end: () => { log.push("clock-end"); return 1; },
      snapshot: () => ({ count: 0 }),
    },
    game: {
      environment: {
        beginResourceFrame: () => { log.push("resources-begin"); },
        endResourceFrame: () => { log.push("resources-end"); },
      },
    },
    frame: () => { log.push("frame"); if (frameThrows) throw new Error("frame failed"); },
    requestAnimationFrame: () => { log.push("raf"); },
  });
  const consoleError = console.error;
  console.error = () => {};
  try {
    animate(1_000);
  } finally {
    console.error = consoleError;
  }
  return log;
}

/* --- Movement.ts without its 11.02-input hooks (tests/seated-turn-ordinary.test.mjs) ---------------------------- */

const SEATED_MODULE = "./SeatedTurn.js";

function calleeName(node) {
  return ts.isCallExpression(node) && ts.isIdentifier(node.expression) ? node.expression.text : undefined;
}

function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

/** The names a file imports from `module`. */
function importedFrom(parsed, module) {
  const names = new Set();
  for (const statement of parsed.statements) {
    if (!ts.isImportDeclaration(statement) || statement.moduleSpecifier.text !== module) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) names.add(element.name.text);
  }
  return names;
}

/**
 * The movement source with its 11.02-input hooks (the seated turn) taken back to what stood there, found on the syntax
 * tree rather than as lines:
 * - a call statement `seatedFrame(…)` or `forgetSeatedTurn()`, and `action = heldMovementAction(action)`: removed;
 * - `const seatedAim = …`: `false`, which makes `(movementBlocked() !== undefined && !seatedAim)` the old term;
 * - an `if` without `else` that asks `ownMovementServerControlled()` and holds a call into SeatedTurn.ts: its condition
 *   `false`, the same as the block not being there.
 * Each kind must be found, and afterwards no call into SeatedTurn.ts or to `heldMovementAction` may be left alive
 * (outside an `if (false)` or a module function nothing alive calls): a new hook fails here instead of hiding in the
 * baseline.
 */
export function stripSeatedHooks(source) {
  const parsed = ts.createSourceFile("Movement.ts", source, ts.ScriptTarget.ES2022, true);
  const seated = importedFrom(parsed, SEATED_MODULE);
  if (seated.size === 0) throw new Error("Movement imports SeatedTurn.ts");
  const edits = [];
  const found = { call: 0, aim: 0, guard: 0, held: 0 };
  walk(parsed, (node) => {
    if (ts.isExpressionStatement(node)) {
      const name = calleeName(node.expression);
      if (name === "seatedFrame" || name === "forgetSeatedTurn") {
        edits.push([node.getStart(parsed), node.end, ""]);
        found.call++;
      }
      const assigned = node.expression;
      if (ts.isBinaryExpression(assigned) && assigned.operatorToken.kind === ts.SyntaxKind.EqualsToken
        && calleeName(assigned.right) === "heldMovementAction") {
        edits.push([node.getStart(parsed), node.end, ""]);
        found.held++;
      }
    } else if (ts.isVariableDeclaration(node) && node.name.getText(parsed) === "seatedAim" && node.initializer) {
      edits.push([node.initializer.getStart(parsed), node.initializer.end, "false"]);
      found.aim++;
    } else if (ts.isIfStatement(node) && !node.elseStatement) {
      let asksHeld = false;
      walk(node.expression, (inner) => { if (calleeName(inner) === "ownMovementServerControlled") asksHeld = true; });
      let callsSeated = false;
      walk(node.thenStatement, (inner) => { if (seated.has(calleeName(inner))) callsSeated = true; });
      if (asksHeld && callsSeated) {
        edits.push([node.expression.getStart(parsed), node.expression.end, "false"]);
        found.guard++;
      }
    }
  });
  for (const [kind, count] of Object.entries(found)) {
    if (count === 0) throw new Error(`the 11.02-input hooks of kind ${kind} are found`);
  }
  let stripped = source;
  for (const [start, end, text] of edits.sort((a, b) => b[0] - a[0])) stripped = stripped.slice(0, start) + text + stripped.slice(end);
  assertNoLiveCall(stripped, new Set([...seated, "heldMovementAction"]));
  return stripped;
}

/** Every call to `names` left in `source` sits under an `if (false)` or in a module function no live code calls. */
function assertNoLiveCall(source, names) {
  const parsed = ts.createSourceFile("Movement.ts", source, ts.ScriptTarget.ES2022, true);
  const functions = new Map();
  for (const statement of parsed.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) functions.set(statement.name.text, statement);
  }
  const deadBranch = (node) => {
    for (let at = node.parent; at; at = at.parent) {
      if (ts.isIfStatement(at) && at.expression.kind === ts.SyntaxKind.FalseKeyword && node.pos >= at.thenStatement.pos
        && node.end <= at.thenStatement.end) return true;
    }
    return false;
  };
  const owner = (node) => {
    for (let at = node.parent; at; at = at.parent) if (ts.isFunctionDeclaration(at) && at.parent === parsed) return at;
    return undefined;
  };
  const exported = (declaration) => declaration.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
  const live = new Set([...functions.values()].filter(exported));
  const references = [];
  walk(parsed, (node) => { if (ts.isIdentifier(node) && !ts.isFunctionDeclaration(node.parent)) references.push(node); });
  for (let grew = true; grew;) {
    grew = false;
    for (const node of references) {
      const target = functions.get(node.text);
      if (!target || live.has(target) || deadBranch(node)) continue;
      const from = owner(node);
      if (from === undefined || live.has(from)) { live.add(target); grew = true; }
    }
  }
  walk(parsed, (node) => {
    const name = calleeName(node);
    if (!names.has(name) || deadBranch(node)) return;
    const from = owner(node);
    if (from === undefined || live.has(from)) {
      throw new Error(`no other 11.02-input hook in Movement.ts: ${name} is still called in ${from?.name?.text ?? "module code"}`);
    }
  });
}

/**
 * One call of the real `clearWorldContext()` (game/Context.ts) over a world whose renderer, liquids and environment
 * record when they are told to let go: `renderer` (clearWorldResources), `liquids`, `environment`, each with `-dropped`
 * appended when the context had already forgotten that client at the time. The game's own fields are restored.
 */
export async function clearWorldContextOrder() {
  const { clearWorldContext, game } = await import("../dist/code/browser/game/Context.js");
  const log = [];
  const saved = { renderer: game.renderer, liquids: game.liquids, environment: game.environment };
  game.renderer = new Proxy({}, {
    get: (_target, key) => (key === "then" ? undefined : key === "clearWorldResources" ? () => { log.push("renderer"); } : () => {}),
  });
  game.liquids = { dispose: () => { log.push(game.liquids ? "liquids" : "liquids-dropped"); } };
  game.environment = { dispose: () => { log.push(game.environment ? "environment" : "environment-dropped"); } };
  try {
    clearWorldContext();
    log.push(game.liquids === undefined && game.environment === undefined ? "dropped" : "kept");
  } finally {
    Object.assign(game, saved);
  }
  return log;
}
