/**
 * @vitest-environment happy-dom
 *
 * The slider of a form, alone or with the other end of a stretch beside it.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { control, form } from '../../src/contract/index.js';
import { bindRanges } from '../../src/dom/index.js';
import { keepOrder } from '../../src/ranges.js';

beforeEach(() => {
  document.body.innerHTML = '';
});

function sliders(other: string): HTMLInputElement[] {
  document.body.innerHTML = `<div><input type="range" data-ranges value="20"><input type="range" value="80" ${other}></div>`;
  return [...document.querySelectorAll('input')];
}

const slide = (el: HTMLInputElement, value: string): void => {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};

describe('bindRanges', () => {
  it('alone, it is a number', () => {
    const [low] = sliders('hidden') as [HTMLInputElement];
    const { at } = form({ at: control<number | null>(30) });
    const off = bindRanges(low, at, null);
    expect(low.value).toBe('30');
    slide(low, '45');
    expect(at()).toBe(45);
    at.set(null);
    expect([low.value, at()]).toEqual(['20', 20]);
    off();
    slide(low, '50');
    expect(at()).toBe(20);
  });

  it('with the other end, it is the list of the two, and an empty one is where they are', () => {
    const [low, high] = sliders('') as [HTMLInputElement, HTMLInputElement];
    const { at } = form({ at: control<readonly number[]>([]) });
    const off = bindRanges(low, at, null);
    expect([low.value, high.value]).toEqual(['20', '80']);
    expect(at()).toEqual([20, 80]);
    slide(low, '30');
    expect(at()).toEqual([30, 80]);
    at.set([1, 2]);
    expect([low.value, high.value]).toEqual(['1', '2']);
    off();
  });

  it('keeps what the user did in any of them before it came', () => {
    const [low, high] = sliders('') as [HTMLInputElement, HTMLInputElement];
    high.value = '60';
    const { at } = form({ at: control<readonly number[]>([1, 2]) });
    bindRanges(low, at, null)();
    expect(at()).toEqual([20, 60]);
  });
});

describe('keepOrder', () => {
  it('stops at the other the one that moved, or the first when nobody says which', () => {
    const [low, high] = sliders('') as [HTMLInputElement, HTMLInputElement];
    const both = (): string[] => [low.value, high.value];
    keepOrder(low);
    expect(both()).toEqual(['20', '80']);
    high.value = '10';
    keepOrder(low, high);
    expect(both()).toEqual(['20', '20']);
    low.value = '90';
    keepOrder(low);
    expect(both()).toEqual(['20', '20']);
  });

  it('alone, there is nothing to keep', () => {
    const [low] = sliders('hidden') as [HTMLInputElement];
    low.value = '95';
    keepOrder(low);
    expect(low.value).toBe('95');
  });
});
