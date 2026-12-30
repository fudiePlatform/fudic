/**
 * What the server writes in the field of a control: the value its declaration gives it.
 *
 * Not the one it holds. On the server a form of a module is one for every request, so a value
 * somebody wrote in it is somebody's; what the declaration says is the same for all of them. A form
 * the page filled is a copy of its own, and starts with what it was filled with (`fillForm`).
 */

import { internalsOf } from './internals.js';
import { amount } from './ranges.js';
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

/**
 * What the server writes in the element that shows a field somewhere else of its component, as the browser
 * will: with `data-count`, how much of its limit is used, and with `data-shown`, where its sliders are.
 * `undefined` when there is nothing to say, and then what its author wrote stays.
 */
export function shownOf(node: unknown, mark: 'data-count' | 'data-shown', given: unknown): string | undefined {
  if (node == null) return undefined;
  const value = declaredOf(node);
  if (mark === 'data-count') return `${String(value ?? '').length} / ${String(given)}`;
  const all = [value ?? []].flat();
  return all.length === 0 ? undefined : all.map((one) => amount(one, typeof given === 'string' ? given : '')).join(' – ');
}
