import { describe, expect, it } from 'vitest';

import { fieldStart } from '../src/index.js';

const make = <T extends Element>(html: string): T => {
  const box = document.createElement('div');
  box.innerHTML = html;
  return box.firstElementChild as T;
};

describe('fieldStart', () => {
  it('leaves what the user has written while the view says the same, as text or as nothing', () => {
    const field = make<HTMLInputElement>('<input value="Ana">');
    field.value = 'Eva';
    fieldStart(field, 'value', 'Ana');
    expect(field.value).toBe('Eva');
    const empty = make<HTMLInputElement>('<input>');
    empty.value = 'Eva';
    for (const none of [undefined, null, false, true, '']) fieldStart(empty, 'value', none);
    expect(empty.value).toBe('Eva');
  });

  it('writes one that is new, and it is what a reset goes back to', () => {
    const field = make<HTMLInputElement>('<input value="1">');
    field.value = '7';
    fieldStart(field, 'value', 2);
    expect([field.value, field.defaultValue]).toEqual(['2', '2']);
    const long = make<HTMLTextAreaElement>('<textarea>a</textarea>');
    long.value = 'mine';
    fieldStart(long, 'value', 'b');
    expect([long.value, long.defaultValue]).toEqual(['b', 'b']);
  });

  it('does the same with a box', () => {
    const box = make<HTMLInputElement>('<input type="checkbox">');
    box.checked = true;
    fieldStart(box, 'checked', false);
    fieldStart(box, 'checked', undefined);
    expect(box.checked).toBe(true);
    fieldStart(box, 'checked', true);
    fieldStart(box, 'checked', null);
    expect([box.checked, box.defaultChecked]).toEqual([false, false]);
  });

  it('and with a list, marked, not marked or empty', () => {
    const marked = make<HTMLSelectElement>('<select><option>A</option><option selected>B</option><option>C</option></select>');
    marked.value = 'C';
    fieldStart(marked, 'value', 'B');
    expect(marked.value).toBe('C');
    fieldStart(marked, 'value', 'A');
    expect(marked.value).toBe('A');
    expect(marked.querySelectorAll('[selected]')).toHaveLength(1);
    const plain = make<HTMLSelectElement>('<select><option>A</option><option>B</option></select>');
    plain.value = 'B';
    fieldStart(plain, 'value', 'A');
    expect(plain.value).toBe('B');
    const none = make<HTMLSelectElement>('<select></select>');
    fieldStart(none, 'value', undefined);
    expect(none.value).toBe('');
  });
});
