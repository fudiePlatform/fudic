/**
 * Finding 66 — a `bus:` that listens to a name nobody emits: the names each document sends
 * (`emittedBusNames`), and `FUD0295` over the bindings the union does not hold.
 */

import { describe, expect, it } from 'vitest';
import { parseSync } from 'oxc-parser';
import { closestName, emittedBusNames, emittedNamesIn, unheardBusDiagnostics } from '../../src/emit/index.js';
import type { OxcNode, StructuredDocument } from '../../src/index.js';
import { parse } from './_support.js';

const component = (code: string, body: string): string =>
  `@code {\n${code}\n}\n<x-a>\n  <template shadowrootmode="open">${body}</template>\n</x-a>\n`;

describe('emittedBusNames', () => {
  it('the literal names, once each and in order', () => {
    const source = component(
      'import { emit } from "@fudic/dom";\nfunction a() { emit("cart-add", 1); emit("cleared"); emit("cart-add", 2); }',
      '<p>x</p>',
    );
    expect(emittedBusNames(source, parse(source))).toEqual(['cart-add', 'cleared']);
  });

  it('null when one name is not a literal: it could be any', () => {
    const source = component('import { emit } from "@fudic/dom";\nfunction a(n: string) { emit(n); }', '<p>x</p>');
    expect(emittedBusNames(source, parse(source))).toBeNull();
  });

  it('nothing from a component with no @code, nor from a file of snippets', () => {
    const source = '@snippet s() {\n  <p>x</p>\n}\n';
    expect(emittedBusNames(source, parse(source))).toEqual([]);
    // A file of snippets has no `@code` to emit from: what the host read it as is enough.
    const snippets = { type: 'snippet-document' } as unknown as StructuredDocument;
    expect(emittedBusNames(source, snippets)).toEqual([]);
  });

  it('a route and a layout emit too', () => {
    const route = '<link rel="layout" href="./_layout.fud">\n@code {\n  import { emit } from "@fudic/dom";\n  function a() { emit("saved"); }\n}\n<p>x</p>\n';
    expect(emittedBusNames(route, parse(route))).toEqual(['saved']);
    const layout =
      '@code {\n  import { emit } from "@fudic/dom";\n  function a() { emit("opened"); }\n}\n' +
      '<!DOCTYPE html><html><head></head><body>@RenderBody()</body></html>\n';
    expect(emittedBusNames(layout, parse(layout))).toEqual(['opened']);
  });
});

describe('FUD0295', () => {
  const check = (body: string, emitted: readonly string[]) => {
    const source = component('function added(x: string) {}', body);
    return unheardBusDiagnostics(source, parse(source), new Set(emitted)).map((d) => ({
      at: source.slice(d.span.start, d.span.end),
      message: d.message,
      severity: d.severity,
    }));
  };

  it('over the name nobody emits, a warning that offers the close one', () => {
    expect(check('<p bus:cart-ad=@added>x</p>', ['cart-add'])).toEqual([
      {
        at: 'cart-ad',
        message: 'no component emits "cart-ad", so bus:cart-ad never fires; did you mean "cart-add"?',
        severity: 'warning',
      },
    ]);
  });

  it('no suggestion when nothing is close', () => {
    expect(check('<p bus:checkout=@added>x</p>', ['cart-add']).map((d) => d.message)).toEqual([
      'no component emits "checkout", so bus:checkout never fires',
    ]);
  });

  it('nothing for a name that is emitted, nor for a bus:(expression)', () => {
    expect(check('<p bus:cart-add=@added>x</p>', ['cart-add'])).toEqual([]);
    expect(check('<p bus:(name)=@added>x</p>', [])).toEqual([]);
  });
});

describe('closestName', () => {
  it('within two edits and a third of the length, the cheapest first', () => {
    expect(closestName('cart-ad', ['cart-add', 'card-ad'])).toBe('card-ad');
    expect(closestName('ab', ['abc'])).toBeUndefined();
    expect(closestName('picked', ['chosen'])).toBeUndefined();
  });
});

describe('emittedNamesIn (finding 10)', () => {
  const names = (code: string) =>
    emittedNamesIn(parseSync('x.ts', code).program.body as unknown as readonly OxcNode[]);

  it('the literal names of the statements, once each; null for one that is not a literal', () => {
    expect(names('import { emit as fire } from "@fudic/dom";\nfunction a() { fire("b"); fire("a", 1); fire("b"); }')).toEqual(['b', 'a']);
    expect(names('import { emit } from "@fudic/dom";\nfunction a(n: string) { emit(n); }')).toBeNull();
  });

  it('nothing without the import from @fudic/dom', () => {
    expect(names('function emit(n: string) {}\nemit("a");')).toEqual([]);
  });
});
