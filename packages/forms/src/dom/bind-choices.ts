/**
 * `bindChoices` — the element around the options of a field, marked with `data-choices`: with radios it is
 * the one that is chosen, as in `bindRadioGroup`, and with checkboxes, the list of them, `["wifi"]`.
 *
 * Each value of the control is told with `fudic:choices`, that stays in the group and has the list of what
 * is chosen in its `detail`, for a component that shows it somewhere else: `@fudic:choices=@show`.
 */

import { effect, untrack } from '@fudic/core';
import { choicesIn, chosenIn, isMany } from '../choices.js';
import type { Control } from '../types.js';
import { bindOptions } from './bind-radio-group.js';
import type { Cleanup, ErrorSlot } from './types.js';
import { undo, valueToPaint } from './wiring.js';

export function bindChoices(group: HTMLElement, control: Control<string> | Control<readonly string[]>, slot: ErrorSlot): Cleanup {
  return undo([
    bindOptions(
      group,
      control as Control<unknown>,
      slot,
      () => choicesIn(group),
      () => (isMany(group) ? chosenIn(group) : (chosenIn(group)[0] ?? '')),
    ),
    effect(() => {
      const detail = [valueToPaint(control as Control<string | readonly string[]>)].flat().filter((one) => one !== '');
      untrack(() => group.dispatchEvent(new CustomEvent('fudic:choices', { detail })));
    }),
  ]);
}
