/**
 * What of a component goes with what its field holds.
 *
 * In a group marked with `data-most`, the options that are left once there are that many. In an element
 * marked with `data-off-at`, whether it is of any use: it is `inert` while the field holds that number, as
 * the button that takes one when there is no less.
 *
 * And what a field says, shown somewhere else of its component, in the element marked with `data-shown`.
 *
 * On a text, it is where its sliders are, `20 € – 80 €`, with the mark as the unit. A screen reader hears
 * each one with its unit too. On an `<input type="color">`, the palette beside the code of a colour, it is
 * that colour, with `data-empty="true"` while there is none.
 */

import { chosenIn, keepMost } from './choices.js';
import type { FieldTarget } from './field.js';
import { amount, keepOrder, rangesOf } from './ranges.js';

/** Shows what the field holds; `value` is the one of its control, when it has one. */
export type Shower = (field: FieldTarget, text: string, value?: unknown) => void;

export function shower(root: ShadowRoot): Shower | null {
  if (root.querySelector('[data-most]') !== null) {
    return (group, _, value) => keepMost(group, value === undefined ? chosenIn(group) : (value as readonly string[]));
  }
  const offs = [...root.querySelectorAll<HTMLElement>('[data-off-at]')];
  if (offs.length > 0) {
    return (_, text) => {
      for (const off of offs) off.inert = text !== '' && Number(text) === Number(off.dataset['offAt']);
    };
  }
  const shown = root.querySelector<HTMLElement>('[data-shown]');
  if (shown === null) return null;
  if (shown.localName === 'input') {
    const palette = shown as HTMLInputElement;
    // A browser with no palette makes it one more field of text, and there is one already.
    palette.hidden = palette.type !== 'color';
    // Chosen before this came: the page is about to be told, and it is newer than the field.
    let early = palette.hasAttribute('value') && palette.value !== palette.defaultValue.toLowerCase();
    return (_, text) => {
      const whole = /^#[\da-f]{6}$/iu.test(text);
      shown.dataset['empty'] = String(!whole);
      if (whole && !early) palette.value = text.toLowerCase();
      early = false;
    };
  }
  let followed: HTMLInputElement | null = null;
  // Before anybody reads where they are: the form and the page hear it on its way up.
  root.addEventListener('input', (event) => keepOrder(followed!, event.target), true);
  return (field, _, value) => {
    followed = field as HTMLInputElement;
    keepOrder(followed);
    const unit = shown.dataset['shown']!;
    const given = [value].flat();
    const words = rangesOf(followed).map((range, i) => {
      const said = amount(given[i] ?? range.value, unit);
      range.setAttribute('aria-valuetext', said);
      // From here on, its component may move it by itself.
      range.dataset['ready'] = '';
      return said;
    });
    const all = words.join(' – ');
    if (shown.textContent !== all) shown.textContent = all;
  };
}
