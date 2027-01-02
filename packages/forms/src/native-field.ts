/**
 * A control-component used WITHOUT `control=`: it answers to its `<form>` as the native field in
 * it would, if the form could see it. The field lives in a shadow root and the form does not, so
 * what the browser does with a field of its own is carried here to the host: its value under the
 * host's `name`, its validity, its reset, and being disabled by a `<fieldset>`.
 */

import type { Cleanup } from '@fudic/core';
import { cellsIn, flawOfCells, isCells, startCells, textIn } from './cells.js';
import { chosenIn, isMany, isMissing } from './choices.js';
import { fieldIn, radiosIn, type FieldTarget, type NativeField } from './field.js';
import { placesOf, rangesOf } from './ranges.js';
import type { PageError } from './page-error.js';

const isTicked = (field: NativeField): boolean => /^(checkbox|radio)$/u.test(field.type);

/** Whether it is out of use: by itself, or with the group it is in. */
const isOff = (target: FieldTarget, field: NativeField | null): boolean => target.disabled || field === null || field.disabled;

/** What the field sends, as the browser sends it: nothing for an unticked box or a disabled field. */
function sentBy(target: FieldTarget, name: string | null): File | string | FormData | null {
  const field = fieldIn(target);
  if (field === null || isOff(target, field)) return null;
  if (isCells(target)) return textIn(target);
  if (isTicked(field) && !isMany(target)) return (field as HTMLInputElement).checked ? field.value : null;
  const many = isMany(target)
    ? chosenIn(target)
    : field.type === 'file'
      ? [...(field as HTMLInputElement).files!]
      : field.type === 'select-multiple'
        ? [...(field as HTMLSelectElement).selectedOptions].map((option) => option.value)
        : field.type === 'range' && rangesOf(field as HTMLInputElement).length > 1
          ? placesOf(field as HTMLInputElement).map(String)
          : null;
  if (many === null) return field.value;
  // Several values go under one name, and without a name there is nowhere for them to go.
  if (name === null || many.length === 0) return null;
  const entries = new FormData();
  for (const one of many) entries.append(name, one);
  return entries;
}

/** What the browser may find wrong with a field, by the name `validity` gives it. */
const FLAWS = ['valueMissing', 'typeMismatch', 'patternMismatch', 'tooShort', 'tooLong', 'rangeUnderflow', 'rangeOverflow', 'stepMismatch', 'badInput'] as const;

/** What is wrong with it: of several boxes, that there is none, and of a text in cells, that some are empty. The browser knows neither. */
const validityOf = (target: FieldTarget, field: NativeField): Partial<ValidityState> =>
  isCells(target) ? flawOfCells(target) : isMany(target) ? { valid: !isMissing(target), valueMissing: isMissing(target) } : field.validity;

/** What the browser says, in its language, of a box that has to be ticked. */
function wordsForNone(): string {
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.required = true;
  return box.validationMessage;
}

/** A limit of the field as it is read, and not as it is written: a day, in the language of the page. */
function limitOf(field: NativeField, name: 'min' | 'max'): string {
  const limit = (field as HTMLInputElement)[name];
  const { type } = field;
  if (!/^(date|month|datetime-local)$/u.test(type)) return limit;
  const month = type === 'month';
  const hour = type === 'datetime-local';
  return new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
    ...(month ? { month: 'long', year: 'numeric' } : { dateStyle: 'long' }),
    // A day is the same wherever it is read, and an hour is the one of the clock of who reads it.
    ...(hour ? { timeStyle: 'short' } : { timeZone: 'UTC' }),
  }).format(new Date(limit));
}

/**
 * What is wrong with the field, or `''`. A disabled one is not validated, whatever its `validity` says.
 *
 * The words are the ones its author wrote on the message, one attribute per flaw
 * (`data-value-missing="Fill in this field."`): they are in the language of the page, and the server
 * has painted them. For a flaw with none, the browser says it in its own language. `%min` and `%max` are
 * the limits of the field.
 */
function wrongWith(target: FieldTarget, message: HTMLElement | null): string {
  const field = fieldIn(target);
  if (field === null || isOff(target, field)) return '';
  const validity = validityOf(target, field);
  if (validity.valid) return '';
  const flaw = FLAWS.find((name) => validity[name]);
  const words = flaw === undefined ? undefined : message?.dataset[flaw];
  return words?.replace(/%(min|max)\b/gu, (_, name: 'min' | 'max') => limitOf(field, name)) || field.validationMessage || wordsForNone();
}

/** Tells the form what the field holds now, and whether it is valid. */
export function report(host: HTMLElement, internals: ElementInternals, target: FieldTarget, message: HTMLElement | null): void {
  if (isCells(target)) startCells(target);
  const field = fieldIn(target);
  internals.setFormValue(sentBy(target, host.getAttribute('name')));
  const validity = field === null ? null : validityOf(target, field);
  if (field === null || isOff(target, field) || validity!.valid) internals.setValidity({});
  else internals.setValidity(validity!, wrongWith(target, message), field);
}

/** The form whose button is being pressed: what the browser checks now, it checks to send it. */
let sending: HTMLFormElement | null = null;
let listening = false;

/** Notes every press of a button that sends a form, wherever it is, and every send repeated. Once for the page. */
function listenToSends(): void {
  if (listening) return;
  listening = true;
  const note = (form: HTMLFormElement | null): void => {
    sending = form;
    // The browser checks the form right after, before the next task.
    setTimeout(() => {
      sending = null;
    });
  };
  // The runtime held the send until every field was up, and sends it again (`@fudic/core`).
  document.addEventListener(
    'fud:send',
    (event) => {
      note(event.target as HTMLFormElement);
    },
    true,
  );
  document.addEventListener(
    'click',
    (event) => {
      const button = event.composedPath().find((el) => /^(submit|image)$/u.test(String((el as Partial<HTMLButtonElement>).type)));
      if (button === undefined) return;
      note((button as HTMLButtonElement).form);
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

/** The field of each host that is followed. */
const fields = new WeakMap<Element, FieldTarget>();

/** The element with the focus, inside whatever component it is. */
function focused(): Element | null {
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
}

/** The form sent last, and where the focus was: what the server says of it is still to come. */
let sent: { readonly form: HTMLFormElement; readonly from: Element | null } | null = null;
let looking = false;

/** Notes that the form was sent. Every field of it hears it, and once is enough. */
export function noteSent(form: HTMLFormElement): void {
  sent = { form, from: focused() };
  lookForWrong();
}

/**
 * Takes the focus to the first field that is marked as wrong, once the form is sent: the page has
 * said what the server answered. If the user has gone somewhere else meanwhile, they stay there.
 *
 * In a task of its own, when every field has been told: the first one told may not be the first.
 */
export function lookForWrong(): void {
  if (sent === null || looking) return;
  looking = true;
  setTimeout(() => {
    looking = false;
    const { form, from } = sent!;
    if (focused() !== from) {
      sent = null;
      return;
    }
    const wrong = [...form.elements].find((el) => (fields.get(el) ?? el).getAttribute('aria-invalid') === 'true');
    if (wrong === undefined) return;
    sent = null;
    (wrong as HTMLElement).focus();
  });
}

/**
 * Keeps telling it, as the user edits the field, and says in `message` what the browser says of it.
 *
 * Late to accuse and quick to forgive, as a field of `@fudic/forms`: nothing while it is written for
 * the first time, what is wrong on leaving it wrong or on sending the form, and then every
 * key counts.
 *
 * When the user sends the form, the bubble of the browser would say the same on top of the message, so
 * it is cancelled, and the focus is taken to the first field that is wrong as the browser would. When
 * it is the code of the page that asks (`checkValidity`, `reportValidity`), the browser answers alone.
 */
export function followField(
  host: HTMLElement,
  internals: ElementInternals,
  field: FieldTarget,
  message: HTMLElement | null,
  page: PageError,
): Cleanup {
  const say = (): void => {
    const wrong = wrongWith(field, message);
    // Two errors at once would be one too many.
    if (wrong !== '') page.answer(field);
    page.tell(field, wrong);
  };
  const input = (): void => {
    report(host, internals, field, message);
    page.answer(field);
    if (page.telling) say();
  };
  const change = (): void => {
    report(host, internals, field, message);
    say();
  };
  // From one radio to another of its group, nobody has left it.
  const leave = (event: Event): void => {
    if (!field.contains((event as FocusEvent).relatedTarget as Node | null)) say();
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
  fields.set(host, field);
  field.addEventListener('input', input);
  field.addEventListener('change', change);
  // Left as it was, there is no change to hear: an empty one that has to be filled in is told too.
  field.addEventListener('focusout', leave);
  host.addEventListener('invalid', invalid);
  report(host, internals, field, message);
  return () => {
    field.removeEventListener('input', input);
    field.removeEventListener('change', change);
    field.removeEventListener('focusout', leave);
    host.removeEventListener('invalid', invalid);
  };
}

/** Back to what the field was written with, as the browser resets one of its own. */
export function resetField(field: FieldTarget): void {
  if (isCells(field)) {
    for (const cell of cellsIn(field)) cell.value = cell.defaultValue;
    return;
  }
  if (field.localName === 'fieldset') {
    for (const radio of radiosIn(field)) radio.checked = radio.defaultChecked;
    // As `bindChoices` says it, and with no list: its component knows the ones it started with.
    field.dispatchEvent(new CustomEvent('fudic:choices'));
    return;
  }
  if (field.localName === 'select') {
    const select = field as HTMLSelectElement;
    const marked = [...select.options].map((option) => option.hasAttribute('selected'));
    // With none marked, a drop-down shows its first option.
    if (!select.multiple) select.selectedIndex = Math.max(0, marked.lastIndexOf(true));
    else for (const [at, option] of [...select.options].entries()) option.selected = marked[at]!;
    return;
  }
  const input = field as HTMLInputElement;
  if (input.type === 'range') for (const range of rangesOf(input)) range.value = range.defaultValue;
  else if (isTicked(input)) input.checked = input.defaultChecked;
  else if (input.type === 'file') {
    input.value = '';
    // As `bindFile` says it: the browser tells nobody that the field is empty.
    input.dispatchEvent(new Event('fudic:files'));
  } else input.value = input.defaultValue;
}
