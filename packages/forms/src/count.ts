/**
 * How much of its limit a field has used, in the element its author marked with `data-count`, whose
 * value is the limit: `480 / 500`. Past it, the element gets `data-over`.
 *
 * A screen reader does not hear it on every key. The element marked with `data-count-words` — a live
 * region with the words, `%n of %max characters` — says it once the user stops, and only near the end.
 */

/** From this part of the limit on, it is told. */
const NEAR = 0.9;
/** How long without a key is having stopped. */
const PAUSE = 1000;

export function counter(root: ShadowRoot): ((length: number) => void) | null {
  const shown = root.querySelector<HTMLElement>('[data-count]');
  if (shown === null) return null;
  const said = root.querySelector<HTMLElement>('[data-count-words]');
  let waiting: ReturnType<typeof setTimeout> | undefined;
  let last: number | null = null;
  return (length) => {
    const max = Number(shown.dataset['count']);
    shown.textContent = `${length} / ${max}`;
    shown.toggleAttribute('data-over', length > max);
    // What it starts with is nothing the user has written.
    const first = last === null;
    if (first || last === length || said === null) {
      last = length;
      return;
    }
    last = length;
    clearTimeout(waiting);
    if (length < max * NEAR) {
      said.textContent = '';
      return;
    }
    waiting = setTimeout(() => {
      said.textContent = said.dataset['countWords']!.replace('%n', String(length)).replace('%max', String(max));
    }, PAUSE);
  };
}
