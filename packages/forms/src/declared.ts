/**
 * What the server writes in the field of a control: the value its declaration gives it.
 *
 * Not the one it holds. On the server a form of a module is one for every request, so a value
 * somebody wrote in it is somebody's; what the declaration says is the same for all of them.
 */

import { internalsOf } from './internals.js';
import type { AnyNode } from './types.js';

/**
 * The declared value, or `undefined` for an empty one and for a field nobody gave a control. `type` is
 * the one of an `<input>` that shows a date, and a date is said as it shows it. Not with its time: that
 * is the clock of who reads the page, that the server does not know, and the browser writes it.
 */
export function declaredOf(node: unknown, type?: string): unknown {
  const value = node == null ? undefined : internalsOf(node as AnyNode)?.declared;
  if (value instanceof Date) return type === 'date' || type === 'month' ? value.toISOString().slice(0, type === 'month' ? 7 : 10) : undefined;
  return value === '' || value === null ? undefined : value;
}
