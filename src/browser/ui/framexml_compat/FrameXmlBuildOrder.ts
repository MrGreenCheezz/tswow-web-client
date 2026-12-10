/**
 * 12.25: where an element goes among its host's children when its frame is built later than the
 * frames around it (`FrameXmlDomRenderer`'s `deferHidden`).
 *
 * The page orders two boxes of one z-index by their order in the document, and that order used to be
 * the order the renderer first met the frames in: the first walk built every frame, hidden ones
 * included, and appended each element as it went; a frame created or moved to another parent later
 * was appended later. Two textures of one draw layer overlap that way all over the stock interface —
 * an icon and the border declared after it — so the order is part of the picture.
 *
 * A renderer that builds a hidden frame only when something first needs it meets the frame at the
 * same moment as before and builds it later. So the moment is kept apart from the building: every
 * walk that can meet a new frame gives it the next number (`see`), built or not, and an element is
 * put before the first element of its host that holds a later number (`place`). An element moved to
 * another host goes last there (`moved`), as an append put it.
 */
export class FrameXmlBuildOrder<Frame extends { readonly parent?: Frame | undefined }> {
  #last = 0;
  readonly #seen = new WeakMap<Frame, { at: number; parent: Frame | undefined }>();
  readonly #placed = new WeakMap<object, number>();

  /** The number of the walk's first meeting with this frame under the parent it has now. */
  see(frame: Frame): number {
    const known = this.#seen.get(frame);
    if (known === undefined) {
      const at = (this.#last += 1);
      this.#seen.set(frame, { at, parent: frame.parent });
      return at;
    }
    if (known.parent !== frame.parent) {
      known.parent = frame.parent;
      known.at = this.#last += 1;
    }
    return known.at;
  }

  /** The frame's element changes host now: its number becomes the latest. */
  moved(frame: Frame): number {
    const at = (this.#last += 1);
    const known = this.#seen.get(frame);
    if (known === undefined) this.#seen.set(frame, { at, parent: frame.parent });
    else {
      known.at = at;
      known.parent = frame.parent;
    }
    return at;
  }

  /**
   * Put `element` into `host` where the number `at` belongs: after the last placed element with an
   * earlier number. Nodes this class did not place (a frame's private paint nodes) are stepped over.
   * A frame met in order is the common case and costs one comparison; a host that cannot say what
   * its last element is (a test's document stub) gets a plain append.
   */
  place(host: HTMLElement, element: HTMLElement, at: number): void {
    this.#placed.set(element, at);
    let before: Element | undefined;
    if (typeof host.insertBefore === "function") {
      for (let node = host.lastElementChild ?? undefined; node; node = node.previousElementSibling ?? undefined) {
        if (node === element) continue;
        const other = this.#placed.get(node);
        if (other === undefined) continue;
        if (other < at) break;
        before = node;
      }
    }
    if (before) host.insertBefore(element, before);
    else host.append(element);
  }
}
