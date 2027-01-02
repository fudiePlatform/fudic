/**
 * What a `control` binding MEANS on the element it was written on (SDD-34 §4.1–§4.2,
 * decision 109) — and, when that element carries a value, WHICH bind function the emit
 * writes for it.
 *
 * **This is the `switch (el.type)` the prototype ran in the browser, moved to compile time.**
 * `docs/forms/bind.js` discriminated on the live element, which kept all five coercions alive
 * in the bundle of a page that had one text field. Here the discrimination happens once, over
 * the AST, and what reaches the chunk is one call to one module.
 *
 * It lives in `binding/` and not in `emit/` for the same reason `handlerShape` and `crossing`
 * do: the emit and the editor must answer it with the SAME function. A rule only one of the
 * two knows is BUG-23 §2.4 all over again — the semantic pass reports `FUD0592` off this
 * answer and the emit picks the module off it, and the two cannot be allowed to disagree
 * about what `<input type="range">` is.
 *
 * What it deliberately does NOT decide: whether the expression names a real path, and whether
 * the node it names is of the type the element expects. Both are questions about a schema, the
 * schema has types, and TypeScript answers them over the SDD-23 projection (§4.9). The emit
 * checks SHAPES — which element, how many times, inside what.
 */

import { decodeEntities, type Attribute, type AttributeText, type ElementNode } from '../html/index.js';

/**
 * The compile-time marker that makes a component a control-component (decision 111).
 *
 * It never reaches the DOM: an unknown attribute on a `<template>` is inert, so the browser
 * ignores it and the compiler consumes it. What it decides is which class the emitted code
 * extends, whether the shadow root delegates focus, and whether the tag joins the page map's
 * `eager` list — nothing that could be asked of the browser declaratively, because `static
 * formAssociated` is read when the class is DEFINED.
 */
export const FORM_ASSOCIATED_ATTR = 'formassociated';

/**
 * The prop a `control` on a component tag crosses under (decision 112).
 *
 * `ctrl`, and it is a CONVENTION rather than something derived: §3.1's canonical
 * control-component reads `<input control="@ctrl">` inside its own template, so `ctrl` is the
 * name a control-component already declares. Deriving it instead — «whatever the child's own
 * root binding happens to name» — would make the parent's output depend on a detail of the
 * child's template that neither of them writes down.
 *
 * A child that declares no `ctrl` prop receives nothing: the crossing lands by prop NAME, and
 * a name the child did not declare is not a slot in its payload. That is the rule every other
 * prop follows, and it is what keeps the contract the child's.
 */
export const CONTROL_PROP = 'ctrl';

/** Whether a `<template>` element carries the `formassociated` marker. */
export function isFormAssociated(el: ElementNode): boolean {
  return el.attributes.some(
    (a) => typeof a.name === 'string' && a.name.toLowerCase() === FORM_ASSOCIATED_ATTR,
  );
}

/** Whether the marker says `formassociated="submit"`: the component sends its form, and holds no value. */
export function sendsForm(el: ElementNode): boolean {
  const marker = el.attributes.find((a) => typeof a.name === 'string' && a.name.toLowerCase() === FORM_ASSOCIATED_ATTR);
  return marker?.value.length === 1 && marker.value[0]!.type === 'attribute-text' && marker.value[0]!.value === 'submit';
}

/**
 * The bind functions of `@fudic/forms/dom`: six chosen at compile time, one per FORM of
 * element (§3.2), plus `bindByType` for the `<input type="@t">` that has no compile-time
 * shape (decision 109).
 *
 * The seventh is not a hole in the design, it is where the design charges for reuse. A dynamic
 * `type` is what lets ONE component wrap every shape of `<input>` instead of one component per
 * shape, and the module that dispatches is imported by that component's chunk alone: a route
 * that never writes one still carries exactly the bindings it uses.
 */
export type BindFunction =
  | 'bindText'
  /** A day, a month or a day with its time: a `date`, or a `str` with the text of the field. */
  | 'bindDate'
  | 'bindNumber'
  | 'bindCheckbox'
  | 'bindRadio'
  /** An element with `role="radiogroup"`: the one value of the radios in it. */
  | 'bindRadioGroup'
  /** `<input type="range" data-ranges>`: a slider, or with another beside it, the list of the two. */
  | 'bindRanges'
  /** An element marked with `data-choices`: the option chosen of its radios, or the list of its checkboxes. */
  | 'bindChoices'
  /** An element marked with `data-cells`: the text of its inputs, a character in each. */
  | 'bindCells'
  | 'bindSelect'
  | 'bindSelectMultiple'
  /** `<input type="file">`: a `file`, or with `multiple` a `file[]` (SDD-81 §3.7). */
  | 'bindFile'
  | 'bindByType';

/**
 * Why an element carrying `control` cannot be bound — `FUD0592`. `submit`, `reset`, `button` and
 * `image` have no user value to carry. `file` was the second face until SDD-81 gave it a binding.
 */
export type UnsupportedControl = 'no-value';

/**
 * What the element makes of the binding. The four cases of decision 109, plus the rejection
 * that is `FUD0592` — carried as a VALUE rather than thrown, because the emit never throws:
 * it reports, drops that one binding and goes on emitting the file.
 */
export type ControlTarget =
  /** `<form control="@f">` — state, never action (§4.4). */
  | { readonly kind: 'form' }
  /**
   * `input` / `textarea` / `select` — the one bind function of THIS shape of element.
   *
   * `dynamicType` marks the one case where the shape is not the element's but the value of
   * its `type` at bind time: the call then takes a fourth argument, and it has to be REMADE
   * when that value moves. Carried on the target rather than inferred from the name of the
   * function, so the emit asks the classification and never the string.
   */
  | { readonly kind: 'value'; readonly bind: BindFunction; readonly dynamicType?: true }
  /** A component tag: the reference crosses as a prop (decision 112). */
  | { readonly kind: 'component'; readonly tag: string }
  /** Anything else: a group, wherever the author put it. */
  | { readonly kind: 'group' }
  | { readonly kind: 'unsupported'; readonly reason: UnsupportedControl };

/**
 * `<input type="…">` values that carry no user value. Binding one is `FUD0592`: there is
 * nothing to read out of it and nothing to write into it.
 */
const NO_VALUE_TYPES: ReadonlySet<string> = new Set(['submit', 'reset', 'button', 'image']);

/** The types that show a date, that a `date` of a form holds as a `Date`. */
const DATE_TYPES: ReadonlySet<string> = new Set(['date', 'month', 'datetime-local']);

/** The types with a coercion of their own. Everything else an `<input>` can be is text. */
const NUMERIC_TYPES: ReadonlySet<string> = new Set(['number', 'range']);

/**
 * The `type` of an element, as compilation can see it.
 *
 * `undefined` — no `type` attribute at all, which for an `<input>` is `text`.
 * `null` — a `type` that holds an expression, so its value only exists at runtime.
 * a string — the literal, lowercased, because the DOM does not care how it was spelled.
 */
function staticType(el: ElementNode): string | null | undefined {
  const attr = el.attributes.find((a) => typeof a.name === 'string' && a.name.toLowerCase() === 'type');
  if (attr === undefined) return undefined;
  return literalValue(attr)?.toLowerCase() ?? null;
}

/** An attribute's value when every part of it is literal text, `null` when any part is not. */
function literalValue(attr: Attribute): string | null {
  const texts: string[] = [];
  for (const part of attr.value) {
    if (part.type !== 'attribute-text') return null;
    texts.push(decodeEntities((part as AttributeText).value));
  }
  return texts.join('');
}

/** Whether the element says it is a group of radios, one value and not a group of fields. */
function isRadioGroup(el: ElementNode): boolean {
  const role = el.attributes.find((a) => typeof a.name === 'string' && a.name.toLowerCase() === 'role');
  return role !== undefined && literalValue(role) === 'radiogroup';
}

/** Whether the element says that the options in it are one value, one or several. */
function isChoices(el: ElementNode): boolean {
  return el.attributes.some((a) => typeof a.name === 'string' && a.name.toLowerCase() === 'data-choices');
}

/** Whether the element says that the inputs in it are one text, a character in each. */
function isCells(el: ElementNode): boolean {
  return el.attributes.some((a) => typeof a.name === 'string' && a.name.toLowerCase() === 'data-cells');
}

/** Whether a slider says it may have another beside it, the other end of a stretch. */
function isRanges(el: ElementNode): boolean {
  return isRange(el) && el.attributes.some((a) => typeof a.name === 'string' && a.name.toLowerCase() === 'data-ranges');
}

/** Whether the element carries a bare `multiple` — `<select multiple>` binds an array. */
function hasMultiple(el: ElementNode): boolean {
  return el.attributes.some((a) => typeof a.name === 'string' && a.name.toLowerCase() === 'multiple');
}

/**
 * The bind function of an `<input>`, or the reason it has none.
 *
 * **An unlisted `type` is text, and that is HTML's own rule rather than a shortcut.** A browser
 * treats an unknown `type` as `text`, and so do `week`, `time` and `hidden` — all of which have a
 * string `value` and none of which SDD-34 §4.2 enumerates. Falling back
 * to `bindText` is therefore the reading that agrees with the element; the closed list is the
 * REJECTED one, and it is closed on purpose.
 */
function inputBind(type: string | null | undefined): ControlTarget {
  // A `type` the compiler cannot read picks its binding at bind time, and the component that
  // wrote it pays for the dispatch in its own chunk (§4.2). What the closed design keeps out
  // of the bundle is a table nobody asked for; this one is asked for, by name, in one file.
  if (type === null) return { kind: 'value', bind: 'bindByType', dynamicType: true };
  if (type === 'file') return { kind: 'value', bind: 'bindFile' };
  if (type !== undefined && NO_VALUE_TYPES.has(type)) return { kind: 'unsupported', reason: 'no-value' };
  if (type !== undefined && NUMERIC_TYPES.has(type)) return { kind: 'value', bind: 'bindNumber' };
  if (type !== undefined && DATE_TYPES.has(type)) return { kind: 'value', bind: 'bindDate' };
  if (type === 'checkbox') return { kind: 'value', bind: 'bindCheckbox' };
  if (type === 'radio') return { kind: 'value', bind: 'bindRadio' };
  return { kind: 'value', bind: 'bindText' };
}

/** The words of a type that is a list of string literals, `"text" | "email"`; `null` for any other. */
function literalTypes(declared: string | undefined): readonly string[] | null {
  if (declared === undefined || !/^\s*\|?\s*(?:"[\w-]*"|'[\w-]*')(?:\s*\|\s*(?:"[\w-]*"|'[\w-]*'))*\s*$/u.test(declared)) return null;
  return declared.match(/[\w-]+/gu);
}

/**
 * The target of an `<input>` whose `type` is a prop, read off the TYPE of the prop: a list of
 * literals that all bind the same way has one binding, and the component does not download the
 * others. `declared` is the source of that type, `"text" | "email"`; anything else is `null`, and
 * the choice stays for the browser.
 */
export function targetOfTypes(declared: string | undefined): ControlTarget | null {
  const targets = (literalTypes(declared) ?? []).map((type) => inputBind(type));
  const [first] = targets;
  if (first?.kind !== 'value') return null;
  if (targets.every((one) => one.kind === 'value' && one.bind === first.bind)) return first;
  // A date over a `str` is its text, so the binding of a date is good for a text too.
  const dated = targets.every((one) => one.kind === 'value' && (one.bind === 'bindText' || one.bind === 'bindDate'));
  return dated ? { kind: 'value', bind: 'bindDate' } : null;
}

/**
 * Classify one `control` binding by the element it sits on (decision 109).
 *
 * `isComponent` is injected rather than looked up: who is a declared component tag is graph
 * knowledge (decision 41), and this module holds no graph. The semantic pass answers it off
 * the registry and the emit off the resolved graph — the same question, from the two places
 * that can see it.
 */
export function controlTarget(el: ElementNode, isComponent: boolean): ControlTarget {
  // A component tag wins over everything, INCLUDING a name that happens to look native: what
  // decides is the declaration, not the spelling.
  if (isComponent) return { kind: 'component', tag: el.name };
  switch (el.name.toLowerCase()) {
    case 'form':
      return { kind: 'form' };
    case 'input':
      return isRanges(el) ? { kind: 'value', bind: 'bindRanges' } : inputBind(staticType(el));
    case 'textarea':
      return { kind: 'value', bind: 'bindText' };
    case 'select':
      return { kind: 'value', bind: hasMultiple(el) ? 'bindSelectMultiple' : 'bindSelect' };
    default:
      if (isCells(el)) return { kind: 'value', bind: 'bindCells' };
      if (isChoices(el)) return { kind: 'value', bind: 'bindChoices' };
      if (isRadioGroup(el)) return { kind: 'value', bind: 'bindRadioGroup' };
      // A `<fieldset>`, a `<div>`, a `<section>` — whatever the author chose. What the binding
      // adds is grouping of errors; where it lands is layout (§4.1).
      return { kind: 'group' };
  }
}

/** Whether this element is a slider. */
export function isRange(el: ElementNode): boolean {
  return el.name.toLowerCase() === 'input' && staticType(el) === 'range';
}

/** Whether this element is a radio input — the one shape decision 110 lets share a node. */
export function isRadio(el: ElementNode): boolean {
  return el.name.toLowerCase() === 'input' && staticType(el) === 'radio';
}

/**
 * What `$value` reads off a control and the type it has (SDD-80 §3.5, decision 178): the same
 * readers `control=` binds with, so an empty `number` is `null` in both places. `read` writes
 * the expression over the element `el` — `$event.currentTarget`, or the marked element the
 * delegated listener found.
 */
export interface ValueReader {
  readonly kind: 'value';
  /** Its TypeScript type, as the projection writes it. */
  readonly type: string;
  /** What it reads, for the editor: `checked of the checkbox`. */
  readonly what: string;
  read(el: string): string;
}

/** The value of an element: a reader, none (`FUD1462`), or a `type` only known at runtime (`FUD1463`). */
export type ValueOf = ValueReader | { readonly kind: 'none' } | { readonly kind: 'dynamic' };

const reader = (type: string, what: string, read: (el: string) => string): ValueReader => ({ kind: 'value', type, what, read });

const TEXT = reader('string', 'value of the field', (el) => `${el}.value`);

const INPUT_VALUES: ReadonlyMap<string, ValueReader> = new Map([
  ['checkbox', reader('boolean', 'checked of the checkbox', (el) => `${el}.checked`)],
  ['radio', reader('string', 'value of the radio', (el) => `${el}.value`)],
  ['number', reader('number | null', 'value of the number, null when empty', (el) => `(${el}.value === '' ? null : Number(${el}.value))`)],
  ['range', reader('number', 'value of the range', (el) => `Number(${el}.value)`)],
]);

/**
 * `<input type="file">` (decision 182, amending 178): the file chosen, or `null`; with `multiple`,
 * the list. The same shapes `bindFile` writes into a `file` and a `file[]`.
 */
const ONE_FILE = reader('File | null', 'file chosen, null when none', (el) => `(${el}.files?.[0] ?? null)`);
const FILES = reader('readonly File[]', 'files chosen', (el) => `Array.from(${el}.files ?? [])`);

/** The value of a component tag, by tag: `undefined` when it is not one with a field of its own. */
export type ComponentValue = (tag: string) => ValueOf | undefined;

/**
 * The value of an `<input>` whose `type` is a prop, read off the TYPE of the prop as
 * `targetOfTypes` does: a list of literals that all read the same has one value, and any other
 * type is only known at runtime.
 */
export function valueOfTypes(declared: string | undefined): ValueOf {
  const types = literalTypes(declared);
  const found = (types ?? []).map((type) => (NO_VALUE_TYPES.has(type) || type === 'file' ? undefined : (INPUT_VALUES.get(type) ?? TEXT)));
  const [first] = found;
  return first !== undefined && found.every((one) => one?.type === first.type) ? first : { kind: 'dynamic' };
}

/** What `$value` is on `el`: the element that fires the event, or the marked one that serves it. */
export function valueOf(el: ElementNode): ValueOf {
  switch (el.name.toLowerCase()) {
    case 'input': {
      const type = staticType(el);
      if (type === null) return { kind: 'dynamic' };
      if (type !== undefined && NO_VALUE_TYPES.has(type)) return { kind: 'none' };
      if (type === 'file') return hasMultiple(el) ? FILES : ONE_FILE;
      return (type === undefined ? undefined : INPUT_VALUES.get(type)) ?? TEXT;
    }
    case 'textarea':
      return TEXT;
    case 'select':
      return hasMultiple(el)
        ? reader('string[]', 'values of the selected options', (e) => `Array.from(${e}.selectedOptions, ($o) => $o.value)`)
        : reader('string', 'value of the select', (e) => `${e}.value`);
    default:
      return isCells(el) ? TEXT : { kind: 'none' };
  }
}
