/**
 * An Escape pressed while the component that opens a dialog is still on its way.
 *
 * The press that opens it is held and repeated, so the Escape that came behind finds nothing to
 * close, and the dialog would open afterwards for somebody who has already said no. A repeated
 * Escape does not close it either: the browser answers only the one of the user. So what the
 * browser does with it is done here, once the gestures before it have been repeated.
 */

import { up } from './registry.js';

/**
 * What an Escape closes: a modal dialog and a popover that is not manual. Inside `:is()`, a
 * browser that does not know the pseudo-class matches nothing instead of throwing.
 */
const LAYER = 'dialog:not([closedby=none i]):is(:modal), [popover]:not([popover=manual i]):is(:popover-open)';

/** Those that are open, also inside a component. */
function layersIn(root: ParentNode): readonly HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('*')].flatMap((el) => [
    ...(el.matches(LAYER) ? [el] : []),
    ...(el.shadowRoot === null ? [] : layersIn(el.shadowRoot)),
  ]);
}

/** The one the focus is in, which is the one on top; with the focus in none, the last. */
function topOf(layers: readonly HTMLElement[]): HTMLElement | undefined {
  let node: Node | null = document.activeElement;
  for (let inner = node; inner !== null; inner = (inner as Element).shadowRoot?.activeElement ?? null) node = inner;
  for (; node !== null; node = up(node)) if (layers.includes(node as HTMLElement)) return node as HTMLElement;
  return layers.at(-1);
}

/** Closed as the browser does: the page hears `cancel`, and may say no. */
function close(layer: HTMLElement): void {
  if (layer.localName !== 'dialog') {
    layer.hidePopover();
    return;
  }
  const dialog = layer as HTMLDialogElement;
  if (typeof dialog.requestClose === 'function') dialog.requestClose();
  else if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
}

/**
 * What is left to do for this Escape once its turn comes, or `null` when it is any other event.
 * Read after the event has been held: one the browser has answered by itself closes only what has
 * opened since.
 */
export function escapeOf(event: Event): (() => void) | null {
  const { key, isComposing } = event as KeyboardEvent;
  if (event.type !== 'keydown' || key !== 'Escape' || isComposing) return null;
  const answered = event.defaultPrevented ? [] : layersIn(document);
  return () => {
    const top = topOf(layersIn(document).filter((layer) => !answered.includes(layer)));
    if (top !== undefined) close(top);
  };
}
