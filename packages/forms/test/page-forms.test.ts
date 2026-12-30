import { describe, expect, it } from 'vitest';
import { arr, asDeclared, bool, date, file, form, group, onFilled, str, u8 } from '../src/contract/index.js';
import { declaredOf, filledForms, fillForm, formIn, shownOf } from '../src/index.js';
import type { AnyForm } from '../src/index.js';

const DAY = new Date(Date.UTC(2026, 11, 30));

/** A form as a `.fudapi` gives it: one per module, for every request. */
const person = form({
  name: str('Nobody'),
  age: u8(18),
  active: bool(true),
  born: date(),
  tags: arr(str, ['new']),
  days: arr(date, []),
  photo: file(),
  access: group({ user: str(''), key: str('') }),
});
const ANA = {
  name: 'Ana',
  age: 41,
  active: false,
  born: DAY,
  tags: ['a', 'b'],
  days: [DAY],
  photo: null,
  access: { user: 'ana', key: 'secret' },
};

describe('a form the page fills', () => {
  it('starts with its values: painted, untouched, and what a reset goes back to', () => {
    const own = fillForm({}, 'person', person, ANA);
    expect(own.$value()).toEqual(ANA);
    expect(declaredOf(own.name)).toBe('Ana');
    expect(own.name.dirty()).toBe(false);
    own.name.set('Eva');
    own.$reset();
    expect(own.name()).toBe('Ana');
  });

  it('paints with them a date, several boxes and what a component shows of its field', () => {
    const own = fillForm({}, 'person', person, ANA);
    expect(declaredOf(own.born, 'date')).toBe('2026-12-30');
    expect(declaredOf(own.tags)).toEqual(['a', 'b']);
    expect(shownOf(own.age, 'data-shown', 'km')).toBe('41 km');
    expect(shownOf(own.name, 'data-count', 10)).toBe('3 / 10');
  });

  it('is of that page alone', () => {
    const ana = {};
    const eva = {};
    fillForm(ana, 'person', person, ANA);
    fillForm(eva, 'person', person, { ...ANA, name: 'Eva' });
    expect(formIn(ana, 'person', person).name()).toBe('Ana');
    expect(formIn(eva, 'person', person).name()).toBe('Eva');
    expect(formIn({}, 'person', person)).toBe(person);
    expect(formIn(ana, 'other', person)).toBe(person);
    expect(person.name()).toBe('Nobody');
  });

  it('leaves empty what the value does not bring, and ignores what the form does not have', () => {
    const own = fillForm({}, 'person', person, { id: 7, name: 'Ana', age: null, photo: new Blob([]) });
    expect(own.$value()).toEqual({
      name: 'Ana',
      age: null,
      active: false,
      born: null,
      tags: [],
      days: [],
      photo: null,
      access: { user: '', key: '' },
    });
  });

  it('keeps what a partial value does not bring, in its groups too', () => {
    const page = {};
    fillForm(page, 'person', person, { age: 41, access: { user: 'ana' } }, true);
    const own = fillForm(page, 'person', person, { access: { key: 'k' } }, true);
    expect(own.$value()).toMatchObject({ name: 'Nobody', age: 41, access: { user: 'ana', key: 'k' } });
  });

  it('takes a value by position, as `$set` does', () => {
    const own = fillForm({}, 'person', person, ['Ana', 41, false, DAY, [], [], null, ['ana', 'k']]);
    expect(own.$value()).toMatchObject({ name: 'Ana', access: { user: 'ana', key: 'k' } });
  });

  it('is as it was declared when there is no value', () => {
    const page = {};
    expect(fillForm(page, 'person', person, undefined)).toBe(person);
    expect(fillForm(page, 'person', person, null)).toBe(person);
    expect(filledForms(page)).toBeNull();
  });
});

describe('for a test, where the form is one for the server and the browser', () => {
  it('says which one a page fills, and puts it as it was declared', () => {
    const heard: unknown[] = [];
    onFilled((name, it) => heard.push(name, it));
    fillForm({}, 'person', person, ANA);
    expect(heard).toEqual(['person', person]);
    onFilled(() => {});
    const own = fillForm({}, 'person', person, ANA);
    own.name.touch();
    expect(asDeclared(own).$value()).toEqual(person.$value());
    expect(own.name.touched()).toBe(false);
  });
});

describe('what goes to the browser', () => {
  it('is each form by its name, its fields in order, without files nor passwords', () => {
    const page = {};
    fillForm(page, 'person', person, ANA);
    expect(filledForms(page, ['person.access.key'])).toEqual({
      person: ['Ana', 41, false, DAY.getTime(), ['a', 'b'], [DAY.getTime()], null, ['ana', null]],
    });
    expect((filledForms(page)!['person'] as unknown[])[7]).toEqual(['ana', 'secret']);
  });
});

it('a control nobody typed is empty with null', () => {
  const plain = { note: str('x') };
  delete (plain.note as { type?: string }).type;
  const own = fillForm({}, 'plain', form(plain), {}) as unknown as AnyForm;
  expect(own.$value()).toEqual({ note: '' });
});
