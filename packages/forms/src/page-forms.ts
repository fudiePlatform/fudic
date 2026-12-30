/**
 * The forms of one page while the server paints it.
 *
 * A form is one per module, and a server has one module for every request: a value written in it
 * would be read by the next visitor. So a page that fills a form gets a copy of its own, which
 * lives as long as what it is written into, `page`, and everything the page paints asks for it by
 * the form's name, which is one per project.
 */

import { fieldsOf, holdsFiles, isGroup, startWith } from './fill.js';
import { internalsOf } from './internals.js';
import { toKeyed } from './positional.js';
import type { AnyForm, AnyNode, Schema } from './types.js';

/**
 * Starts `form` with `value`. A field it does not bring is empty: what the server has of it is
 * nothing. With `partial`, as in `$patch`, it keeps the one it had. A key the form has no field
 * for says nothing here: a person has an `id`, and its form does not.
 */
function startForm(form: AnyForm, value: unknown, partial: boolean): void {
  const from = (Array.isArray(value) ? toKeyed(form.$schema as Schema, value) : value) as Readonly<Record<string, unknown>>;
  for (const [name, node, type] of fieldsOf(form)) {
    const own = from[name];
    if (partial && own === undefined) continue;
    if (isGroup(node)) startForm(node, own ?? {}, partial);
    else if (!holdsFiles(type)) startWith(node, type, own);
  }
}

const pages = new WeakMap<object, Map<string, AnyForm>>();

/** Who wants to know of each form a page fills: the shared one, by its name. */
let told: ((name: string, form: AnyForm) => void) | undefined;

/** For `@fudic/testing`, where the server and the browser are one process and share the form. */
export function onFilled(listener: (name: string, form: AnyForm) => void): void {
  told = listener;
}

/** `form` as it was declared, whatever a page started it with. */
export function asDeclared<F extends AnyForm>(form: F): F {
  startForm(form, (internalsOf(form as unknown as AnyNode).clone() as unknown as AnyForm).$value(), false);
  form.$reset();
  return form;
}

/** The form `name` as this page has it: its copy when it was filled, `form` when it was not. */
export function formIn<F>(page: object, name: string, form: F): F {
  return (pages.get(page)?.get(name) as F | undefined) ?? form;
}

/** The form `name` of this page, filled with `value`; with none, as it was. */
export function fillForm<F extends AnyNode>(page: object, name: string, form: F, value: unknown, partial = false): F {
  if (value === undefined || value === null) return formIn(page, name, form);
  told?.(name, form as unknown as AnyForm);
  let forms = pages.get(page);
  if (forms === undefined) pages.set(page, (forms = new Map()));
  let copy = forms.get(name);
  if (copy === undefined) forms.set(name, (copy = internalsOf(form).clone() as unknown as AnyForm));
  startForm(copy, value, partial);
  return copy as unknown as F;
}

/**
 * What the forms of this page start with, for the browser: each by its name, its fields in order
 * and without theirs. `secrets` are the fields of a password, by path: what is not painted does
 * not travel either. `null` when the page filled none.
 */
export function filledForms(page: object, secrets: readonly string[] = []): Readonly<Record<string, unknown>> | null {
  const forms = pages.get(page);
  if (forms === undefined) return null;
  const row = (form: AnyForm, path: string): unknown[] =>
    [...fieldsOf(form)].map(([name, node, type]) => {
      const at = `${path}.${name}`;
      if (isGroup(node)) return row(node, at);
      return holdsFiles(type) || secrets.includes(at) ? null : wired(internalsOf(node).read());
    });
  return Object.fromEntries([...forms].map(([name, form]) => [name, row(form, name)]));
}

/** An instant travels as its milliseconds: JSON has no date. */
function wired(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(wired);
  return value instanceof Date ? value.getTime() : value;
}
