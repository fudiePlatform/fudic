/**
 * A control-component used WITHOUT `control=`: it answers to its `<form>` as the native field in
 * it would, if the form could see it. The field lives in a shadow root and the form does not, so
 * what the browser does with a field of its own is carried here to the host: its value under the
 * host's `name`, its validity, its reset, and being disabled by a `<fieldset>`.
 */

import type { Cleanup } from '@fudic/core';
import type { NativeField } from './field.js';

const isTicked = (field: NativeField): boolean => /^(checkbox|radio)$/u.test(field.type);

/** What the field sends, as the browser sends it: nothing for an unticked box or a disabled field. */
function sentBy(field: NativeField, name: string | null): File | string | FormData | null {
  if (field.disabled) return null;
  if (isTicked(field)) return (field as HTMLInputElement).checked ? field.value : null;
  const many =
    field.type === 'file'
      ? [...(field as HTMLInputElement).files!]
      : field.type === 'select-multiple'
        ? [...(field as HTMLSelectElement).selectedOptions].map((option) => option.value)
        : null;
  if (many === null) return field.value;
  // Several values go under one name, and without a name there is nowhere for them to go.
  if (name === null || many.length === 0) return null;
  const entries = new FormData();
  for (const one of many) entries.append(name, one);
  return entries;
}

/** Tells the form what the field holds now, and whether it is valid. */
export function report(host: HTMLElement, internals: ElementInternals, field: NativeField): void {
  internals.setFormValue(sentBy(field, host.getAttribute('name')));
  // A disabled field is not validated, and its `validity` still says what it would be.
  if (field.disabled || field.validity.valid) internals.setValidity({});
  else internals.setValidity(field.validity, field.validationMessage, field);
}

/** The form whose button is being pressed: what the browser checks now, it checks to send it. */
let sending: HTMLFormElement | null = null;
let listening = false;

/** Notes every press of a button that sends a form, wherever the button is. Once for the page. */
function listenToSends(): void {
  if (listening) return;
  listening = true;
  document.addEventListener(
    'click',
    (event) => {
      const button = event.composedPath().find((el) => /^(submit|image)$/u.test(String((el as Partial<HTMLButtonElement>).type)));
      if (button === undefined) return;
      sending = (button as HTMLButtonElement).form;
      // The browser checks the form right after the click, before the next task.
      setTimeout(() => {
        sending = null;
      });
    },
    true,
  );
}

/** The first element of the form the browser would stop at. */
const firstWrong = (form: HTMLFormElement): Element | undefined =>
  [...form.elements].find((el) => {
    const { validity, willValidate = true } = el as Partial<HTMLInputElement>;
    return willValidate && validity?.valid === false;
  });

/**
 * Keeps telling it, as the user edits the field, and says in `message` what the browser says of it.
 *
 * Late to accuse and quick to forgive, as a field of `@fudic/forms`: nothing while it is written for
 * the first time, the words of the browser on leaving it wrong or on sending the form, and then every
 * key counts.
 *
 * When the user sends the form, the bubble of the browser would say the same on top of the message, so
 * it is cancelled, and the focus is taken to the first field that is wrong as the browser would. When
 * it is the code of the page that asks (`checkValidity`, `reportValidity`), the browser answers alone.
 */
export function followField(
  host: HTMLElement,
  internals: ElementInternals,
  field: NativeField,
  message: HTMLElement | null,
): Cleanup {
  const say = (): void => {
    tell(field, message, field.disabled ? '' : field.validationMessage);
  };
  const input = (): void => {
    report(host, internals, field);
    if (message !== null && message.textContent !== '') say();
  };
  const change = (): void => {
    report(host, internals, field);
    say();
  };
  const invalid = (event: Event): void => {
    const form = internals.form;
    if (message === null || form === null || sending !== form) return;
    event.preventDefault();
    say();
    // After the browser has gone to a wrong field of its own, that may come later in the form.
    if (firstWrong(form) === host) setTimeout(() => host.focus());
  };
  listenToSends();
  field.addEventListener('input', input);
  field.addEventListener('change', change);
  host.addEventListener('invalid', invalid);
  report(host, internals, field);
  return () => {
    field.removeEventListener('input', input);
    field.removeEventListener('change', change);
    host.removeEventListener('invalid', invalid);
  };
}

/**
 * Writes the message of a field, and marks it. With nothing said and nothing to say it touches
 * nothing: the page may have marked the field for reasons of its own.
 */
export function tell(field: NativeField, message: HTMLElement | null, text: string): void {
  if (message === null || message.textContent === text) return;
  message.textContent = text;
  if (text === '') field.removeAttribute('aria-invalid');
  else field.setAttribute('aria-invalid', 'true');
}

/** What the view writes in a field: its text, or whether it is ticked. */
type Written = string | boolean;

const nameOf = (field: NativeField): 'value' | 'checked' => (isTicked(field) ? 'checked' : 'value');

/** What the server painted in the field, whatever the user has done to it since. */
export function paintedIn(field: NativeField): Written {
  if (field.localName === 'select') {
    const options = [...(field as HTMLSelectElement).options];
    return (options.findLast((option) => option.hasAttribute('selected')) ?? options[0])?.value ?? '';
  }
  return isTicked(field) ? (field as HTMLInputElement).defaultChecked : (field as HTMLInputElement).defaultValue;
}

/**
 * Runs an update of the component without letting it take away what the user has written. The view
 * writes the value of a field on every pass, and the one of this component is what the field STARTS
 * with: said again, it is no news. A different one is, and it is also what a reset goes back to.
 *
 * Returns what the view has written last, for the next time. The field itself is not touched unless
 * there is something new, so the caret stays where it is.
 */
export function keepingEdits(field: NativeField, painted: Written, update: () => void): Written {
  const name = nameOf(field);
  const own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), name)!;
  let last = painted;
  Object.defineProperty(field, name, {
    configurable: true,
    // The view compares before it writes: with what it said last, not with what the user has written.
    get: () => last,
    set: (next: Written) => {
      last = next;
      if (field.localName !== 'select') Object.assign(field, name === 'checked' ? { defaultChecked: next } : { defaultValue: next });
      own.set!.call(field, next);
    },
  });
  try {
    update();
  } finally {
    delete (field as Partial<Record<typeof name, unknown>>)[name];
  }
  return last;
}

/** Back to what the field was written with, as the browser resets one of its own. */
export function resetField(field: NativeField): void {
  if (field.localName === 'select') {
    const select = field as HTMLSelectElement;
    const marked = [...select.options].map((option) => option.hasAttribute('selected'));
    // With none marked, a drop-down shows its first option.
    if (!select.multiple) select.selectedIndex = Math.max(0, marked.lastIndexOf(true));
    else for (const [at, option] of [...select.options].entries()) option.selected = marked[at]!;
    return;
  }
  const input = field as HTMLInputElement;
  if (isTicked(input)) input.checked = input.defaultChecked;
  else input.value = input.type === 'file' ? '' : input.defaultValue;
}
