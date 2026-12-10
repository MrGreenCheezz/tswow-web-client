/**
 * 12.25: the pictures of frames that are not built yet (`FrameXmlDomRenderer`'s `deferHidden`).
 *
 * A frame takes its pictures from the texture source when it is applied, and they arrive later. The
 * first walk used to build every hidden frame, so a window's art was fetched during the mount and
 * was in the page long before the window was first opened. Built at its first show, a window would
 * draw its text first and its art when the fetches came back: one frame on a local gateway
 * (measured on the stand: 254 of 1,711 pictures of 32 windows not yet drawn at the first paint),
 * a round trip each for a player on another machine.
 *
 * So the pictures are still taken ahead of time, without the elements: the same references a
 * hidden frame's first apply binds — a Texture's file, a StatusBar's fill, a Backdrop's background
 * and edge — held here until the frame is built and holds them itself. A picture Lua gives a frame
 * later is fetched when the frame is next shown, as it was for a frame built hidden. A SimpleHTML
 * page's own pictures are not taken (the page is laid out when it is built).
 *
 * What is taken is the frame's state when the walk reaches it, after the mount, where the first walk
 * took the state it found during the mount. Measured on the stand by address: 657 files against 641,
 * 22 of them new (files Lua named after the first walk: gossip icons, the taxi map, an item text's
 * stone), 6 no longer taken (files the first walk saw and Lua replaced since: four corners of the
 * friends window, two pieces of the auction's). At the first paint of 32 windows, 16 elements are
 * drawn that used to come a frame later and 2 come a frame later that used to be drawn.
 */
import { frameXmlStatusBarRegion } from "./FrameXmlStatusBarRegion.js";
import { frameXmlTexturePath, type FrameXmlTextureSource } from "./FrameXmlTextures.js";
import type { FrameXmlFrame } from "./FrameXmlTypes.js";

interface Held {
  readonly pictures: readonly string[];
  readonly edge: string | undefined;
}

/** What `warm` reads of a frame. */
type PictureFrame = Pick<FrameXmlFrame, "type" | "texture" | "statusBar" | "backdrop">;

/** The pictures one frame binds when it is first applied: texture-source paths, and its edge file. */
export function frameXmlFramePictures(frame: PictureFrame): Held {
  const pictures: string[] = [];
  const add = (reference: string | undefined): void => {
    const trimmed = reference?.trim();
    if (trimmed) pictures.push(frameXmlTexturePath(trimmed));
  };
  if (frame.type === "Texture") add(frame.texture);
  if (frame.type === "StatusBar" && !frameXmlStatusBarRegion(frame as FrameXmlFrame)) add(frame.statusBar.texture);
  add(frame.backdrop?.bgFile);
  const edge = frame.backdrop?.edgeFile?.trim();
  return { pictures, edge: edge ? frameXmlTexturePath(edge) : undefined };
}

export class FrameXmlPictureWarmup<Frame extends PictureFrame = FrameXmlFrame> {
  readonly #source: FrameXmlTextureSource;
  readonly #held = new Map<Frame, Held>();

  constructor(source: FrameXmlTextureSource) {
    this.#source = source;
  }

  /** How many frames hold pictures here. */
  get size(): number {
    return this.#held.size;
  }

  /** Take the pictures `frame` will bind, once; a frame with none costs nothing to ask again. */
  warm(frame: Frame): void {
    if (this.#held.has(frame)) return;
    const wanted = frameXmlFramePictures(frame);
    if (wanted.pictures.length === 0 && wanted.edge === undefined) return;
    for (const path of wanted.pictures) this.#source.acquire(path);
    if (wanted.edge !== undefined) this.#source.acquireEdge(wanted.edge);
    this.#held.set(frame, wanted);
  }

  /** The frame is built and holds its own pictures: give back what was held for it. */
  release(frame: Frame): void {
    const held = this.#held.get(frame);
    if (!held) return;
    this.#held.delete(frame);
    for (const path of held.pictures) this.#source.release(path);
    if (held.edge !== undefined) this.#source.releaseEdge(held.edge);
  }

  /** Give everything back (the renderer mounts another tree, or is destroyed). */
  clear(): void {
    for (const frame of [...this.#held.keys()]) this.release(frame);
  }
}
