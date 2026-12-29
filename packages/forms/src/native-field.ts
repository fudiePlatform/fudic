/**
 * A control-component used WITHOUT `control=`: it answers to its `<form>` as the native field in
 * it would, if the form could see it. The field lives in a shadow root and the form does not, so
 * what the browser does with a field of its own is carried here to the host: its value under the
 * host's `name`, its validity, its reset, and being disabled by a `<fieldset>`.
 */

import type { Cleanup } from '@fudic/core';

/** The native elements that hold a value. */
export type NativeField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export function isNativeField(el: Element | null): el is NativeField {
  return el !== null && /^(input|select|textarea)$/u.test(el.localName);
}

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

/**
 * Keeps telling it, as the user edits the field, and says in `message` what the browser says of it.
 *
 * Late to accuse and quick to forgive, as a field of `@fudic/forms`: nothing while it is written for
 * the first time, the words of the browser on leaving it wrong or on sending the form, and then every
 * key counts. The bubble of the browser is not cancelled: it is what takes the user to the field.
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
  field.addEventListener('input', input);
  field.addEventListener('change', change);
  host.addEventListener('invalid', say);
  report(host, internals, field);
  return () => {
    field.removeEventListener('input', input);
    field.removeEventListener('change', change);
    host.removeEventListener('invalid', say);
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
