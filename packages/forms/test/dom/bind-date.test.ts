/**
 * @vitest-environment happy-dom
 *
 * A date in a form: the field shows what the form holds and the form holds what the field shows, an
 * instant for a `date` and a text for a `str`.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { date, form, str } from '../../src/contract/index.js';
import { bindByType, bindDate } from '../../src/dom/index.js';
import { field } from './_dom.js';

beforeEach(() => {
  document.body.innerHTML = '';
});

const day = (text: string): Date => new Date(`${text}T00:00:00Z`);

function bound(type: string, initial: Date | null = null) {
  const { el, slot } = field(`<input type="${type}">`);
  const input = el as HTMLInputElement;
  const { born } = form({ born: date(initial) });
  const off = bindDate(input, born, slot);
  const write = (text: string): void => {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  };
  return { input, born, off, write };
}

describe('a date', () => {
  it('is a day, the same wherever it is read, and nothing when the field is empty', () => {
    const { input, born, write } = bound('date', day('1990-05-17'));
    expect(input.value).toBe('1990-05-17');
    write('2026-12-30');
    expect(born()).toEqual(day('2026-12-30'));
    write('');
    expect(born()).toBeNull();
    born.set(day('2001-01-02'));
    expect(input.value).toBe('2001-01-02');
    born.set(null);
    expect(input.value).toBe('');
  });

  it('is the first day of a month', () => {
    const { input, born, write } = bound('month', day('1990-05-17'));
    expect(input.value).toBe('1990-05');
    write('2026-12');
    expect(born()).toEqual(day('2026-12-01'));
  });

  it('with its time is the one of the clock of who writes it, seconds only when there are', () => {
    const { input, born, write } = bound('datetime-local', new Date(2026, 11, 30, 9, 5));
    expect(input.value).toBe('2026-12-30T09:05');
    write('2026-01-02T10:30');
    expect(born()).toEqual(new Date(2026, 0, 2, 10, 30));
    born.set(new Date(2026, 0, 2, 10, 30, 15));
    expect(input.value).toBe('2026-01-02T10:30:15');
  });

  it('leaves as it is what is written, and an instant that is none is an empty field', () => {
    const { input, born, write } = bound('datetime-local');
    // A text the browser keeps and this one would write shorter.
    Object.defineProperty(input, 'value', { writable: true, value: '' });
    write('2026-01-02T10:30:00.000');
    expect(input.value).toBe('2026-01-02T10:30:00.000');
    born.set(new Date(Number.NaN));
    expect(input.value).toBe('');
  });

  it('past the year 9999 has no sign', () => {
    const { input, born } = bound('date');
    Object.defineProperty(input, 'value', { writable: true, value: '' });
    born.set(new Date(Date.UTC(12026, 0, 2)));
    expect(input.value).toBe('12026-01-02');
  });

  it('no longer follows once it is undone', () => {
    const { born, off, write } = bound('date');
    off();
    write('2026-12-30');
    expect(born()).toBeNull();
  });
});

it('over a str it is the text of the field', () => {
  const { el, slot } = field('<input type="date">');
  const input = el as HTMLInputElement;
  const { born } = form({ born: str('1990-05-17') });
  bindDate(input, born, slot);
  expect(input.value).toBe('1990-05-17');
  input.value = '2026-12-30';
  input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  expect(born()).toBe('2026-12-30');
});

it('keeps the day chosen before its code came', () => {
  const { el, slot } = field('<input type="date" value="1990-05-17">');
  (el as HTMLInputElement).value = '2026-12-30';
  const { born } = form({ born: date(day('1990-05-17')) });
  bindDate(el as HTMLInputElement, born, slot);
  expect(born()).toEqual(day('2026-12-30'));
});

it('a type only known when it is painted shows a date too', () => {
  const { el, slot } = field('<input type="date">');
  const { born } = form({ born: date(day('1990-05-17')) });
  bindByType(el as HTMLInputElement, born as never, slot, 'date');
  expect((el as HTMLInputElement).value).toBe('1990-05-17');
});
