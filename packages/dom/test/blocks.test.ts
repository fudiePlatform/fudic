// @vitest-environment happy-dom
/** What the blocks of a component share: how their roots are placed, moved and taken away. */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browserDom as dom } from '../src/index.js';

let parent: HTMLElement;
const el = (name: string): HTMLElement => document.createElement(name);
const names = (): string => [...parent.children].map((c) => c.localName).join(' ');

beforeEach(() => {
  parent = el('div');
});

describe('mount', () => {
  it('puts the nodes in their order, at the end or in front of another', () => {
    const [a, b, i, p] = ['a', 'b', 'i', 'p'].map(el) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
    dom.mount(parent, [i, p], null, [i, p]);
    dom.mount(parent, [a, b], i, [a, b]);
    expect(names()).toBe('a b i p');
  });
});

describe('move', () => {
  it('goes from back to front, nested blocks in their place, and says where the block begins', () => {
    const [a, b, x, y, end] = ['a', 'b', 'x', 'y', 'hr'].map(el) as HTMLElement[] as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
    parent.append(end, b, y, x, a);
    const nested = (node: HTMLElement) => ({ move: (ref: Node | null) => dom.move(parent, [node], ref, [node]) });
    expect(dom.move(parent, [a, b], end, [a, [nested(x), nested(y)], b])).toBe(a);
    expect(names()).toBe('a x y b hr');
  });

  it('leaves alone what is already in its place', () => {
    const [a, b] = [el('a'), el('b')];
    parent.append(a, b);
    const insert = vi.spyOn(parent, 'insertBefore');
    const append = vi.spyOn(parent, 'appendChild');
    const before = vi.spyOn(b, 'before');
    expect(dom.move(parent, [a, b], null, [a, b])).toBe(a);
    expect([insert, append, before].map((f) => f.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('never moves a node that is not its own: it steps over it only when it stands right there', () => {
    const [mine, shared, other] = [el('a'), el('s'), el('b')];
    parent.append(mine, shared);
    expect(dom.move(parent, [mine], null, [mine, shared])).toBe(mine);
    parent.replaceChildren(shared, el('hr'), other, mine);
    expect(dom.move(parent, [mine], other, [mine, shared])).toBe(mine);
    expect(names()).toBe('s hr a b');
    expect(dom.move(parent, [], other, [shared])).toBe(other);
  });
});

describe('drop', () => {
  it('runs the teardowns, lets the nested blocks go, and then takes the nodes away', () => {
    const node = el('a');
    parent.append(node);
    const order: string[] = [];
    const watch = (what: string) => () => order.push(`${what} ${names()}`);
    dom.drop([node], [watch('off')], [[{ r: watch('nested') }]]);
    expect(order).toEqual(['off a', 'nested a']);
    expect(names()).toBe('');
  });
});
