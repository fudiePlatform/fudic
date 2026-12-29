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
  const paint = (): void => {
    const value = valueToPaint(control);
    for (const radio of radiosIn(group)) {
      const checked = radio.value === value;
      if (radio.checked !== checked) radio.checked = checked;
    }
  };
  // `blur` does not bubble: what is heard on the group is `focusout`, and from one radio to another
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
        control.set(radiosIn(group).find((radio) => radio.checked)?.value ?? '');
      },
      radiosIn(group).some((radio) => radio.checked !== radio.defaultChecked),
    ),
    on(group, 'focusout', leave),
    effect(paint),
    bindErrors([group], control, slot),
    () => later.disconnect(),
  ]);
}
