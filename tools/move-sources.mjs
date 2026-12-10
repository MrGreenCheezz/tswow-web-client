#!/usr/bin/env node
// Moves source files and rewrites every reference to them: imports in the sources, imports and paths in the tests,
// tools, bench and pages, and paths written in the docs. A move changes no code, only where a file is.
//
//   node tools/move-sources.mjs --map <map.json> [--dry-run] [--shim-for <dir> ...] [--also <dir> ...] [--root <dir>]
//   node tools/move-sources.mjs --check [--out <file>] [--root <dir>]
//
// <map.json> is { "src/old/Path.ts": "src/new/Path.ts", ... }, paths from the repository root with forward slashes;
// both sides are under src/. What is rewritten:
//   1. In every script (.ts .mjs .js .cjs) a string that is a relative path (starts with ./ or ../) to a tracked file is
//      resolved and written again from where the script is after the move. A test's `../dist/code/x/Y.js` stands
//      for `src/x/Y.ts`, and so does a NodeNext import of `./Y.js`.
//   2. Outside src/, a quoted relative path that leads nowhere from its own file is taken for an import as a source
//      writes it: the key of a replaced import (`"../data/Y.js": fake`), an assertion on a source's text
//      (`from "\.\.\/Y\.js"`). Which source's import it is, the file says itself: the sources it loads or names
//      (`isolatedModule("browser/input/Actions", …)`, an import of the real module). It is rewritten when those
//      sources — or, when the file names none of the writers, all the sources that write it — agree on the new
//      text; when they disagree it is listed for a look by hand.
//   3. In every text file a path written from a folder of src (`src/browser/Y.ts`, `dist/code/browser/Y.js`,
//      `browser/Y.ts`, and `browser\/Y\.ts` inside a regular expression) is replaced by the new one.
// What it cannot decide, and lists instead: a moved file's bare name in quotes (`read("Y.ts")`), which a test may
// join to a folder at run time. A path built entirely at run time (`${folder}/${name}.ts`) is not seen at all.
//
// --shim-for <dir>: a project that is not part of this repository (an untracked folder beside src) and imports the
// sources by path. For every moved file it imports, a re-export is left at the old path so that project keeps
// working; its own files are not touched.
//
// --also <dir>: an untracked folder of your own tools (a stand under .runtime/) whose scripts and pages name the
// sources by path: their paths are rewritten like the tracked files' (steps 1 and 3).
//
// --check lists every relative path in the scripts that names a file which is not there. Run it before and after a
// move and compare: a move must add nothing to the list.
//
// --root <dir>: another checkout of this repository (a worktree, to replay a move there).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : undefined; };
const options = (name) => args.flatMap((value, index) => (value === `--${name}` && args[index + 1] ? [args[index + 1]] : []));
const root = resolve(option("root") ?? join(dirname(fileURLToPath(import.meta.url)), ".."));

const SCRIPT = /\.(?:ts|mts|cts|mjs|js|cjs)$/;
const TEXT = /\.(?:ts|mts|cts|mjs|js|cjs|json|html|md|css|bat|ps1|yml|yaml|txt)$/;
/**
 * Not rewritten: generated tables and lock files (large, and nothing in them names a source file), and records of a
 * past run (the bench baseline, a probe's saved output), which keep the paths of their day.
 */
const SKIPPED = /^(?:src\/generated\/(?:client-data|protocol-data)\/|package-lock\.json$|electron\/package-lock\.json$|bench\/baseline\.json$|.*\.out\.txt$)/;
const MAX_TEXT_BYTES = 4 * 1024 * 1024;

const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
  .split("\0").filter(Boolean);
const trackedSet = new Set(tracked);

function read(path) {
  return readFileSync(join(root, path), "utf8");
}

/** A relative path literal: a quoted string that starts with ./ or ../, has no interpolation and no escape. */
const RELATIVE_LITERAL = /(["'`])(\.\.?\/[^"'`\n\\$]*?)\1/g;
/** The same path inside a regular expression, every dot and slash escaped: `\.\.\/data\/Y\.js`. */
const ESCAPED_RELATIVE = /(?:\\\.){1,2}\\\/(?:[A-Za-z0-9_-]|\\\.|\\\/)*?\\\.(?:js|ts)(?![A-Za-z0-9_])/g;

const unescapePath = (text) => text.replace(/\\([./])/g, "$1");
const escapePath = (text) => text.replace(/[./]/g, "\\$&");

/**
 * The tracked source a relative path stands for, and how to write a path to a source in the same form.
 * `../dist/code/browser/X.js` and `./X.js` both stand for a `.ts` under src.
 */
function resolveTarget(fromDir, specifier, known) {
  const target = posix.normalize(posix.join(fromDir, specifier));
  if (known.has(target)) return { source: target, form: (path) => path };
  if (target.endsWith(".js")) {
    const typed = `${target.slice(0, -3)}.ts`;
    if (known.has(typed)) return { source: typed, form: (path) => `${path.slice(0, -3)}.js` };
  }
  const built = /^dist\/code\/(.+?)\.(js|d\.ts|js\.map)$/.exec(target);
  if (built) {
    const typed = `src/${built[1]}.ts`;
    if (known.has(typed)) return { source: typed, form: (path) => `dist/code/${path.slice(4, -3)}.${built[2]}` };
  }
  return undefined;
}

function relativeFrom(fromDir, target) {
  const relative = posix.relative(fromDir, target);
  return relative.startsWith(".") ? relative : `./${relative}`;
}

function splitSuffix(specifier) {
  const at = specifier.search(/[?#]/);
  return at < 0 ? [specifier, ""] : [specifier.slice(0, at), specifier.slice(at)];
}

/** What a path may name besides a tracked file: a built file, or anything else on disk (a generated cache). */
function existsSomewhere(fromDir, path) {
  const target = posix.normalize(posix.join(fromDir, path));
  if (trackedSet.has(target)) return true;
  if (resolveTarget(fromDir, path, trackedSet)) return true;
  return existsSync(join(root, target));
}

/* --- --check ------------------------------------------------------------------------------------------------- */

function check() {
  const missing = [];
  for (const file of tracked) {
    if (!SCRIPT.test(file) || SKIPPED.test(file)) continue;
    const text = read(file);
    for (const match of text.matchAll(RELATIVE_LITERAL)) {
      const [specifier] = splitSuffix(match[2]);
      // Only what is written as a file: a name with an extension.
      if (!/\.[A-Za-z0-9]+$/.test(specifier)) continue;
      if (!existsSomewhere(posix.dirname(file), specifier)) missing.push(`${file}: ${match[2]}`);
    }
  }
  missing.sort();
  const out = option("out");
  if (out) writeFileSync(out, `${missing.join("\n")}\n`);
  console.log(`${missing.length} relative paths name a file that is not there${out ? ` (list in ${out})` : ""}`);
  if (!out) for (const line of missing.slice(0, 40)) console.log(`  ${line}`);
}

/* --- move ---------------------------------------------------------------------------------------------------- */

function loadMap(path) {
  const map = new Map(Object.entries(JSON.parse(readFileSync(path, "utf8"))));
  const problems = [];
  const destinations = new Set();
  for (const [from, to] of map) {
    if (!from.startsWith("src/") || !to.startsWith("src/")) problems.push(`not under src/: ${from} -> ${to}`);
    if (!trackedSet.has(from)) problems.push(`not a tracked file: ${from}`);
    if (trackedSet.has(to) && !map.has(to)) problems.push(`the destination exists: ${to}`);
    if (destinations.has(to)) problems.push(`two files go to ${to}`);
    if (posix.extname(from) !== posix.extname(to)) problems.push(`the extension changes: ${from} -> ${to}`);
    destinations.add(to);
  }
  if (problems.length > 0) throw new Error(`the map cannot be applied:\n  ${problems.join("\n  ")}`);
  return map;
}

/** Step 1: the relative paths of one script, written again for where the script and its targets are after the move. */
function rewriteRelative(file, text, map, counts) {
  const fromDir = posix.dirname(file);
  const toDir = posix.dirname(map.get(file) ?? file);
  const moves = map.has(file);
  return text.replace(RELATIVE_LITERAL, (whole, quote, literal) => {
    const [specifier, suffix] = splitSuffix(literal);
    const resolved = resolveTarget(fromDir, specifier, trackedSet);
    if (!resolved || (!moves && !map.has(resolved.source))) return whole;
    const next = relativeFrom(toDir, resolved.form(map.get(resolved.source) ?? resolved.source)) + suffix;
    if (next === literal) return whole;
    counts.relative += 1;
    return `${quote}${next}${quote}`;
  });
}

/**
 * For step 2: every import a source writes, and what the same source writes after the move —
 * the text of the specifier -> the source -> its new text.
 */
function importsAsWritten(map) {
  const written = new Map();
  for (const file of tracked) {
    if (!file.startsWith("src/") || !SCRIPT.test(file) || SKIPPED.test(file)) continue;
    const fromDir = posix.dirname(file);
    const toDir = posix.dirname(map.get(file) ?? file);
    for (const match of read(file).matchAll(RELATIVE_LITERAL)) {
      const [specifier, suffix] = splitSuffix(match[2]);
      const resolved = resolveTarget(fromDir, specifier, trackedSet);
      if (!resolved) continue;
      const next = relativeFrom(toDir, resolved.form(map.get(resolved.source) ?? resolved.source)) + suffix;
      let writers = written.get(match[2]);
      if (!writers) written.set(match[2], (writers = new Map()));
      writers.set(file, next);
    }
  }
  return written;
}

/** Sources by file name without the extension, for {@link mentionedSources}. */
function sourcesByName() {
  const byName = new Map();
  for (const file of tracked) {
    if (!file.startsWith("src/") || !SCRIPT.test(file)) continue;
    const name = posix.basename(file).replace(/\.[a-z]+$/, "");
    let list = byName.get(name);
    if (!list) byName.set(name, (list = []));
    list.push(file);
  }
  return byName;
}

/**
 * The sources a file outside src/ loads or names: a relative path that leads to one (`../dist/code/browser/ui/X.js`),
 * or a quoted name or path tail (`"browser/input/Actions"`, `"MacroStore"`, `"ui/Dom.ts"`).
 */
function mentionedSources(file, text, byName) {
  const mentioned = new Set();
  const fromDir = posix.dirname(file);
  for (const match of text.matchAll(RELATIVE_LITERAL)) {
    const resolved = resolveTarget(fromDir, splitSuffix(match[2])[0], trackedSet);
    if (resolved?.source.startsWith("src/")) mentioned.add(resolved.source);
  }
  for (const match of text.matchAll(/(["'`])([A-Za-z0-9_][A-Za-z0-9_./-]*)\1/g)) {
    const tail = match[2].replace(/\.(?:ts|js)$/, "");
    for (const source of byName.get(posix.basename(tail)) ?? []) {
      if (`/${source.replace(/\.[a-z]+$/, "")}`.endsWith(`/${tail}`)) mentioned.add(source);
    }
  }
  return mentioned;
}

/** Step 2: outside src/, an import quoted as a source writes it — in quotes, or escaped inside a regular expression. */
function rewriteQuotedImports(file, text, written, byName, counts, unsure) {
  const fromDir = posix.dirname(file);
  let mentioned;
  const decide = (literal, where) => {
    const [specifier] = splitSuffix(literal);
    if (!/\.[A-Za-z0-9]+$/.test(specifier) || existsSomewhere(fromDir, specifier)) return undefined;
    const writers = written.get(literal);
    if (!writers) return undefined;
    mentioned ??= mentionedSources(file, text, byName);
    const named = [...writers].filter(([source]) => mentioned.has(source));
    const texts = new Set((named.length > 0 ? named : [...writers]).map(([, next]) => next));
    if (texts.size === 1 && texts.has(literal)) return undefined;
    if (texts.size > 1) {
      const line = text.slice(0, where).split("\n").length;
      unsure.push(`${file}:${line}: ${literal} -> ${[...texts].filter((next) => next !== literal).join(" or ")}`);
      return undefined;
    }
    counts.quoted += 1;
    return [...texts][0];
  };
  return text
    .replace(RELATIVE_LITERAL, (whole, quote, literal, where) => {
      const next = decide(literal, where);
      return next === undefined ? whole : `${quote}${next}${quote}`;
    })
    .replace(ESCAPED_RELATIVE, (whole, where) => {
      const next = decide(unescapePath(whole), where);
      return next === undefined ? whole : escapePath(next);
    });
}

/**
 * Step 3: paths written from a folder of src. `browser/X` followed by an extension, where `src/browser/X.ts` moves,
 * whatever stands before it (`src/`, `dist/code/`, `../src/`, a quote); also with every slash and dot escaped.
 *
 * A file that moves deeper into its own folder is also named by that folder alone in comments, documents and tests
 * (`framexml/X.ts` for src/browser/framexml/X.ts): such a short path gets the new folders too, when no other
 * source ends with it and nothing of a path stands before it.
 */
function tailRewriter(map) {
  const tails = new Map();
  const folders = new Set();
  for (const [from, to] of map) {
    tails.set(from.slice(4, -posix.extname(from).length), to.slice(4, -posix.extname(to).length));
    folders.add(posix.dirname(from).slice(4));
  }
  const escaped = [...folders].sort((left, right) => right.length - left.length)
    .map((folder) => folder.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\//g, "\\\\?/"));
  const pattern = new RegExp(
    `(?<![A-Za-z0-9_.-])((?:${escaped.join("|")})\\\\?/(?:[A-Za-z0-9_]|\\\\?\\.)+?)(?=\\\\?\\.(?:d\\.ts|js\\.map|ts|js)(?![A-Za-z0-9_]))`, "g");
  const shorts = new Map();
  const parents = new Set();
  const endings = new Map();
  for (const source of tracked) {
    if (!source.startsWith("src/") || !source.endsWith(".ts")) continue;
    const ending = source.split("/").slice(-2).join("/");
    endings.set(ending, (endings.get(ending) ?? 0) + 1);
  }
  for (const [from, to] of map) {
    const folder = posix.dirname(from);
    const parent = posix.basename(folder);
    if (!to.startsWith(`${folder}/`) || endings.get(`${parent}/${posix.basename(from)}`) !== 1) continue;
    shorts.set(`${parent}/${posix.basename(from, posix.extname(from))}`, `${parent}/${to.slice(folder.length + 1, -posix.extname(to).length)}`);
    parents.add(parent);
  }
  const short = parents.size === 0 ? undefined : new RegExp(
    `(?<![A-Za-z0-9_./\\\\-])((?:${[...parents].join("|")})\\\\?/(?:[A-Za-z0-9_]|\\\\?\\.)+?)(?=\\\\?\\.(?:d\\.ts|js\\.map|ts|js)(?![A-Za-z0-9_]))`, "g");
  const replace = (text, counts, found, table) => text.replace(found, (whole, tail) => {
    const next = table.get(unescapePath(tail));
    if (next === undefined) return whole;
    counts.written += 1;
    return tail.includes("\\") ? escapePath(next) : next;
  });
  return (text, counts) => {
    const full = replace(text, counts, pattern, tails);
    return short === undefined ? full : replace(full, counts, short, shorts);
  };
}

/**
 * A moved file's name in quotes, outside src/, bare or after folders that are not the end of its new path
 * (`"Y.ts"`, `"models/Y.ts"`): possibly joined to a folder at run time.
 */
function bareNames(file, text, map) {
  const moved = new Map([...map].map(([from, to]) => [posix.basename(from), to]));
  const found = [];
  text.split("\n").forEach((line, index) => {
    for (const match of line.matchAll(/(["'`])((?:[A-Za-z0-9_]+\/)*[A-Za-z0-9_]+(?:\.[a-z]+)?\.ts)\1/g)) {
      const to = moved.get(posix.basename(match[2]));
      if (to !== undefined && (!match[2].includes("/") || !`/${to}`.endsWith(`/${match[2]}`))) found.push(`${file}:${index + 1}: "${match[2]}" (now ${to})`);
    }
  });
  return found;
}

/** The scripts of a project beside the sources (untracked): which moved files they import. */
function importedBy(directory, map) {
  const wanted = new Set();
  const base = root.replace(/\\/g, "/");
  const visit = (absolute) => {
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git") continue;
      const path = join(absolute, entry.name);
      if (entry.isDirectory()) { visit(path); continue; }
      if (!SCRIPT.test(entry.name) && !entry.name.endsWith(".html")) continue;
      if (statSync(path).size > MAX_TEXT_BYTES) continue;
      const here = posix.dirname(posix.relative(base, path.replace(/\\/g, "/")));
      for (const match of readFileSync(path, "utf8").matchAll(RELATIVE_LITERAL)) {
        const resolved = resolveTarget(here, splitSuffix(match[2])[0], trackedSet);
        if (resolved && map.has(resolved.source)) wanted.add(resolved.source);
      }
    }
  };
  visit(resolve(root, directory));
  return wanted;
}

/** --also: the scripts and pages of an untracked folder, as `path from the root -> text`. */
function untrackedTexts(directory) {
  const texts = new Map();
  const base = root.replace(/\\/g, "/");
  const visit = (absolute) => {
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git") continue;
      const path = join(absolute, entry.name);
      if (entry.isDirectory()) { visit(path); continue; }
      if (!TEXT.test(entry.name) || statSync(path).size > MAX_TEXT_BYTES) continue;
      texts.set(posix.relative(base, path.replace(/\\/g, "/")), readFileSync(path, "utf8"));
    }
  };
  visit(resolve(root, directory));
  return texts;
}

function shimText(from, to) {
  const target = relativeFrom(posix.dirname(from), `${to.slice(0, -3)}.js`);
  const hasDefault = /^export default\b/m.test(read(from));
  return [
    `// Moved to ${to}. This re-export keeps the old path for local projects kept beside the client, outside its`,
    `// repository, that import it by path; the client's own code imports the new path.`,
    `export * from "${target}";`,
    ...(hasDefault ? [`export { default } from "${target}";`] : []),
    "",
  ].join("\n");
}

function move() {
  const map = loadMap(option("map"));
  const dryRun = flag("dry-run");
  const counts = { relative: 0, quoted: 0, written: 0 };
  const rewriteTails = tailRewriter(map);
  const written = importsAsWritten(map);
  const byName = sourcesByName();
  const unsure = [];
  const bare = [];
  const changed = new Map();
  for (const file of tracked) {
    if (!TEXT.test(file) || SKIPPED.test(file)) continue;
    if (statSync(join(root, file)).size > MAX_TEXT_BYTES) continue;
    const text = read(file);
    const outside = SCRIPT.test(file) && !file.startsWith("src/");
    let next = text;
    if (SCRIPT.test(file)) next = rewriteRelative(file, next, map, counts);
    if (outside) next = rewriteQuotedImports(file, next, written, byName, counts, unsure);
    next = rewriteTails(next, counts);
    if (outside) bare.push(...bareNames(file, next, map));
    if (next !== text) changed.set(file, next);
  }
  for (const directory of options("also")) {
    for (const [file, text] of untrackedTexts(directory)) {
      const next = rewriteTails(SCRIPT.test(file) ? rewriteRelative(file, text, map, counts) : text, counts);
      if (next !== text) changed.set(file, next);
    }
  }
  // Shims are decided from the sources as they are now, and written after the files have moved.
  const shims = new Map();
  for (const directory of options("shim-for")) {
    for (const source of importedBy(directory, map)) {
      shims.set(source, {});
    }
  }
  for (const [source, entry] of shims) entry.text = shimText(source, map.get(source));

  console.log(`${map.size} files move; ${changed.size} files are rewritten (${counts.relative} relative paths, ${counts.quoted} quoted imports, ${counts.written} written paths); ${shims.size} re-exports stay at old paths`);
  if (unsure.length > 0) {
    console.log(`\n${unsure.length} quoted imports that the sources write in more than one way now — look at each:`);
    for (const line of unsure) console.log(`  ${line}`);
  }
  if (bare.length > 0) {
    console.log(`\n${bare.length} bare names of moved files in quotes — a test may join one to a folder at run time; look at each:`);
    for (const line of bare) console.log(`  ${line}`);
  }
  if (dryRun) return;
  for (const [file, text] of changed) writeFileSync(join(root, file), text);
  for (const [from, to] of map) {
    mkdirSync(join(root, posix.dirname(to)), { recursive: true });
    execFileSync("git", ["mv", from, to], { cwd: root });
  }
  for (const [source, entry] of shims) writeFileSync(join(root, source), entry.text);
  if (shims.size > 0) execFileSync("git", ["add", "--", ...shims.keys()], { cwd: root });
}

if (flag("check")) check();
else if (option("map")) move();
else {
  console.log("usage: node tools/move-sources.mjs --map <map.json> [--dry-run] [--shim-for <dir> ...] [--also <dir> ...] [--root <dir>]\n       node tools/move-sources.mjs --check [--out <file>] [--root <dir>]");
  process.exit(1);
}
