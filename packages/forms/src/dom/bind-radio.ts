/**
 * `bindRadio` — a radio GROUP: N elements expressing one value (SDD-34 §4.2, decision 110).
 *
 * It is the one binding that takes a list, and the reason is the element and not the compiler:
 * a radio group is how HTML writes a single choice, so several `control` on the same form node
 * are legitimate here and nowhere else. The emit gathers them at compile time and writes ONE
 * call with the list — there is no scan of the DOM for a shared `name`.
 *
 * Written in a loop they are one element for the compiler, and each radio comes here alone. What the
 * others of its group say still counts: one that is off does not mean that nothing is chosen.
 *
 * The state is shared: `aria-invalid` goes on every radio of the group, because each of them
 * carries the state of the one value they express.
 */

import { effect } from '@fudic/core';
import type { Control } from '../types.js';
import type { Cleanup, ErrorSlot } from './types.js';
import { bindErrors, follow, undo, valueToPaint } from './wiring.js';

/** The radio chosen among `els`, or in the rest of their group: the same name in the same tree. */
function chosenOf(els: readonly HTMLInputElement[]): HTMLInputElement | undefined {
  const chosen = els.find((el) => el.checked);
  const [{ name }] = els as readonly [HTMLInputElement];
  if (chosen !== undefined || name === '') return chosen;
  const rest = (els[0]!.getRootNode() as ParentNode).querySelectorAll<HTMLInputElement>('input[type="radio"]');
  return [...rest].find((el) => el.name === name && el.checked);
}

export function bindRadio(
  els: readonly HTMLInputElement[],
  control: Control<string>,
  slot: ErrorSlot,
): Cleanup {
  const offs: Cleanup[] = follow(
    els,
    control,
    () => {
      // The checked one, or the empty string: a group with nothing chosen holds no value, and
      // that is what a `required` on it is for.
      control.set(chosenOf(els)?.value ?? '');
    },
    els.some((el) => el.checked !== el.defaultChecked),
  );
  offs.push(
    effect(() => {
      const value = valueToPaint(control);
      for (const el of els) {
        const checked = el.value === value;
        if (el.checked !== checked) el.checked = checked;
      }
    }),
  );
  offs.push(bindErrors(els, control, slot));
  return undo(offs);
}
