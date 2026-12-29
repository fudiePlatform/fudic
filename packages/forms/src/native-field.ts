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

/** Keeps telling it, as the user edits the field. */
export function followField(host: HTMLElement, internals: ElementInternals, field: NativeField): Cleanup {
  const tell = (): void => {
    report(host, internals, field);
  };
  field.addEventListener('input', tell);
  field.addEventListener('change', tell);
  tell();
  return () => {
    field.removeEventListener('input', tell);
    field.removeEventListener('change', tell);
  };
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
