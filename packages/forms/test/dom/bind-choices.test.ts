/**
 * @vitest-environment happy-dom
 *
 * The options of a field that may be one or several: `<fieldset data-choices>`.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { control, form } from '../../src/contract/index.js';
import { bindChoices, bindNumber } from '../../src/dom/index.js';

beforeEach(() => {
  document.body.innerHTML = '';
});

function group(type: string, more = ''): { el: HTMLElement; options: HTMLInputElement[]; press: (at: number, on: boolean) => void } {
  document.body.innerHTML = `<fieldset data-choices>${['a', 'b', 'c'].map((v) => `<input type="${type}" name="o" value="${v}">`).join('')}${more}</fieldset>`;
  const el = document.querySelector('fieldset')!;
  const options = [...el.querySelectorAll('input')];
  return {
    el,
    options,
    press: (at, on) => {
      options[at]!.checked = on;
      options[at]!.dispatchEvent(new Event('input', { bubbles: true }));
    },
  };
}

describe('bindChoices', () => {
  it('with boxes, it is the list of the ones ticked', () => {
    const { el, options, press } = group('checkbox');
    const { it: node } = form({ it: control<readonly string[]>(['b']) });
    const off = bindChoices(el, node, null);
    expect(options.map((one) => one.checked)).toEqual([false, true, false]);
    press(0, true);
    expect(node()).toEqual(['a', 'b']);
    press(0, false);
    press(1, false);
    expect(node()).toEqual([]);
    off();
  });

  it('with radios, it is the one chosen', () => {
    const { el, press } = group('radio');
    const { it: node } = form({ it: control('') });
    const off = bindChoices(el, node, null);
    press(2, true);
    expect(node()).toBe('c');
    off();
    const none = group('radio');
    none.options[0]!.defaultChecked = true;
    none.options[0]!.checked = false;
    bindChoices(none.el, node, null)();
    expect(node()).toBe('');
  });
});

describe('fudic:choices', () => {
  it('tells what is chosen each time its control says it, and nothing when there is none', () => {
    const { el, press } = group('radio');
    const told: unknown[] = [];
    el.addEventListener('fudic:choices', (event) => told.push((event as CustomEvent).detail));
    const { it: node } = form({ it: control('b') });
    const off = bindChoices(el, node, null);
    press(2, true);
    node.set('');
    off();
    node.set('a');
    expect(told).toEqual([['b'], ['c'], []]);
  });

  it('of several, it is the list, also of the ones that are not among the options', () => {
    const { el } = group('checkbox');
    const told: unknown[] = [];
    el.addEventListener('fudic:choices', (event) => told.push((event as CustomEvent).detail));
    bindChoices(el, form({ it: control<readonly string[]>(['b', 'z']) }).it, null)();
    expect(told).toEqual([['b', 'z']]);
  });
});

describe('bindNumber, with data-least', () => {
  it('holds that number when the form brings none', () => {
    document.body.innerHTML = '<input type="number" data-least="1">';
    const el = document.querySelector('input')!;
    const { it: node } = form({ it: control<number | null>(null) });
    const off = bindNumber(el, node, null);
    expect([el.value, node()]).toEqual(['1', 1]);
    off();
  });
});
