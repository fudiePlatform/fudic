/**
 * @vitest-environment happy-dom
 *
 * A text written one character in each input: `<fieldset data-cells>`.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { control, form } from '../../src/contract/index.js';
import { flawOfCells, startCells, textIn } from '../../src/cells.js';
import { bindCells } from '../../src/dom/index.js';
import { fieldIn } from '../../src/field.js';

beforeEach(() => {
  document.body.innerHTML = '';
});

function group(attributes = ''): { el: HTMLElement; cells: HTMLInputElement[]; write: (at: number, text: string) => void } {
  document.body.innerHTML = `<fieldset data-cells ${attributes}><input><input><input></fieldset>`;
  const el = document.querySelector('fieldset')!;
  const cells = [...el.querySelectorAll('input')];
  return {
    el,
    cells,
    write: (at, text) => {
      cells[at]!.value = text;
      cells[at]!.dispatchEvent(new Event('input', { bubbles: true }));
    },
  };
}

describe('bindCells', () => {
  it('is all of them together, and each shows its own', () => {
    const { el, cells, write } = group();
    const { it: node } = form({ it: control('47') });
    const off = bindCells(el, node, null);
    expect(cells.map((cell) => cell.value)).toEqual(['4', '7', '']);
    write(2, '1');
    expect(node()).toBe('471');
    // The one taken out of the middle leaves its place empty.
    write(1, '');
    expect(node()).toBe('41');
    expect(cells.map((cell) => cell.value)).toEqual(['4', '', '1']);
    node.set('');
    expect(textIn(el)).toBe('');
    off();
  });

  it('takes what was written before it came', () => {
    const { el, cells } = group();
    cells[0]!.value = '9';
    const { it: node } = form({ it: control('') });
    bindCells(el, node, null)();
    expect(node()).toBe('9');
  });

  it('is touched on leaving it, and not from one to the next', () => {
    const { el, cells } = group();
    const { it: node } = form({ it: control('') });
    const off = bindCells(el, node, null);
    cells[0]!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: cells[1]! }));
    expect(node.touched()).toBe(false);
    cells[1]!.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(node.touched()).toBe(true);
    off();
  });
});

describe('flawOfCells', () => {
  it('is missing when it is asked for and empty, and too short when it is half written', () => {
    const { el, cells } = group();
    expect(flawOfCells(el).valid).toBe(true);
    el.setAttribute('data-required', '');
    expect(flawOfCells(el)).toEqual({ valid: false, valueMissing: true, tooShort: false });
    cells[0]!.value = '1';
    expect(flawOfCells(el)).toEqual({ valid: false, valueMissing: false, tooShort: true });
    for (const cell of cells) cell.value = '1';
    expect(flawOfCells(el).valid).toBe(true);
  });
});

describe('startCells', () => {
  it('puts a character in each, and leaves empty the ones there are none for', () => {
    const { el, cells } = group();
    cells[2]!.defaultValue = '9';
    el.setAttribute('data-cells', '47');
    startCells(el);
    expect(cells.map((cell) => cell.defaultValue)).toEqual(['4', '7', '']);
  });
});

describe('the field that speaks for them', () => {
  it('is the first that is empty, the last when none is, and none when there are no inputs', () => {
    const { el, cells } = group();
    const target = el as HTMLFieldSetElement;
    cells[0]!.value = '4';
    expect(fieldIn(target)).toBe(cells[1]);
    cells[1]!.value = '7';
    cells[2]!.value = '1';
    expect(fieldIn(target)).toBe(cells[2]);
    target.replaceChildren();
    expect(fieldIn(target)).toBeNull();
  });
});
