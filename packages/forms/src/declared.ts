/**
 * What the server writes in the field of a control: the value its declaration gives it.
 *
 * Not the one it holds. On the server a form of a module is one for every request, so a value
 * somebody wrote in it is somebody's; what the declaration says is the same for all of them. A form
 * the page filled is a copy of its own, and starts with what it was filled with (`fillForm`).
 */

import { internalsOf } from './internals.js';
import type { AnyNode } from './types.js';

/** The declared value, or `undefined` for an empty one and for a field nobody gave a control. */
export function declaredOf(node: unknown): unknown {
  const value = node == null ? undefined : internalsOf(node as AnyNode)?.declared;
  return value === '' || value === null ? undefined : value;
}
