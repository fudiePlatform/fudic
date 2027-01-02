/**
 * `bindRadioGroup` — the element around a group of radios, with `role="radiogroup"`: they are one
 * value, whatever their number, and they can be written in a loop.
 *
 * It listens to the group and not to each radio, so the ones that come later are heard too, and
 * painted when they come. `aria-invalid` goes on the group, that is what can be wrong.
 */

import { effect } from '@fudic/core';
import type { Control } from '../types.js';
import { ValidateOn } from '../validate-on.js';
import type { Cleanup, ErrorSlot } from './types.js';
import { bindErrors, follow, on, undo, valueToPaint } from './wiring.js';

/** Its radios now. Asked here, and not to the base of a component: a page may have none. */
const radiosIn = (group: HTMLElement): HTMLInputElement[] => [...group.querySelectorAll<HTMLInputElement>('input[type="radio"]')];

export function bindRadioGroup(group: HTMLElement, control: Control<string>, slot: ErrorSlot): Cleanup {
  const options = (): HTMLInputElement[] => radiosIn(group);
  return bindOptions(group, control as Control<unknown>, slot, options, () => options().find((radio) => radio.checked)?.value ?? '');
}

/** The same for any group of options: which they are now, and what it holds. */
export function bindOptions(
  group: HTMLElement,
  control: Control<unknown>,
  slot: ErrorSlot,
  options: () => readonly HTMLInputElement[],
  read: () => unknown,
): Cleanup {
  const paint = (): void => {
    const chosen = [valueToPaint(control)].flat();
    for (const option of options()) {
      const checked = chosen.includes(option.value);
      if (option.checked !== checked) option.checked = checked;
    }
  };
  return bindInside(group, control, slot, paint, read, options().some((option) => option.checked !== option.defaultChecked));
}

/** And for anything that is one value and several inputs: how it is painted, what it holds, and whether somebody was there first. */
export function bindInside(
  group: HTMLElement,
  control: Control<unknown>,
  slot: ErrorSlot,
  paint: () => void,
  read: () => unknown,
  edited: boolean,
): Cleanup {
  // `blur` does not bubble: what is heard on the group is `focusout`, and from one of its inputs to another
  // nobody has left it.
  const leave = (event: Event): void => {
    if (group.contains((event as FocusEvent).relatedTarget as Node | null)) return;
    control.touch();
    if ((control.validateOn() & ValidateOn.Blur) !== 0) void control.validate();
  };
  const later = new MutationObserver(paint);
  later.observe(group, { childList: true, subtree: true });
  return undo([
    ...follow(
      [group],
      control,
      () => {
        control.set(read());
      },
      edited,
    ),
    on(group, 'focusout', leave),
    effect(paint),
    bindErrors([group], control, slot),
    () => later.disconnect(),
  ]);
}
