/**
 * `bindNumber` — `<input type="number">` and `<input type="range">` (SDD-34 §4.2).
 *
 * **The empty field is `null`, not `NaN` and not `0`.** An `<input type="number">` whose value
 * is `''` is a field the user has not filled, and that is a different fact from a field
 * holding zero: `Number('')` is `0`, which would make an untouched price look like a free
 * product, and `NaN` would make every comparison in a validator false. `null` is the same
 * empty SDD-33's numeric factories declare (`TypedControl<number | null>`), so the model and
 * the element agree on what nothing means.
 *
 * With `data-least` there is no nothing: the field is not written, only taken up and down, and it holds
 * that number when the form brings none. What is seen is what is sent.
 */

import { effect } from '@fudic/core';
import type { Control } from '../types.js';
import type { Cleanup, ErrorSlot } from './types.js';
import { bindErrors, follow, undo, valueToPaint } from './wiring.js';

export function bindNumber(
  el: HTMLInputElement,
  control: Control<number | null>,
  slot: ErrorSlot,
): Cleanup {
  return undo([
    ...follow(
      [el],
      control,
      () => {
        control.set(el.value === '' ? null : Number(el.value));
      },
      el.value !== el.defaultValue,
    ),
    effect(() => {
      const value = valueToPaint(control);
      // Back through the same door it came: `null` is the empty string, which is what an
      // `<input type="number">` shows for «nothing».
      const least = el.dataset['least'];
      const text = value === null ? (least ?? '') : String(value);
      if (el.value !== text) el.value = text;
      if (value === null && least !== undefined) control.set(Number(least));
    }),
    bindErrors([el], control, slot),
  ]);
}
