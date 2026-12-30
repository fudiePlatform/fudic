/**
 * The native field inside a control-component: which one it is, and the Enter it cannot answer.
 *
 * A group of radios is several `<input>` with one value, and its component names the `<fieldset>`
 * around them. That is its target, and the field is the radio that speaks for all of them.
 */

import { cellsIn, isCells } from './cells.js';
import { choicesIn } from './choices.js';

/** The native elements that hold a value. */
export type NativeField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export function isNativeField(el: Element | null): el is NativeField {
  return el !== null && /^(input|select|textarea)$/u.test(el.localName);
}

/** What the author of a component named as its field: a native one, or the `<fieldset>` around several. */
export type FieldTarget = NativeField | HTMLFieldSetElement;

export function isFieldTarget(el: Element | null): el is FieldTarget {
  return isNativeField(el) || el?.localName === 'fieldset';
}

/** The options of a group, its radios or, with `data-choices`, its checkboxes too; none in a target that is the field itself. */
export const radiosIn = (target: Element): HTMLInputElement[] =>
  target.hasAttribute('data-choices') ? choicesIn(target) : [...target.querySelectorAll<HTMLInputElement>('input[type="radio"]')];

/**
 * The field of a target. Of a group, the radio that is chosen; with none, the first that can be, which
 * says for all of them that one is missing. Of a text in cells, the first that is empty, or the last.
 */
export function fieldIn(target: FieldTarget): NativeField | null {
  if (isNativeField(target)) return target;
  if (isCells(target)) {
    const cells = cellsIn(target);
    return cells.find((cell) => cell.value === '') ?? cells.at(-1) ?? null;
  }
  const radios = radiosIn(target);
  return radios.find((radio) => radio.checked) ?? radios.find((radio) => !radio.disabled) ?? radios[0] ?? null;
}

/**
 * An Enter in a field sends its form: the browser does it for a field of the form, and one in a
 * shadow root has none. As it does, it presses the first button that sends the form, and with no
 * button it sends a form of one field.
 *
 * In a task of its own, because the page may cancel the key further up, after this has heard it, and
 * a microtask runs before the page does.
 */
export function sendOnEnter(internals: ElementInternals, target: FieldTarget): void {
  if (!/^(input|fieldset)$/u.test(target.localName)) return;
  target.addEventListener('keydown', (event) => {
    const { key, isComposing } = event as KeyboardEvent;
    if (key !== 'Enter' || isComposing) return;
    setTimeout(() => {
      const { form } = internals;
      if (event.defaultPrevented || form === null) return;
      const elements = [...form.elements] as HTMLElement[];
      const button =
        elements.find((el) => (el as HTMLButtonElement).type === 'submit') ??
        form.querySelector<HTMLElement>('input[type=image]');
      if (button !== null) button.click();
      else if (elements.filter((el) => /^input$|-/u.test(el.localName)).length === 1) form.requestSubmit();
    });
  });
}
