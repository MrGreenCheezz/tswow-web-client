/**
 * 11.12 (12.29): what a frame asked of the driver, for the bench's `--links` mode.
 *
 * A long frame's `submit` phase says that the renderer's own pass was slow and nothing more. The work behind it is
 * one of a few driver calls — a program linked or first drawn, a texture or a buffer uploaded — and which one decides
 * the fix. `GlLedger` wraps those calls on the context and keeps, per frame, how many of each ran, how long they took
 * and how many bytes they carried. `ProgramLife` follows three's program list from the page's start, so a link inside
 * a measured frame can be told from the link of a program that was destroyed earlier and is built again.
 *
 * Both are diagnostics: the wrappers cost two clock reads a call, so a run that uses them is never a measurement.
 */

/** One call's share of a frame. */
export interface GlLedgerEntry {
  /** Calls made. */
  n: number;
  /** Their time together, in milliseconds. */
  ms: number;
  /** The longest of them. */
  maxMs: number;
  /** Bytes they carried: the array or image handed over, or the storage asked for. */
  bytes: number;
}

/** The driver calls that build or upload something, and the draws, whose first use of a program can stall. */
export const GL_LEDGER_CALLS: readonly string[] = [
  "compileShader", "linkProgram", "getProgramParameter", "getProgramInfoLog", "getShaderParameter",
  "getUniformLocation", "getActiveUniform", "getActiveAttrib", "getAttribLocation", "useProgram",
  "texImage2D", "texSubImage2D", "texStorage2D", "texImage3D", "texSubImage3D", "texStorage3D",
  "compressedTexImage2D", "compressedTexSubImage2D", "compressedTexSubImage3D", "generateMipmap",
  "bufferData", "bufferSubData", "readPixels", "getError", "finish", "clientWaitSync",
  "drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced", "drawRangeElements",
];

/** Bytes a call hands to the driver, as far as its arguments say. */
export function glPayloadBytes(name: string, args: readonly unknown[]): number {
  if (name === "bufferData" && typeof args[1] === "number") return args[1];
  // 12.12 (ENV-6): a buffer call may send a part of its view, counted in the view's elements —
  // `bufferSubData(target, at, view, srcOffset, length)` and `bufferData(target, view, usage, srcOffset, length)`.
  // That part is the payload, not the view: a ranged upload was read as the whole buffer.
  const source = name === "bufferSubData" ? args[2] : name === "bufferData" ? args[1] : undefined;
  if (ArrayBuffer.isView(source) && typeof args[3] === "number") {
    const size = (source as ArrayBufferView & { BYTES_PER_ELEMENT?: number }).BYTES_PER_ELEMENT ?? 1;
    const left = source.byteLength / size - args[3];
    const length = args[4];
    return Math.max(0, typeof length === "number" && length > 0 ? Math.min(length, left) : left) * size;
  }
  if (name === "texStorage2D") return Number(args[3]) * Number(args[4]) * 4;
  if (name === "texStorage3D") return Number(args[3]) * Number(args[4]) * Number(args[5]) * 4;
  if (!/^(tex|compressedTex|buffer)/.test(name)) return 0;
  for (let index = args.length - 1; index >= 0; index--) {
    const value = args[index];
    if (ArrayBuffer.isView(value)) return value.byteLength;
    if (value instanceof ArrayBuffer) return value.byteLength;
    if (value !== null && typeof value === "object") {
      const image = value as { width?: unknown; height?: unknown };
      if (typeof image.width === "number" && typeof image.height === "number") return image.width * image.height * 4;
    }
  }
  return 0;
}

export class GlLedger {
  #frame = new Map<string, GlLedgerEntry>();

  /** Wraps `calls` on `context`; a name the context does not have is skipped. */
  constructor(context: object, calls: readonly string[] = GL_LEDGER_CALLS, clock: () => number = () => performance.now()) {
    const target = context as Record<string, unknown>;
    for (const name of calls) {
      const original = target[name];
      if (typeof original !== "function") continue;
      const add = (ms: number, bytes: number): void => {
        let entry = this.#frame.get(name);
        if (!entry) this.#frame.set(name, entry = { n: 0, ms: 0, maxMs: 0, bytes: 0 });
        entry.n++;
        entry.ms += ms;
        entry.bytes += bytes;
        if (ms > entry.maxMs) entry.maxMs = ms;
      };
      target[name] = function (this: unknown, ...args: unknown[]): unknown {
        const at = clock();
        try {
          return (original as (...values: unknown[]) => unknown).apply(this, args);
        } finally {
          add(clock() - at, glPayloadBytes(name, args));
        }
      };
    }
  }

  /** What ran since the last call, by call name; the ledger starts again. */
  take(): Record<string, GlLedgerEntry> {
    const taken = Object.fromEntries(this.#frame);
    this.#frame = new Map();
    return taken;
  }
}

/** One change of three's program list. */
export interface ProgramLifeEvent {
  atMs: number;
  /** `relink`: a program with this key was destroyed before, so this link builds it a second time. */
  kind: "link" | "relink" | "destroy";
  /** A short name of the cache key: its hash and its tail, where the client's own shader tags are. */
  key: string;
}

/** FNV-1a over a cache key: three's keys run to kilobytes, and their identity is all a report needs. */
function keyName(key: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index++) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${(hash >>> 0).toString(16).padStart(8, "0")}:${key.slice(-110).replace(/\s+/g, " ")}`;
}

export class ProgramLife {
  #known = new Set<object>();
  readonly #names = new Map<object, string>();
  readonly #destroyed = new Set<string>();
  #events: ProgramLifeEvent[] = [];

  /** Compares three's program list (`renderer.info.programs`) with the one seen last. */
  scan(list: readonly { cacheKey?: string }[], atMs: number): void {
    const known = this.#known;
    let same = list.length === known.size;
    for (let index = 0; same && index < list.length; index++) same = known.has(list[index]!);
    if (same) return;
    const now = new Set<object>(list);
    for (const program of known) {
      if (now.has(program)) continue;
      const name = this.#names.get(program) ?? "";
      this.#names.delete(program);
      this.#destroyed.add(name);
      this.#events.push({ atMs, kind: "destroy", key: name });
    }
    for (const program of list) {
      if (known.has(program)) continue;
      const name = keyName(program.cacheKey ?? "");
      this.#names.set(program, name);
      this.#events.push({ atMs, kind: this.#destroyed.has(name) ? "relink" : "link", key: name });
    }
    this.#known = now;
  }

  /** The changes since the last call; what was destroyed stays known. */
  take(): ProgramLifeEvent[] {
    const taken = this.#events;
    this.#events = [];
    return taken;
  }
}
