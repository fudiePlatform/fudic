// @vitest-environment happy-dom
import { painted } from '@fudic/core';
import { afterEach, describe, expect, it } from 'vitest';
import { arr, bool, control, date, file, form, group, str, u8 } from '../../src/contract/index.js';
import { bindText, started } from '../../src/dom/index.js';
import { filledForms, fillForm } from '../../src/index.js';

const DAY = new Date(Date.UTC(2026, 11, 30));
const person = () =>
  form({
    name: str('Nobody'),
    age: u8(18),
    active: bool(true),
    born: date(),
    days: arr(date, []),
    photo: file(),
    access: group({ user: str(''), key: str('') }),
    note: control<string>('n'),
  });
const ANA = { name: 'Ana', age: null, active: false, born: DAY, days: [DAY], photo: null, access: { user: 'ana', key: 'k' }, note: 'x' };

/** The page as the server wrote it. */
function arrives(value: unknown, secrets: readonly string[] = []): void {
  const page = {};
  fillForm(page, 'person', person(), value);
  const block = document.createElement('script');
  block.type = 'application/json';
  block.id = 'fud-forms';
  block.textContent = JSON.stringify(filledForms(page, secrets));
  document.head.append(block);
}

afterEach(() => {
  document.head.replaceChildren();
});

describe('a form in the browser', () => {
  // A view that asks which one is chosen walks the markup the server painted with these values.
  it('answers, while the markup of the server is adopted, what the page came with', () => {
    arrives(ANA);
    const own = started('person', person());
    own.name.set('Eva');
    expect([painted(() => own.name()), painted(() => own.access.user()), own.name()]).toEqual(['Ana', 'ana', 'Eva']);
    expect(painted(() => own.note.valid())).toBe(true);
  });

  it('starts with what the page came with', () => {
    arrives(ANA);
    const own = started('person', person());
    expect(own.$value()).toEqual(ANA);
    expect(own.name.dirty()).toBe(false);
    own.name.set('Eva');
    own.$reset();
    expect(own.name()).toBe('Ana');
  });

  it('has a password empty: it did not travel', () => {
    arrives(ANA, ['person.access.key']);
    expect(started('person', person()).access.key()).toBe('');
  });

  it('is as it is declared in a page that filled none, or another', () => {
    expect(started('person', person()).name()).toBe('Nobody');
    arrives(ANA);
    expect(started('other', person()).name()).toBe('Nobody');
  });

  it('keeps what the user typed before it came up', () => {
    arrives(ANA);
    const own = started('person', person());
    const input = document.createElement('input');
    input.defaultValue = 'Ana';
    input.value = 'Ana María';
    const undo = bindText(input, own.name, null);
    expect([input.value, own.name()]).toEqual(['Ana María', 'Ana María']);
    undo();
  });
});
