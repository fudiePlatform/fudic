/**
 * What the PAGE says is wrong with a field — what its server answered — in the element of the
 * component marked `data-page-error`. It is said until the user edits the field: what was wrong is no
 * longer there, and nobody has looked at what is there now.
 *
 * Its text is the view's, and the view goes on writing it. So it is taken out of the element and kept,
 * nodes and all, and put back when there is something to say again.
 */

import type { NativeField } from './field.js';

export interface PageError {
  /** The user has edited the field: it is not said any more. */
  answer(field: NativeField): void;
  /** The view may have written another one: if it has, it is said. */
  look(field: NativeField): void;
  /** The form has been sent: what the page says of it counts again. */
  sent(field: NativeField): void;
}

const textOf = (nodes: readonly Node[]): string => nodes.map((node) => node.textContent).join('');

export function pageError(place: Element | null): PageError {
  /** What was taken out, and what it said then. */
  let kept: { readonly nodes: readonly ChildNode[]; readonly text: string } | null = null;

  const sent = (field: NativeField): void => {
    if (kept === null) return;
    const { nodes } = kept;
    kept = null;
    place!.replaceChildren(...nodes);
    if (textOf(nodes) !== '') field.setAttribute('aria-invalid', 'true');
  };

  return {
    answer(field) {
      if (place === null || kept !== null || place.textContent === '') return;
      const nodes = [...place.childNodes];
      kept = { nodes, text: textOf(nodes) };
      place.replaceChildren();
      field.removeAttribute('aria-invalid');
    },
    look(field) {
      if (kept !== null && textOf(kept.nodes) !== kept.text) sent(field);
    },
    sent,
  };
}
