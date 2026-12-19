/**
 * 19.12 (12.16): the result of a pure edit of shader text, remembered.
 *
 * three calls a material's `onBeforeCompile` at the first use of every program key of every material, also when the
 * program is already compiled and the edited text is thrown away (it compares cache keys, not text). A world material's
 * chain of hooks then searches, splits and rebuilds the program's text with its inserted chunks a few times over: 48 KB of
 * garbage a frame on the bench's movement route, for text equal to what the first material of that kind produced.
 *
 * A hook's text work is therefore written as a pure function — text and plain values in, text out, module constants only —
 * and wrapped here. The wrapper answers from a table keyed by every argument: strings by content, numbers and booleans by
 * value. A function that is pure gives the same answer for the same arguments, so the table changes nothing but the
 * cost; each link of a chain hands the next one the very string object it was handed before, whose hash V8 already
 * holds. Uniforms and everything else a hook does stay in the hook and run at every compile.
 *
 * The table is cleared whole when the text it holds passes {@link SHADER_TEXT_MEMO_LIMIT}: its size is bounded by the
 * number of different shader texts, not by the number of materials, and the limit only guards against a source of ever
 * new text.
 */

/** UTF-16 units of keys and results held before every table is emptied (one-byte text: about as many bytes). */
export const SHADER_TEXT_MEMO_LIMIT = 24 * 1024 * 1024;

type Table = Map<unknown, unknown>;

const TABLES: Table[] = [];
let heldUnits = 0;
let heldResults = 0;
let hits = 0;
let misses = 0;
let clears = 0;
let limit = SHADER_TEXT_MEMO_LIMIT;

function units(value: unknown): number {
  if (typeof value === "string") return value.length;
  if (value === null || typeof value !== "object") return 0;
  let sum = 0;
  for (const part of Object.values(value)) if (typeof part === "string") sum += part.length;
  return sum;
}

function clearAll(): void {
  for (const table of TABLES) table.clear();
  heldUnits = 0;
  heldResults = 0;
  clears++;
}

/**
 * Wraps a pure edit taking exactly `arity` arguments (strings, numbers, booleans). The answer of a call is the answer
 * of the first call with equal arguments; an answer that is an object is frozen and shared, so a caller reads it and
 * never writes it. A call that throws is not remembered and throws again.
 */
export function memoShaderEdit<A extends readonly (string | number | boolean)[], R extends string | null | Readonly<Record<string, string>>>(
  arity: A["length"],
  edit: (...args: A) => R,
): (...args: A) => R {
  if (!Number.isInteger(arity) || arity < 1) throw new Error("A remembered shader edit takes at least one argument");
  const root: Table = new Map();
  TABLES.push(root);
  const last = arity - 1;
  return (...args: A): R => {
    if (args.length !== arity) throw new Error(`A remembered shader edit of ${arity} arguments was called with ${args.length}`);
    let table = root;
    for (let index = 0; index < last; index++) {
      let next = table.get(args[index]) as Table | undefined;
      if (next === undefined) {
        next = new Map();
        table.set(args[index], next);
        heldUnits += units(args[index]);
      }
      table = next;
    }
    const key = args[last];
    const known = table.get(key); // an answer is never `undefined`
    if (known !== undefined) {
      hits++;
      return known as R;
    }
    misses++;
    const result = edit(...args);
    if (result !== null && typeof result === "object") Object.freeze(result);
    table.set(key, result);
    heldUnits += units(key) + units(result);
    heldResults++;
    if (heldUnits > limit) clearAll();
    return result;
  };
}

export interface ShaderTextMemoStats {
  /** Answers held now, and the UTF-16 units of the keys and answers holding them. */
  readonly results: number;
  readonly units: number;
  readonly hits: number;
  readonly misses: number;
  /** Times every table was emptied at the limit. */
  readonly clears: number;
}

/** Diagnostics, the bench and tests. */
export function shaderTextMemoStats(): ShaderTextMemoStats {
  return { results: heldResults, units: heldUnits, hits, misses, clears };
}

/** Tests: empty every table, and set the limit (no argument: the default). */
export function resetShaderTextMemo(units = SHADER_TEXT_MEMO_LIMIT): void {
  clearAll();
  hits = 0;
  misses = 0;
  clears = 0;
  limit = units;
}
