/**
 * A form in the browser, as the page that arrived has it: with the values the server filled it
 * with, which `fud-forms` carries, or as it is declared when there are none.
 *
 * It is asked where the form is made, before anything binds it: whichever component comes up
 * first finds the same values its fields were painted with.
 */

import { fieldsOf, isGroup, startWith } from '../fill.js';
import type { AnyForm, TypeTag } from '../types.js';

/** The block of the page: each form by its name, its fields in the order they are declared. */
const BLOCK = 'fud-forms';

export function started<F extends object>(name: string, form: F): F {
  const text = globalThis.document?.getElementById(BLOCK)?.textContent;
  const row = text ? (JSON.parse(text) as Readonly<Record<string, readonly unknown[]>>)[name] : undefined;
  if (row !== undefined) fill(form as unknown as AnyForm, row);
  return form;
}

function fill(form: AnyForm, row: readonly unknown[]): void {
  let i = 0;
  for (const [, node, type] of fieldsOf(form)) {
    const value = row[i++];
    if (isGroup(node)) fill(node, value as readonly unknown[]);
    else startWith(node, type, unwired(value, type === 'arr' ? (node as { readonly of?: TypeTag }).of : type));
  }
}

/** An instant travels as its milliseconds. */
function unwired(value: unknown, type: TypeTag | undefined): unknown {
  if (type !== 'date' || value === null) return value;
  return Array.isArray(value) ? value.map((v) => unwired(v, type)) : new Date(value as number);
}
