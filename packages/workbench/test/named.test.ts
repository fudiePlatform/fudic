/** The name a field takes from a label of the page, left where the terms look for it. */

import { describe, expect, it } from 'vitest';
import { NAMED } from '../src/named.js';

/** The script on a browser with these: what an element says after it is given each list of labels. */
function named(shadowRoot: object, reflects: boolean, lists: readonly (readonly string[] | null)[]) {
  const given: unknown[] = [];
  class FakeElement {
    readonly attributes = new Map<string, string>();
    setAttribute = (name: string, value: string) => void this.attributes.set(name, value);
    removeAttribute = (name: string) => void this.attributes.delete(name);
  }
  if (reflects) Object.defineProperty(FakeElement.prototype, 'ariaLabelledByElements', { configurable: true, set: (elements) => void given.push(elements) });
  const script = new Function('ShadowRoot', 'Element', NAMED) as (...args: unknown[]) => void;
  script({ prototype: shadowRoot }, FakeElement);
  const field = new FakeElement() as FakeElement & { ariaLabelledByElements: unknown };
  const said = lists.map((list) => {
    field.ariaLabelledByElements = list?.map((textContent) => ({ textContent })) ?? null;
    return field.attributes.get('data-fudic-named');
  });
  return { said, given };
}

describe('the name that comes from another tree', () => {
  it('is left in the field as one text, and goes with the labels; the browser gets them too', () => {
    const { said, given } = named({}, true, [['Phone', ' of\n  the office '], null]);
    expect(said).toEqual(['Phone of the office', undefined]);
    expect(given).toHaveLength(2);
  });

  it('is not needed where the browser has a bridge, nor where it reflects nothing', () => {
    expect(named({ referenceTarget: null }, true, [['Phone']]).said).toEqual([undefined]);
    expect(named({}, false, [['Phone']]).said).toEqual([undefined]);
  });
});
