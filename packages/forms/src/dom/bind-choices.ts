/**
 * `bindChoices` — the element around the options of a field, marked with `data-choices`: with radios it is
 * the one that is chosen, as in `bindRadioGroup`, and with checkboxes, the list of them, `["wifi"]`.
 */

import { choicesIn, chosenIn, isMany } from '../choices.js';
import type { Control } from '../types.js';
import { bindOptions } from './bind-radio-group.js';
import type { Cleanup, ErrorSlot } from './types.js';

export function bindChoices(group: HTMLElement, control: Control<string> | Control<readonly string[]>, slot: ErrorSlot): Cleanup {
  return bindOptions(
    group,
    control as Control<unknown>,
    slot,
    () => choicesIn(group),
    () => (isMany(group) ? chosenIn(group) : (chosenIn(group)[0] ?? '')),
  );
}
