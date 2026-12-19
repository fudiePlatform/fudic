/**
 * The writer against the tree it replaces: every start tag, shadow template, live value and
 * hydration slice the writer produces is compared with what `SsrDom` + `renderToString` produce
 * for the same sequence of operations. When the tree is gone these become fixed expectations.
 */

import { describe, expect, it } from 'vitest';
import type { LiveProperty } from '@fudic/dom';
import { SsrDom } from '../src/ssr-dom.js';
import type { SsrNode } from '../src/tree.js';
import { renderToString } from '../src/serialize.js';
import { htmlWriter, startTag, statics, type HtmlWriter, type ShadowInit, type StartTag } from '../src/index.js';

/** Everything a writer writes, decoded, once `run` is over and the writer is flushed. */
function written(run: (w: HtmlWriter) => void): string {
  const chunks: Uint8Array[] = [];
  const w = htmlWriter((chunk) => chunks.push(chunk));
  run(w);
  w.flush();
  return chunks.map((c) => new TextDecoder().decode(c)).join('');
}

/** One operation on a start tag, applied the same way to a tree node and to a `StartTag`. */
type Op =
  | readonly ['set', string, string]
  | readonly ['url', string, unknown]
  | readonly ['setAttrs', readonly unknown[], readonly unknown[] | undefined, readonly string[]]
  | readonly ['toggleClass', string, boolean]
  | readonly ['setStyle', string, unknown]
  | readonly ['swapClass', unknown, unknown]
  | readonly ['remove', string]
  | readonly ['live', LiveProperty, unknown];

function onTree(d: SsrDom, el: SsrNode, op: Op): void {
  switch (op[0]) {
    case 'set': return d.setAttr(el, op[1], op[2]);
    case 'url': return d.setUrl(el, op[1], op[2]);
    case 'setAttrs': return d.setAttrs(el, op[1], op[2], op[3]);
    case 'toggleClass': return d.toggleClass(el, op[1], op[2]);
    case 'setStyle': return d.setStyle(el, op[1], op[2]);
    case 'swapClass': return d.swapClass(el, op[1], op[2]);
    case 'remove': return d.removeAttr(el, op[1]);
    case 'live': return d.setLive(el, op[1], op[2]);
  }
}

function onTag(t: StartTag, op: Op): void {
  switch (op[0]) {
    case 'set': return t.set(op[1], op[2]);
    case 'url': return t.url(op[1], op[2]);
    case 'setAttrs': return t.setAttrs(op[1], op[2], op[3]);
    case 'toggleClass': return t.toggleClass(op[1], op[2]);
    case 'setStyle': return t.setStyle(op[1], op[2]);
    case 'swapClass': return t.swapClass(op[1], op[2]);
    case 'remove': return t.remove(op[1]);
    case 'live': return t.live(op[1], op[2]);
  }
}

const VOID = new Set(['input', 'img', 'br', 'hr', 'meta', 'link']);

/** The tree's empty element, and the writer's start tag followed by the same closing tag. */
function both(tag: string, ops: readonly Op[]): { tree: string; writer: string } {
  const d = new SsrDom();
  const el = d.element(tag);
  for (const op of ops) onTree(d, el, op);
  const t = startTag(tag);
  for (const op of ops) onTag(t, op);
  const writer = written((w) => {
    w.start(t);
    if (!VOID.has(tag)) w.raw(`</${tag}>`);
  });
  return { tree: renderToString(el), writer };
}

describe('StartTag, operation by operation, writes what the tree wrote', () => {
  it.each<[string, string, readonly Op[]]>([
    ['no attribute', 'div', []],
    ['literals in source order', 'div', [['set', 'id', 'a'], ['set', 'class', 'b'], ['set', 'title', 'c']]],
    ['an attribute written twice keeps its first place and its last value', 'div', [
      ['set', 'id', 'a'], ['set', 'title', 't'], ['set', 'id', 'z'],
    ]],
    ['attribute values escaped for attribute context', 'div', [['set', 'title', 'a "b" & <c> \'d\'']]],
    ['an empty value is written empty', 'input', [['set', 'disabled', '']]],
    ['non-ASCII values', 'div', [['set', 'title', 'año ✓ 𝄞']]],
    ['a safe url', 'a', [['url', 'href', '/docs?a=1&b=2']]],
    ['a javascript: url, neutralized by the guard', 'a', [['url', 'href', 'javascript:alert(1)']]],
    ['a url that is not a string', 'img', [['url', 'src', 42]]],
    ['a removed attribute', 'input', [['set', 'disabled', ''], ['set', 'id', 'x'], ['remove', 'disabled']]],
    ['removing what is not there', 'div', [['remove', 'id']]],
    ['a spread, sorted, booleans empty and false left out', 'input', [
      ['setAttrs', [{ placeholder: 'a "b" & c', required: true, maxlength: 20, hidden: false }], undefined, []],
    ]],
    ['a spread leaves out what the element writes', 'input', [
      ['set', 'placeholder', 'mío'], ['setAttrs', [{ placeholder: 'x', name: 'n' }], undefined, ['placeholder']],
    ]],
    ['a spread diff removes what the previous objects wrote', 'input', [
      ['setAttrs', [{ required: true, title: 't' }], undefined, []],
      ['setAttrs', [{ title: 'u' }], [{ required: true, title: 't' }], []],
    ]],
    ['the class of a spread at its place by name', 'div', [
      ['setAttrs', [{ id: 'x', class: 'a  b', 'aria-label': 'l' }], undefined, []],
    ]],
    ['the class of a spread last', 'div', [['setAttrs', [{ 'aria-label': 'l', class: 'a' }], undefined, []]]],
    ['the class of a spread alone', 'div', [['setAttrs', [{ class: 'a' }], undefined, []]]],
    ['a spread with no class leaves class="" alone', 'div', [
      ['set', 'class', ''], ['setAttrs', [{ id: 'x' }], undefined, ['class']],
    ]],
    ['a spread over a literal class merges tokens', 'div', [
      ['set', 'class', 'base'], ['setAttrs', [{ class: 'extra base' }], undefined, []],
    ]],
    ['class: tokens behind the static ones', 'div', [
      ['set', 'class', 'a'], ['toggleClass', 'b', true], ['toggleClass', 'c', true], ['toggleClass', 'b', true],
    ]],
    ['class: off takes the token out', 'div', [['set', 'class', 'a b'], ['toggleClass', 'a', false]]],
    ['class: with no token left there is no attribute', 'div', [['set', 'class', 'a'], ['toggleClass', 'a', false]]],
    ['class: none ever on', 'div', [['toggleClass', 'a', false]]],
    ['a computed class swapped over a literal', 'div', [['set', 'class', 'x  y'], ['swapClass', 'y z', 'x']]],
    ['a computed class to nothing', 'div', [['set', 'class', 'x'], ['swapClass', '', 'x']]],
    ['style: behind the static declarations', 'div', [['set', 'style', 'color: red'], ['setStyle', 'width', '3px']]],
    ['style: off takes it out, nothing left is no attribute', 'div', [['setStyle', 'width', '3px'], ['setStyle', 'width', null]]],
    ['style: an unsafe value', 'div', [['setStyle', 'background', 'url(javascript:x)']]],
    ['style: a number', 'div', [['setStyle', 'opacity', 0.5]]],
    ['live checked true', 'input', [['live', 'checked', true]]],
    ['live checked false over a literal', 'input', [['set', 'checked', ''], ['live', 'checked', false]]],
    ['live checked null', 'input', [['live', 'checked', null]]],
    ['live checked undefined', 'input', [['live', 'checked', undefined]]],
    ['live value text', 'input', [['live', 'value', 'Ana "x"']]],
    ['live value number', 'input', [['live', 'value', 42]]],
    ['live value empty', 'input', [['live', 'value', '']]],
    ['live selected on an option', 'option', [['live', 'selected', true]]],
    ['the order of a mixed tag', 'button', [
      ['set', 'type', 'button'], ['set', 'class', 'btn'], ['toggleClass', 'on', true],
      ['setAttrs', [{ 'aria-pressed': 'true', disabled: true }], undefined, ['type']],
      ['setStyle', 'color', 'red'], ['set', 'type', 'submit'],
    ]],
  ])('%s', (_name, tag, ops) => {
    const { tree, writer } = both(tag, ops);
    expect(writer).toBe(tree);
  });

  it('get reads back what the tag holds, and nothing for what it does not', () => {
    const t = startTag('ui-x');
    t.set('data-fud-id', '3');
    t.set('data-fud-adopt', 'ui-x');
    t.set('data-fud-id', '4');
    expect(t.get('data-fud-id')).toBe('4');
    expect(t.get('data-fud-adopt')).toBe('ui-x');
    expect(t.get('role')).toBeUndefined();
    t.remove('data-fud-adopt');
    expect(t.get('data-fud-adopt')).toBeUndefined();
  });

  it('keeps its tag', () => {
    expect(startTag('ui-theme').tag).toBe('ui-theme');
  });

  it('data-fud-sheets is consumed: never written on the tag', () => {
    const t = startTag('ui-x');
    t.set('data-fud-sheets', '/a.css /b.css');
    t.set('id', 'i');
    expect(written((w) => w.start(t))).toBe('<ui-x id="i">');
    expect(t.get('data-fud-sheets')).toBe('/a.css /b.css');
  });
});

describe('the shadow template, as openElement writes it', () => {
  interface ShadowCase {
    readonly attrs: Readonly<Record<string, string>>;
    readonly delegatesFocus?: boolean;
    readonly referenceTarget?: string;
    readonly clonable?: boolean;
    readonly serializable?: boolean;
  }

  function host(c: ShadowCase): { tree: string; writer: string } {
    const d = new SsrDom();
    const el = d.element('ui-x');
    for (const [k, v] of Object.entries(c.attrs)) d.setAttr(el, k, v);
    d.attachShadow(el, c.delegatesFocus ?? false, c.referenceTarget, c.clonable ?? false, c.serializable ?? false);
    const t = startTag('ui-x');
    for (const [k, v] of Object.entries(c.attrs)) t.set(k, v);
    const options: { -readonly [K in keyof ShadowInit]: ShadowInit[K] } = {};
    if (c.delegatesFocus !== undefined) options.delegatesFocus = c.delegatesFocus;
    if (c.referenceTarget !== undefined) options.referenceTarget = c.referenceTarget;
    if (c.clonable !== undefined) options.clonable = c.clonable;
    if (c.serializable !== undefined) options.serializable = c.serializable;
    const writer = written((w) => {
      w.start(t);
      w.shadow(t, options);
      w.endShadow();
      w.raw('</ui-x>');
    });
    return { tree: renderToString(el), writer };
  }

  it.each<[string, ShadowCase]>([
    ['a host with no sheet adopts nothing', { attrs: { 'data-fud-id': '0' } }],
    ['adopts the sheet its data-fud-adopt names', { attrs: { 'data-fud-id': '1', 'data-fud-adopt': 'ui-x' } }],
    ['an adopt value escaped', { attrs: { 'data-fud-adopt': 'a"b&c' } }],
    ['delegates focus', { attrs: {}, delegatesFocus: true }],
    ['explicitly false options write nothing', { attrs: {}, delegatesFocus: false, clonable: false, serializable: false }],
    ['a reference target, escaped', { attrs: {}, referenceTarget: 'in"put' }],
    ['clonable and serializable', { attrs: {}, clonable: true, serializable: true }],
    ['every flag, in openElement order', {
      attrs: { 'data-fud-adopt': 'ui-x' }, delegatesFocus: true, referenceTarget: 'i', clonable: true, serializable: true,
    }],
    ['sheets as files: one link per sheet at the start, the attribute not written', {
      attrs: { role: 'group', 'data-fud-sheets': '/a.css  /b&c.css' },
    }],
    ['an empty data-fud-sheets writes no link', { attrs: { 'data-fud-sheets': '' } }],
  ])('%s', (_name, c) => {
    const { tree, writer } = host(c);
    expect(writer).toBe(tree);
  });

  it('the content goes between the links and </template>, the light DOM after it', () => {
    const [content, light] = statics('<p>in</p>', '<span>out</span>');
    const t = startTag('ui-x');
    t.set('data-fud-sheets', '/a.css');
    const html = written((w) => {
      w.start(t);
      w.shadow(t, {});
      w.s(content!);
      w.endShadow();
      w.s(light!);
      w.raw('</ui-x>');
    });
    expect(html).toBe(
      '<ui-x><template shadowrootmode="open"><link rel="stylesheet" href="/a.css"><p>in</p></template><span>out</span></ui-x>',
    );
  });
});

describe('a <textarea> with a live value is its text, as the tree wrote it', () => {
  it.each<[unknown]>([['Ana'], ['\nsegunda'], ['\n'], [42], [''], [true], [false], [null], [undefined], ['a < b & "c"']])(
    '%j',
    (value) => {
      const d = new SsrDom();
      const el = d.element('textarea');
      d.setLive(el, 'value', value);
      const [open, close] = statics('<textarea>', '</textarea>');
      const html = written((w) => {
        w.s(open!);
        w.textarea(value);
        w.s(close!);
      });
      expect(html).toBe(renderToString(el));
    },
  );
});

describe('a <select> with a live value, as the tree marks its options', () => {
  /** One option: its attributes and its text, as static or as a hole. */
  interface Opt {
    readonly attrs?: Readonly<Record<string, string>>;
    readonly text: string;
    readonly hole?: boolean;
  }
  type Item = Opt | { readonly group: readonly Opt[] };

  function select(value: unknown, items: readonly Item[]): { tree: string; writer: string } {
    const d = new SsrDom();
    const sel = d.element('select');
    const treeOption = (parent: SsrNode, o: Opt): void => {
      const el = d.element('option');
      for (const [k, v] of Object.entries(o.attrs ?? {})) d.setAttr(el, k, v);
      if (o.text !== '') d.append(el, d.text(o.text));
      d.append(parent, el);
    };
    for (const item of items) {
      if ('group' in item) {
        const g = d.element('optgroup');
        d.append(sel, g);
        for (const o of item.group) treeOption(g, o);
      } else treeOption(sel, item);
    }
    d.setLive(sel, 'value', value);

    const [groupOpen, groupClose] = statics('<optgroup>', '</optgroup>');
    const writeOption = (w: HtmlWriter, o: Opt): void => {
      const t = startTag('option');
      for (const [k, v] of Object.entries(o.attrs ?? {})) t.set(k, v);
      w.start(t);
      if (o.hole === true) w.text(o.text);
      else if (o.text !== '') w.s(statics(o.text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;'))[0]!);
      w.endOption();
    };
    const writer = written((w) => {
      w.start(startTag('select'));
      w.select(value);
      for (const item of items) {
        if ('group' in item) {
          w.s(groupOpen!);
          for (const o of item.group) writeOption(w, o);
          w.s(groupClose!);
        } else writeOption(w, item);
      }
      w.endSelect();
    });
    return { tree: renderToString(sel), writer };
  }

  it.each<[string, unknown, readonly Item[]]>([
    ['by value, over the selected the markup wrote', 'b', [
      { attrs: { value: 'a', selected: '' }, text: 'A' }, { attrs: { value: 'b' }, text: 'B' },
    ]],
    ['through an optgroup, by the collapsed text of an option without value', 'dos palabras', [
      { text: 'x' }, { group: [{ text: '  dos \n palabras ' }] },
    ]],
    ['by a text that is a hole', 'Ana', [{ text: 'Bea', hole: true }, { text: 'Ana', hole: true }]],
    ['by a text with what escaping changes, static and hole', 'a & <b>', [
      { text: 'a & <b>' }, { text: 'a & <b>', hole: true },
    ]],
    ['a value no option holds marks none', 'zz', [{ attrs: { value: 'a', selected: '' }, text: 'A' }]],
    ['false marks none', false, [{ attrs: { value: 'a', selected: '' }, text: 'A' }]],
    ['null marks none', null, [{ attrs: { value: 'a', selected: '' }, text: 'A' }]],
    ['null is the empty value, as the tree reads it', null, [{ attrs: { value: '' }, text: '—' }, { text: '' }]],
    ['a number', 2, [{ attrs: { value: '1' }, text: 'uno' }, { attrs: { value: '2' }, text: 'dos' }]],
    ['true is the empty value', true, [{ attrs: { value: 'x' }, text: 'x' }, { attrs: { value: '' }, text: 'none' }]],
    ['non-ASCII text, retained whole', 'año ✓', [{ text: 'otro' }, { text: 'año ✓', hole: true }]],
    ['two options that hold the value are both marked', 'a', [
      { attrs: { value: 'a' }, text: '1' }, { attrs: { value: 'a' }, text: '2' },
    ]],
  ])('%s', (_name, value, items) => {
    const { tree, writer } = select(value, items);
    expect(writer).toBe(tree);
  });

  it('an option outside a select keeps its own selected', () => {
    const t = startTag('option');
    t.set('selected', '');
    const [text, close] = statics('B', '</option>');
    expect(written((w) => {
      w.start(t);
      w.s(text!);
      w.s(close!);
    })).toBe('<option selected="">B</option>');
  });
});

describe('the hydration slices, as the tree collected them', () => {
  /** The same claims and fills on both, by id. */
  function payloads(
    claims: number,
    fills: readonly (readonly [id: number, values: readonly unknown[], cells?: readonly { of: unknown; value?: unknown }[], ioc?: number])[],
  ): { tree: unknown; writer: unknown } {
    const d = new SsrDom();
    const hosts = Array.from({ length: claims }, () => {
      const h = d.element('ui-x');
      d.claim(h);
      return h;
    });
    for (const [id, values, cells, ioc] of fills) d.stateOf(hosts[id]!, values, cells, ioc);
    const w = htmlWriter(() => {});
    const ids = Array.from({ length: claims }, () => w.claim());
    expect(ids).toEqual(Array.from({ length: claims }, (_, i) => i));
    for (const [id, values, cells, ioc] of fills) w.state(id, values, cells, ioc);
    return { tree: d.hydrationState(), writer: w.hydrationState() };
  }

  const signal = { kind: 'signal' };
  const callback = (): void => {};

  it.each<[string, number, Parameters<typeof payloads>[1]]>([
    ['no instance', 0, []],
    ['slices in id order, whatever order they are filled in', 3, [[2, ['c']], [0, ['a', 1]], [1, []]]],
    ['a claimed instance never filled keeps an empty slice', 2, [[1, ['b']]]],
    ['cells behind the props, the consumer holding the marker', 2, [
      [0, ['p'], [{ of: signal, value: 5 }]], [1, [signal]],
    ]],
    ['a cell with no value is $f, its slot null', 2, [[0, [], [{ of: callback }]], [1, [callback]]]],
    ['a consumer filled before its owner still gets the marker', 2, [[1, [signal]], [0, [], [{ of: signal, value: 1 }]]]],
    ['the container node last', 1, [[0, ['v'], [{ of: signal, value: 2 }], 7]]],
    ['instants as milliseconds, invalid as null, nested too', 1, [
      [0, [new Date(5), new Date(Number.NaN), { at: new Date(9), n: [new Date(1)] }]],
    ]],
  ])('%s', (_name, claims, fills) => {
    const { tree, writer } = payloads(claims, fills);
    expect(JSON.stringify(writer)).toBe(JSON.stringify(tree));
  });

  it('a value with no instant is handed on as the same object', () => {
    const plain = { a: [1, 2] };
    const w = htmlWriter(() => {});
    w.state(w.claim(), [plain]);
    expect(w.hydrationState().data[0]).toBe(plain);
  });

  it('state for an id nobody claimed fills nothing', () => {
    const w = htmlWriter(() => {});
    w.state(0, ['x']);
    expect(w.hydrationState()).toEqual({ offsets: [0], data: [] });
  });

  it('state for a host with no id (undefined) fills nothing and reserves nothing', () => {
    const w = htmlWriter(() => {});
    w.state(undefined, ['x'], [{ of: signal, value: 1 }]);
    expect(w.claim()).toBe(0);
    w.state(0, [signal]);
    // The cell of a host with no slice was never published: the consumer keeps the raw value.
    expect(JSON.stringify(w.hydrationState())).toBe(JSON.stringify({ offsets: [0, 1], data: [signal] }));
  });

  it('parts: each slice goes out once, in the part that claimed it, the ids counting on', () => {
    const d = new SsrDom();
    const w = htmlWriter(() => {});
    const h0 = d.element('a');
    d.claim(h0);
    d.stateOf(h0, ['x']);
    w.state(w.claim(), ['x']);
    expect(w.hydrationPart()).toEqual(d.hydrationPart());
    const h1 = d.element('b');
    const h2 = d.element('c');
    d.claim(h1);
    d.claim(h2);
    d.stateOf(h2, ['z']);
    w.claim();
    w.state(w.claim(), ['z']);
    expect(w.hydrationPart()).toEqual(d.hydrationPart());
    expect(w.hydrationPart()).toEqual(d.hydrationPart());
  });
});
