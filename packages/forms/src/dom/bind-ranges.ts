/**
 * `bindRanges` — `<input type="range" data-ranges>`: a slider that may have another beside it, the other
 * end of a stretch. Alone it is a number, as in `bindNumber`; with the other, the list of the two,
 * `[20, 80]`.
 *
 * A slider is always somewhere: when the form does not say where, with an empty list or with `null`, they
 * stay where their author has put them, and that is what the form holds. What is seen is what is sent.
 *
 * What the user does in the other end, the component says it in this one.
 */

import { effect } from '@fudic/core';
import { placesOf, rangesOf } from '../ranges.js';
import type { Control } from '../types.js';
import type { Cleanup, ErrorSlot } from './types.js';
import { bindErrors, follow, undo, valueToPaint } from './wiring.js';

export function bindRanges(el: HTMLInputElement, control: Control<number | null> | Control<readonly number[]>, slot: ErrorSlot): Cleanup {
  const node = control as Control<unknown>;
  const read = (): void => {
    const places = placesOf(el);
    node.set(places.length > 1 ? places : places[0]);
  };
  return undo([
    ...follow([el], node, read, rangesOf(el).some((range) => range.value !== range.defaultValue)),
    effect(() => {
      const given = [valueToPaint(node)].flat();
      for (const [i, range] of rangesOf(el).entries()) {
        const text = String(given[i] ?? range.defaultValue);
        if (range.value !== text) range.value = text;
      }
      if ((given[0] ?? null) === null) read();
    }),
    bindErrors([el], node, slot),
  ]);
}
