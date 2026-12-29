import { describe, expect, it } from 'vitest';
import { control, form, str } from '../src/contract/index.js';
import { declaredOf } from '../src/index.js';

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
});
