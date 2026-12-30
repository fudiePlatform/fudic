/**
 * What the user did in a field before anything of fudic was listening.
 *
 * A field works as soon as it is painted, and the runtime comes later: until then nobody hears it.
 * What was done stays in the field, so it is read from there and said again, and it goes the way of
 * any other gesture: its component comes up and hears it.
 */

import { ID_ATTR, up } from './registry.js';

/** A gesture already held since the listeners were in: its type and where it landed. */
export type Held = readonly [type: string, target: EventTarget];

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** What decides the value an untouched input shows: a range with none is at its middle. */
const SHAPES = ['type', 'min', 'max', 'step', 'multiple', 'value'];

const NO_VALUE = /^(hidden|submit|button|reset|image)$/u;

/** The text-like fields, whose `change` the browser still has to fire when the focus leaves them. */
const TYPED = /^(text|search|tel|url|email|password|number|textarea)$/u;

function inputEdited(field: HTMLInputElement): boolean {
  if (NO_VALUE.test(field.type)) return false;
  // Of a group of radios only the one that was pressed says so, as in the browser.
  if (field.type === 'radio') return field.checked && !field.defaultChecked;
  if (field.type === 'checkbox') return field.checked !== field.defaultChecked;
  if (field.type === 'file') return field.files!.length > 0;
  const untouched = document.createElement('input');
  for (const name of SHAPES) {
    const value = field.getAttribute(name);
    if (value !== null) untouched.setAttribute(name, value);
  }
  return field.value !== untouched.value;
}

const marked = (option: HTMLOptionElement): boolean => option.hasAttribute('selected');

function selectEdited(field: HTMLSelectElement): boolean {
  const options = [...field.options];
  if (field.multiple) return options.some((option) => option.selected !== marked(option));
  // With none marked, the browser shows the first that can be chosen; with several, the last.
  const shown = options.filter(marked).at(-1) ?? options.find((option) => !option.disabled);
  const chosen = options.find((option) => option.selected);
  return chosen !== undefined && chosen !== shown;
}

/** Whether the field holds something other than what the server painted. */
function edited(field: Field): boolean {
  if (field.localName === 'select') return selectEdited(field as HTMLSelectElement);
  if (field.localName === 'textarea') return field.value !== (field as HTMLTextAreaElement).defaultValue;
  return inputEdited(field as HTMLInputElement);
}

/** The fields of the page, also inside its components. */
function fieldsIn(root: ParentNode): readonly Field[] {
  return [...root.querySelectorAll('*')].flatMap((el) => [
    ...(/^(input|select|textarea)$/u.test(el.localName) ? [el as Field] : []),
    ...(el.shadowRoot === null ? [] : fieldsIn(el.shadowRoot)),
  ]);
}

/** Whether a component, or the route, is around the node: nobody else is told anything. */
function inInstance(node: Node): boolean {
  for (let at: Node | null = node; at !== null; at = up(at)) {
    if ((at as Partial<Element>).hasAttribute?.(ID_ATTR) === true) return true;
  }
  return false;
}

/** Where the focus is, also inside a component. */
function focused(doc: Document): Element | null {
  let at = doc.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at === doc.body ? null : at;
}

/**
 * Read NOW what was done, and hand back what says it again. What is in `held` is left out: it
 * is repeated by who holds it.
 */
export function doneBefore(doc: Document, held: readonly Held[]): () => void {
  const isHeld = (type: string, target: EventTarget): boolean => held.some(([t, at]) => t === type && at === target);
  const focus = focused(doc);
  const again: (() => void)[] = [];
  if (focus !== null && inInstance(focus) && !isHeld('focusin', focus)) {
    again.push(() => focus.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true })));
  }
  for (const field of fieldsIn(doc)) {
    if (!edited(field) || isHeld('input', field) || !inInstance(field)) continue;
    again.push(() => field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true })));
    // Still writing in it: its own `change` comes when the focus leaves.
    if (field === focus && TYPED.test(field.type)) continue;
    again.push(() => field.dispatchEvent(new Event('change', { bubbles: true })));
  }
  return () => {
    for (const say of again) say();
  };
}
