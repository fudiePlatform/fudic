import { describe, expect, it } from 'vitest';
import { control, date, form, str } from '../src/contract/index.js';
import { declaredOf, shownOf } from '../src/index.js';

describe('the value the server paints a field with', () => {
  it('is the declared one, whatever the control holds: on the server it is the same for every request', () => {
    const f = form({ alerts: control(true), size: control(0), tags: control(['a']) });
    f.$set({ alerts: false, size: 4, tags: [] });
    expect(declaredOf(f.alerts)).toBe(true);
    expect(declaredOf(f.size)).toBe(0);
    expect(declaredOf(f.tags)).toEqual(['a']);
  });

  it('is none for an empty value, for a field with no control and for a form', () => {
    const f = form({ name: str(), age: control<number | null>(null) });
    for (const node of [f.name, f.age, f, undefined, null, {}]) expect(declaredOf(node)).toBeUndefined();
  });

  it('is a date as its field shows it, and none where only the browser knows the hour', () => {
    const { born } = form({ born: date(new Date('1990-05-17T00:00:00Z')) });
    expect([declaredOf(born, 'date'), declaredOf(born, 'month')]).toEqual(['1990-05-17', '1990-05']);
    expect(declaredOf(born, 'datetime-local')).toBeUndefined();
    expect(declaredOf(born)).toBeUndefined();
  });
});

describe('what the server says of a field somewhere else of its component', () => {
  const f = form({ name: str('Ana'), empty: str(), at: control(20), price: control([20, 80]), none: control<number[]>([]), unset: control<number | null>(null) });

  it('is where its sliders are, with their unit', () => {
    expect(shownOf(f.at, 'data-shown', 'km')).toBe('20 km');
    expect(shownOf(f.price, 'data-shown', undefined)).toBe('20 – 80');
  });

  it('is how much of its limit is used', () => {
    expect(shownOf(f.name, 'data-count', 10)).toBe('3 / 10');
    expect(shownOf(f.empty, 'data-count', 10)).toBe('0 / 10');
  });

  it('is nothing with no control, or with nothing in it', () => {
    expect(shownOf(undefined, 'data-count', 10)).toBeUndefined();
    expect(shownOf(f.none, 'data-shown', 'km')).toBeUndefined();
    expect(shownOf(f.unset, 'data-shown', 'km')).toBeUndefined();
  });
});
