/** `bindCells` — the element around the inputs of a text written one character in each, marked with `data-cells`. */

import { cellsIn, textIn, writeCells } from '../cells.js';
import type { Control } from '../types.js';
import { bindInside } from './bind-radio-group.js';
import type { Cleanup, ErrorSlot } from './types.js';
import { valueToPaint } from './wiring.js';

export function bindCells(group: HTMLElement, control: Control<string>, slot: ErrorSlot): Cleanup {
  return bindInside(
    group,
    control as Control<unknown>,
    slot,
    () => {
      const text = String(valueToPaint(control));
      // One taken out of the middle leaves its place empty: writing the rest again would move them.
      if (textIn(group) !== text) writeCells(group, text);
    },
    () => textIn(group),
    cellsIn(group).some((cell) => cell.value !== cell.defaultValue),
  );
}
