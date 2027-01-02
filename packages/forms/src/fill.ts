/**
 * The values a form starts with on a page, instead of the ones its declaration gives it: what
 * `load` returned for it, or what the page gave it with `$set` in its `@code`.
 *
 * From there it is as if it had been declared so: nothing is touched nor edited, a reset comes
 * back to them, and the server paints them. A file never starts with one: no `<input>` takes it.
 */

import { internalsOf } from './internals.js';
import type { AnyForm, AnyNode, TypeTag } from './types.js';

/** Each field of a form, in the order it is declared, with its type; a group is a form. */
export function* fieldsOf(form: AnyForm): Generator<readonly [name: string, node: AnyNode, type: TypeTag | undefined]> {
  for (const name of Object.keys(form.$schema)) {
    const node = (form as unknown as Readonly<Record<string, AnyNode & { readonly type?: TypeTag }>>)[name]!;
    yield [name, node, node.type];
  }
}

/** Whether a node is a group. */
export const isGroup = (node: AnyNode): node is AnyNode & AnyForm => '$schema' in node;

/** Whether a control holds files. */
export const holdsFiles = (type: TypeTag | undefined): boolean => type === 'file' || type === 'file[]';

/** What a control with nothing in it holds. */
function emptyOf(type: TypeTag | undefined): unknown {
  if (type === 'str') return '';
  if (type === 'bool') return false;
  return type === 'arr' ? [] : null;
}

/** Starts a control with `value`; with none, empty. */
export function startWith(node: AnyNode, type: TypeTag | undefined, value: unknown): void {
  internalsOf(node).start!(value ?? emptyOf(type));
}
