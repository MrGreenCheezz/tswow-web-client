// 13.09 (09.12, lane input): the rule of `wireMouse`'s document-level `contextmenu` handler, taken out of
// Controls.ts unchanged so a test asks it rather than reading the handler's text.

/**
 * Whether a right click on `target` keeps the browser's own menu: an editable field (an input, a text area, a select or
 * a content-editable region) does, so chat and form menus (paste, spellcheck) keep working; everything else is the
 * game's right button, which never opens a browser menu in the original client.
 */
export function keepsBrowserMenu(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement || (target instanceof HTMLElement && target.isContentEditable);
}
