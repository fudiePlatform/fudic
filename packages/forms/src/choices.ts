/**
 * The options of a group that is one field, `<fieldset data-choices>`: radios, and it holds the one that
 * is chosen, or checkboxes, and it holds the list of them.
 *
 * `required` in a checkbox is that one, and no other. What a group asks for is at least one, and it says
 * it with `data-required`.
 */

export const choicesIn = (group: Element): HTMLInputElement[] => [
  ...group.querySelectorAll<HTMLInputElement>('input[type="radio"], input[type="checkbox"]'),
];

/** Whether it is a group where several can be chosen. */
export const isMany = (target: Element): boolean => target.hasAttribute('data-choices') && choicesIn(target)[0]?.type === 'checkbox';

/** What is chosen, in the order it is shown. */
export const chosenIn = (group: Element): string[] => choicesIn(group).flatMap((one) => (one.checked ? [one.value] : []));

/** Whether it asks for one and there is none. */
export const isMissing = (group: Element): boolean => group.hasAttribute('data-required') && chosenIn(group).length === 0;

/**
 * No more than `data-most`: with all of them chosen, the rest are out of use until one is left. Where
 * they are is asked to `chosen`, because its control may be ahead of what is painted.
 */
export function keepMost(group: Element, chosen: readonly string[]): void {
  const full = chosen.length >= Number(group.getAttribute('data-most') ?? Infinity);
  for (const one of choicesIn(group)) {
    const off = full && !chosen.includes(one.value);
    // One its author has put out of use is not ours to put back.
    if (off && !one.disabled) {
      one.disabled = true;
      one.dataset['full'] = '';
    } else if (!off && one.dataset['full'] !== undefined) {
      one.disabled = false;
      delete one.dataset['full'];
    }
  }
}
