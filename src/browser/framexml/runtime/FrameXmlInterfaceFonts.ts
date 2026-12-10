/**
 * 12.19 (09.12): the world interface is built with its own fonts already in the page.
 *
 * The fonts were asked for when the renderer registered them, one line before the first build of the page, and
 * from there to the end of the mount nothing yields: the faces could only arrive after the mount had returned.
 * Everything the mount measured — the first build, every window gate, the handlers of the first events — was
 * measured in the fallback face, and what Lua had sized from those widths stayed that way until its handler ran
 * again. Measured on the stand (PERF_STATUS, step 35): a window opened right after the mount found no interface
 * face in the page (`document.fonts` empty), and the friends window's tabs came out 72.4 / 55.9 / 78.3 / 75.5 /
 * 63.2 wide instead of 71.2 / 55.9 / 74.1 / 73.3 / 62.1; which of the two a run got depended on how long the
 * mount took, so a shorter mount lost the race more often.
 *
 * The files are asked for as soon as the font objects exist, while the entry add-ons still load, and the mount
 * waits for them before it builds the page — for a bounded time, so a font that never answers cannot hold the
 * loading screen. A face that comes after the limit is handled as before: the renderer measures again when it
 * arrives (`FrameXmlDomRenderer.fontArrived`).
 */
import type { FrameXmlFontLoader } from "../../ui/framexml_compat/FrameXmlFonts.js";

/** How long the mount waits for its fonts before it builds the page without them. */
export const FRAMEXML_FONT_WAIT_LIMIT_MS = 2_000;

export interface FrameXmlInterfaceFontsOptions {
  readonly loader: Pick<FrameXmlFontLoader, "load" | "settled">;
  /** The font objects' files (`bridge.fontStyles`). */
  readonly styles: readonly { readonly file?: string | undefined }[];
  /** The renderer's family name for a file (`fontFamilyName`): the face must be published under it. */
  readonly family: (file: string) => string;
  readonly limitMs?: number;
  /** Injected for tests; default to the global timers. */
  readonly setTimer?: (callback: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

/**
 * Ask for every font file the font objects name, each once, and answer how the wait for them ended: "arrived"
 * when every load finished (a file that failed for good has finished too), "late" when the limit passed first.
 * The limit's timer is cleared when the fonts win, so it holds no page and no test process.
 */
export function startFrameXmlInterfaceFonts(options: FrameXmlInterfaceFontsOptions): Promise<"arrived" | "late"> {
  const asked = new Set<string>();
  for (const style of options.styles) {
    const file = style.file?.trim();
    if (!file || asked.has(file.toLowerCase())) continue;
    asked.add(file.toLowerCase());
    void options.loader.load(file, options.family(file));
  }
  const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  return new Promise((resolve) => {
    const timer = setTimer(() => resolve("late"), options.limitMs ?? FRAMEXML_FONT_WAIT_LIMIT_MS);
    void options.loader.settled().then(() => {
      clearTimer(timer);
      resolve("arrived");
    });
  });
}
