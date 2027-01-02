/**
 * A checkbox neither on nor off, because it stands for several and only some are on. HTML has no
 * attribute for it: it is a property, and only code can write it. Its author marks the field with
 * `data-indeterminate`, which the server paints and a style can draw, and here it reaches the browser
 * and, with it, a screen reader. The runtime (`@fudic/core`) brings up on load a field with that mark.
 */

import type { NativeField } from './field.js';

const MARK = 'data-indeterminate';

/** Reads the mark again each time it is called, and writes only what has changed. */
export function mixed(field: NativeField): () => void {
  let last = false;
  // The user has decided: the browser takes the state off by itself, and the mark goes with it.
  field.addEventListener('change', () => {
    field.removeAttribute(MARK);
    last = false;
  });
  return () => {
    const now = field.hasAttribute(MARK);
    if (now === last) return;
    last = now;
    (field as HTMLInputElement).indeterminate = now;
  };
}
