/**
 * `bindDate` — `<input type="date">`, `month` and `datetime-local`, over a `date` or over a `str`.
 *
 * A `date` holds an instant, and an empty field, `null`. A day has no hour, so it is midnight in UTC,
 * as the browser reads it (`valueAsDate`): it is the same day wherever it is read. One with its time is
 * the time of the clock of whoever writes it. A `str` holds the text of the field as it is.
 */

import { effect } from '@fudic/core';
import type { Control, TypedControl } from '../types.js';
import type { Cleanup, ErrorSlot } from './types.js';
import { bindErrors, follow, undo, valueToPaint } from './wiring.js';

/** The instant the field says, or `null` when it is empty or half written. */
const read = (el: HTMLInputElement): Date | null => (el.value === '' ? null : new Date(el.value));

/** What the field shows for an instant. */
function textOf(value: Date | null, type: string): string {
  if (value === null || Number.isNaN(value.getTime())) return '';
  const local = type === 'datetime-local';
  const [day, time] = new Date(value.getTime() - (local ? value.getTimezoneOffset() * 60_000 : 0)).toISOString().split('T') as [string, string];
  // Past the year 9999 it is written with a sign, that no field reads.
  const plain = day.replace(/^\+0*/u, '');
  if (type === 'month') return plain.slice(0, -3);
  return local ? `${plain}T${time.slice(0, 8).replace(/:00$/u, '')}` : plain;
}

/**
 * The type is read from the attribute: a browser with no picker for a month says it is a text, and it is
 * still a month.
 */
export function bindDate(el: HTMLInputElement, control: Control<string> | Control<Date | null>, slot: ErrorSlot): Cleanup {
  const node = control as Control<unknown>;
  const dates = (control as Partial<TypedControl<unknown>>).type === 'date';
  const paint = (): void => {
    const value = valueToPaint(node);
    // The same instant is left as its user has written it.
    if (dates && read(el)?.getTime() === (value as Date | null)?.getTime()) return;
    const text = dates ? textOf(value as Date | null, el.getAttribute('type')!.toLowerCase()) : (value as string);
    if (el.value !== text) el.value = text;
  };
  return undo([
    ...follow([el], node, () => node.set(dates ? read(el) : el.value), el.value !== el.defaultValue),
    effect(paint),
    bindErrors([el], node, slot),
  ]);
}
