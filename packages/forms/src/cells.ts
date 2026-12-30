/**
 * A text written one character in each `<input>`, as the code of a message: `<fieldset data-cells>`. The
 * inputs in it are one field, and what it holds is all of them together.
 *
 * `data-cells` is the text it starts with, when there is no control: `<fieldset data-cells="4711">`. It
 * says with `data-required` that it has to be filled in; half written, it is too short.
 */

export const isCells = (target: Element): boolean => target.hasAttribute('data-cells');

export const cellsIn = (group: Element): HTMLInputElement[] => [...group.querySelectorAll('input')];

/** What is written in them. */
export const textIn = (group: Element): string =>
  cellsIn(group)
    .map((cell) => cell.value)
    .join('');

/** Its own text is the one it starts with, a character in each, and the one a reset goes back to. */
export function startCells(group: Element): void {
  const characters = [...group.getAttribute('data-cells')!];
  cellsIn(group).forEach((cell, at) => {
    const own = characters[at] ?? '';
    if (cell.defaultValue !== own) cell.defaultValue = own;
  });
}

/** Writes `text` in them, a character in each. */
export function writeCells(group: Element, text: string): void {
  const characters = [...text];
  cellsIn(group).forEach((cell, at) => {
    cell.value = characters[at] ?? '';
  });
}

/** What is wrong with them, which the browser does not know. */
export function flawOfCells(group: Element): Partial<ValidityState> {
  const cells = cellsIn(group);
  const empty = cells.filter((cell) => cell.value === '').length;
  const valueMissing = empty === cells.length && group.hasAttribute('data-required');
  const tooShort = empty > 0 && empty < cells.length;
  return { valid: !valueMissing && !tooShort, valueMissing, tooShort };
}
