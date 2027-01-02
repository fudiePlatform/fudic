/**
 * What the writer writes for the pieces whose content is only known when painting: every start
 * tag, shadow template, live value and hydration slice. Each expectation is what `SsrDom` and
 * `renderToString` produced for the same sequence of operations, before the tree was removed
 * (SDD-95 §3.5): the writer was checked equal to the tree case by case, and these values fix it.
 */

import { describe, expect, it } from 'vitest';
import type { LiveProperty } from '@fudic/dom';
import { htmlWriter, startTag, statics, type HtmlWriter, type ShadowInit, type StartTag } from '../src/index.js';

/** Everything a writer writes, decoded, once `run` is over and the writer is flushed. */
function written(run: (w: HtmlWriter) => void): string {
  const chunks: Uint8Array[] = [];
  const w = htmlWriter((chunk) => chunks.push(chunk));
  run(w);
  w.flush();
  return chunks.map((c) => new TextDecoder().decode(c)).join('');
}

/** One operation on a start tag. */
type Op =
  | readonly ['set', string, string]
  | readonly ['url', string, unknown]
  | readonly ['setAttrs', readonly unknown[], readonly unknown[] | undefined, readonly string[]]
  | readonly ['toggleClass', string, boolean]
  | readonly ['setStyle', string, unknown]
  | readonly ['swapClass', unknown, unknown]
  | readonly ['remove', string]
  | readonly ['live', LiveProperty, unknown];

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

/** The start tag after `ops`, followed by its closing tag when it has one. */
function tagOf(tag: string, ops: readonly Op[]): string {
  const t = startTag(tag);
  for (const op of ops) onTag(t, op);
  return written((w) => {
    w.start(t);
    if (!VOID.has(tag)) w.raw(`</${tag}>`);
  });
}

describe('StartTag, operation by operation', () => {
  it.each<[string, string, readonly Op[], string]>([
    ['no attribute', 'div', [], '<div></div>'],
    ['literals in source order', 'div', [['set', 'id', 'a'], ['set', 'class', 'b'], ['set', 'title', 'c']],
      '<div id="a" class="b" title="c"></div>'],
    ['an attribute written twice keeps its first place and its last value', 'div', [
      ['set', 'id', 'a'], ['set', 'title', 't'], ['set', 'id', 'z'],
    ], '<div id="z" title="t"></div>'],
    ['attribute values escaped for attribute context', 'div', [['set', 'title', 'a "b" & <c> \'d\'']],
      '<div title="a &quot;b&quot; &amp; <c> \'d\'"></div>'],
    ['an empty value is written empty', 'input', [['set', 'disabled', '']], '<input disabled="">'],
    ['non-ASCII values', 'div', [['set', 'title', 'año ✓ 𝄞']], '<div title="año ✓ 𝄞"></div>'],
    ['a safe url', 'a', [['url', 'href', '/docs?a=1&b=2']], '<a href="/docs?a=1&amp;b=2"></a>'],
    ['a javascript: url, neutralized by the guard', 'a', [['url', 'href', 'javascript:alert(1)']], '<a href="about:blank"></a>'],
    ['a url that is not a string', 'img', [['url', 'src', 42]], '<img src="42">'],
    ['a removed attribute', 'input', [['set', 'disabled', ''], ['set', 'id', 'x'], ['remove', 'disabled']], '<input id="x">'],
    ['removing what is not there', 'div', [['remove', 'id']], '<div></div>'],
    ['a spread, sorted, booleans empty and false left out', 'input', [
      ['setAttrs', [{ placeholder: 'a "b" & c', required: true, maxlength: 20, hidden: false }], undefined, []],
    ], '<input maxlength="20" placeholder="a &quot;b&quot; &amp; c" required="">'],
    ['a spread leaves out what the element writes', 'input', [
      ['set', 'placeholder', 'mío'], ['setAttrs', [{ placeholder: 'x', name: 'n' }], undefined, ['placeholder']],
    ], '<input placeholder="mío" name="n">'],
    ['a spread diff removes what the previous objects wrote', 'input', [
      ['setAttrs', [{ required: true, title: 't' }], undefined, []],
      ['setAttrs', [{ title: 'u' }], [{ required: true, title: 't' }], []],
    ], '<input title="u">'],
    ['the class of a spread at its place by name', 'div', [
      ['setAttrs', [{ id: 'x', class: 'a  b', 'aria-label': 'l' }], undefined, []],
    ], '<div aria-label="l" class="a b" id="x"></div>'],
    ['the class of a spread last', 'div', [['setAttrs', [{ 'aria-label': 'l', class: 'a' }], undefined, []]],
      '<div aria-label="l" class="a"></div>'],
    ['the class of a spread alone', 'div', [['setAttrs', [{ class: 'a' }], undefined, []]], '<div class="a"></div>'],
    ['a spread with no class leaves class="" alone', 'div', [
      ['set', 'class', ''], ['setAttrs', [{ id: 'x' }], undefined, ['class']],
    ], '<div class="" id="x"></div>'],
    ['a spread over a literal class merges tokens', 'div', [
      ['set', 'class', 'base'], ['setAttrs', [{ class: 'extra base' }], undefined, []],
    ], '<div class="base extra"></div>'],
    ['class: tokens behind the static ones', 'div', [
      ['set', 'class', 'a'], ['toggleClass', 'b', true], ['toggleClass', 'c', true], ['toggleClass', 'b', true],
    ], '<div class="a b c"></div>'],
    ['class: off takes the token out', 'div', [['set', 'class', 'a b'], ['toggleClass', 'a', false]], '<div class="b"></div>'],
    ['class: with no token left there is no attribute', 'div', [['set', 'class', 'a'], ['toggleClass', 'a', false]], '<div></div>'],
    ['class: none ever on', 'div', [['toggleClass', 'a', false]], '<div></div>'],
    ['a computed class swapped over a literal', 'div', [['set', 'class', 'x  y'], ['swapClass', 'y z', 'x']], '<div class="y z"></div>'],
    ['a computed class to nothing', 'div', [['set', 'class', 'x'], ['swapClass', '', 'x']], '<div></div>'],
    ['style: behind the static declarations', 'div', [['set', 'style', 'color: red'], ['setStyle', 'width', '3px']],
      '<div style="color: red; width: 3px"></div>'],
    ['style: off takes it out, nothing left is no attribute', 'div', [['setStyle', 'width', '3px'], ['setStyle', 'width', null]], '<div></div>'],
    ['style: an unsafe value', 'div', [['setStyle', 'background', 'url(javascript:x)']], '<div></div>'],
    ['style: a number', 'div', [['setStyle', 'opacity', 0.5]], '<div style="opacity: 0.5"></div>'],
    ['live checked true', 'input', [['live', 'checked', true]], '<input checked="">'],
    ['live checked false over a literal', 'input', [['set', 'checked', ''], ['live', 'checked', false]], '<input>'],
    ['live checked null', 'input', [['live', 'checked', null]], '<input>'],
    ['live checked undefined', 'input', [['live', 'checked', undefined]], '<input>'],
    ['live value text', 'input', [['live', 'value', 'Ana "x"']], '<input value="Ana &quot;x&quot;">'],
    ['live value number', 'input', [['live', 'value', 42]], '<input value="42">'],
    ['live value empty', 'input', [['live', 'value', '']], '<input value="">'],
    ['live selected on an option', 'option', [['live', 'selected', true]], '<option selected=""></option>'],
    ['the order of a mixed tag', 'button', [
      ['set', 'type', 'button'], ['set', 'class', 'btn'], ['toggleClass', 'on', true],
      ['setAttrs', [{ 'aria-pressed': 'true', disabled: true }], undefined, ['type']],
      ['setStyle', 'color', 'red'], ['set', 'type', 'submit'],
    ], '<button type="submit" class="btn on" aria-pressed="true" disabled="" style="color: red"></button>'],
  ])('%s', (_name, tag, ops, expected) => {
    expect(tagOf(tag, ops)).toBe(expected);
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

describe('the shadow template', () => {
  interface ShadowCase {
    readonly attrs: Readonly<Record<string, string>>;
    readonly delegatesFocus?: boolean;
    readonly referenceTarget?: string;
    readonly clonable?: boolean;
    readonly serializable?: boolean;
  }

  function host(c: ShadowCase): string {
    const t = startTag('ui-x');
    for (const [k, v] of Object.entries(c.attrs)) t.set(k, v);
    const options: { -readonly [K in keyof ShadowInit]: ShadowInit[K] } = {};
    if (c.delegatesFocus !== undefined) options.delegatesFocus = c.delegatesFocus;
    if (c.referenceTarget !== undefined) options.referenceTarget = c.referenceTarget;
    if (c.clonable !== undefined) options.clonable = c.clonable;
    if (c.serializable !== undefined) options.serializable = c.serializable;
    return written((w) => {
      w.start(t);
      w.shadow(t, options);
      w.endShadow();
      w.raw('</ui-x>');
    });
  }

  const T = '<template shadowrootmode="open"';
  it.each<[string, ShadowCase, string]>([
    ['a host with no sheet adopts nothing', { attrs: { 'data-fud-id': '0' } },
      `<ui-x data-fud-id="0">${T}></template></ui-x>`],
    ['adopts the sheet its data-fud-adopt names', { attrs: { 'data-fud-id': '1', 'data-fud-adopt': 'ui-x' } },
      `<ui-x data-fud-id="1" data-fud-adopt="ui-x">${T} shadowrootadoptedstylesheets="ui-x"></template></ui-x>`],
    ['an adopt value escaped', { attrs: { 'data-fud-adopt': 'a"b&c' } },
      `<ui-x data-fud-adopt="a&quot;b&amp;c">${T} shadowrootadoptedstylesheets="a&quot;b&amp;c"></template></ui-x>`],
    ['delegates focus', { attrs: {}, delegatesFocus: true }, `<ui-x>${T} shadowrootdelegatesfocus></template></ui-x>`],
    ['explicitly false options write nothing', { attrs: {}, delegatesFocus: false, clonable: false, serializable: false },
      `<ui-x>${T}></template></ui-x>`],
    ['a reference target, escaped', { attrs: {}, referenceTarget: 'in"put' },
      `<ui-x>${T} shadowrootreferencetarget="in&quot;put"></template></ui-x>`],
    ['clonable and serializable', { attrs: {}, clonable: true, serializable: true },
      `<ui-x>${T} shadowrootclonable shadowrootserializable></template></ui-x>`],
    ['every flag, in order', {
      attrs: { 'data-fud-adopt': 'ui-x' }, delegatesFocus: true, referenceTarget: 'i', clonable: true, serializable: true,
    }, `<ui-x data-fud-adopt="ui-x">${T} shadowrootdelegatesfocus shadowrootclonable shadowrootserializable shadowrootreferencetarget="i" shadowrootadoptedstylesheets="ui-x"></template></ui-x>`],
    ['sheets as files: one link per sheet at the start, the attribute not written', {
      attrs: { role: 'group', 'data-fud-sheets': '/a.css  /b&c.css' },
    }, `<ui-x role="group">${T}><link rel="stylesheet" href="/a.css"><link rel="stylesheet" href="/b&amp;c.css"></template></ui-x>`],
    ['an empty data-fud-sheets writes no link', { attrs: { 'data-fud-sheets': '' } }, `<ui-x>${T}></template></ui-x>`],
  ])('%s', (_name, c, expected) => {
    expect(host(c)).toBe(expected);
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

describe('a <textarea> with a live value is its text', () => {
  it.each<[unknown, string]>([
    ['Ana', 'Ana'],
    ['\nsegunda', '\n\nsegunda'],
    ['\n', '\n\n'],
    [42, '42'],
    ['', ''],
    [true, ''],
    [false, ''],
    [null, ''],
    [undefined, ''],
    ['a < b & "c"', 'a &lt; b &amp; "c"'],
  ])('%j', (value, text) => {
    const [open, close] = statics('<textarea>', '</textarea>');
    const html = written((w) => {
      w.s(open!);
      w.textarea(value);
      w.s(close!);
    });
    expect(html).toBe(`<textarea>${text}</textarea>`);
  });
});

describe('a <select> with a live value marks its options', () => {
  /** One option: its attributes and its text, as static or as a hole. */
  interface Opt {
    readonly attrs?: Readonly<Record<string, string>>;
    readonly text: string;
    readonly hole?: boolean;
  }
  type Item = Opt | { readonly group: readonly Opt[] };

  function select(value: unknown, items: readonly Item[]): string {
    const [groupOpen, groupClose] = statics('<optgroup>', '</optgroup>');
    const writeOption = (w: HtmlWriter, o: Opt): void => {
      const t = startTag('option');
      for (const [k, v] of Object.entries(o.attrs ?? {})) t.set(k, v);
      w.start(t);
      if (o.hole === true) w.text(o.text);
      else if (o.text !== '') w.s(statics(o.text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;'))[0]!);
      w.endOption();
    };
    return written((w) => {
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
  }

  it.each<[string, unknown, readonly Item[], string]>([
    ['by value, over the selected the markup wrote', 'b', [
      { attrs: { value: 'a', selected: '' }, text: 'A' }, { attrs: { value: 'b' }, text: 'B' },
    ], '<select><option value="a">A</option><option value="b" selected="">B</option></select>'],
    ['through an optgroup, by the collapsed text of an option without value', 'dos palabras', [
      { text: 'x' }, { group: [{ text: '  dos \n palabras ' }] },
    ], '<select><option>x</option><optgroup><option selected="">  dos \n palabras </option></optgroup></select>'],
    ['by a text that is a hole', 'Ana', [{ text: 'Bea', hole: true }, { text: 'Ana', hole: true }],
      '<select><option>Bea</option><option selected="">Ana</option></select>'],
    ['by a text with what escaping changes, static and hole', 'a & <b>', [
      { text: 'a & <b>' }, { text: 'a & <b>', hole: true },
    ], '<select><option selected="">a &amp; &lt;b&gt;</option><option selected="">a &amp; &lt;b&gt;</option></select>'],
    ['a value no option holds marks none', 'zz', [{ attrs: { value: 'a', selected: '' }, text: 'A' }],
      '<select><option value="a">A</option></select>'],
    ['false marks none', false, [{ attrs: { value: 'a', selected: '' }, text: 'A' }], '<select><option value="a">A</option></select>'],
    ['null marks none', null, [{ attrs: { value: 'a', selected: '' }, text: 'A' }], '<select><option value="a">A</option></select>'],
    ['null is the empty value', null, [{ attrs: { value: '' }, text: '—' }, { text: '' }],
      '<select><option value="" selected="">—</option><option selected=""></option></select>'],
    ['a number', 2, [{ attrs: { value: '1' }, text: 'uno' }, { attrs: { value: '2' }, text: 'dos' }],
      '<select><option value="1">uno</option><option value="2" selected="">dos</option></select>'],
    ['true is the empty value', true, [{ attrs: { value: 'x' }, text: 'x' }, { attrs: { value: '' }, text: 'none' }],
      '<select><option value="x">x</option><option value="" selected="">none</option></select>'],
    ['non-ASCII text, retained whole', 'año ✓', [{ text: 'otro' }, { text: 'año ✓', hole: true }],
      '<select><option>otro</option><option selected="">año ✓</option></select>'],
    ['a list marks each of its values', ['a', 3], [{ attrs: { value: 'a' }, text: '1' }, { text: 'b' }, { text: '3' }],
      '<select><option value="a" selected="">1</option><option>b</option><option selected="">3</option></select>'],
    ['an empty list marks none', [], [{ attrs: { value: '' }, text: '—' }], '<select><option value="">—</option></select>'],
    ['two options that hold the value are both marked', 'a', [
      { attrs: { value: 'a' }, text: '1' }, { attrs: { value: 'a' }, text: '2' },
    ], '<select><option value="a" selected="">1</option><option value="a" selected="">2</option></select>'],
  ])('%s', (_name, value, items, expected) => {
    expect(select(value, items)).toBe(expected);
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

describe('the hydration slices', () => {
  type Fill = readonly [id: number, values: readonly unknown[], cells?: readonly { of: unknown; value?: unknown }[], ioc?: number];

  /** `claims` claimed in order, then filled by id. */
  function payload(claims: number, fills: readonly Fill[]): unknown {
    const w = htmlWriter(() => {});
    const ids = Array.from({ length: claims }, () => w.claim());
    expect(ids).toEqual(Array.from({ length: claims }, (_, i) => i));
    for (const [id, values, cells, ioc] of fills) w.state(id, values, cells, ioc);
    return w.hydrationState();
  }

  const signal = { kind: 'signal' };
  const callback = (): void => {};

  it.each<[string, number, readonly Fill[], unknown]>([
    ['no instance', 0, [], { offsets: [0], data: [] }],
    ['slices in id order, whatever order they are filled in', 3, [[2, ['c']], [0, ['a', 1]], [1, []]],
      { offsets: [0, 2, 2, 3], data: ['a', 1, 'c'] }],
    ['a claimed instance never filled keeps an empty slice', 2, [[1, ['b']]], { offsets: [0, 0, 1], data: ['b'] }],
    ['cells behind the props, the consumer holding the marker', 2, [
      [0, ['p'], [{ of: signal, value: 5 }]], [1, [signal]],
    ], { offsets: [0, 2, 3], data: ['p', 5, { $: [0, 1] }] }],
    ['a cell with no value is $f, its slot null', 2, [[0, [], [{ of: callback }]], [1, [callback]]],
      { offsets: [0, 1, 2], data: [null, { $f: [0, 0] }] }],
    ['a consumer filled before its owner still gets the marker', 2, [[1, [signal]], [0, [], [{ of: signal, value: 1 }]]],
      { offsets: [0, 1, 2], data: [1, { $: [0, 0] }] }],
    ['the container node last', 1, [[0, ['v'], [{ of: signal, value: 2 }], 7]], { offsets: [0, 3], data: ['v', 2, 7] }],
    ['instants as milliseconds, invalid as null, nested too', 1, [
      [0, [new Date(5), new Date(Number.NaN), { at: new Date(9), n: [new Date(1)] }]],
    ], { offsets: [0, 3], data: [{ $d: 5 }, { $d: null }, { at: { $d: 9 }, n: [{ $d: 1 }] }] }],
  ])('%s', (_name, claims, fills, expected) => {
    // As JSON: what goes out in `fud-state` is the payload serialized, instants included.
    expect(JSON.parse(JSON.stringify(payload(claims, fills)))).toEqual(expected);
  });

  it('an object with no prototype is walked as a plain one; a class instance is not', () => {
    const bare = Object.assign(Object.create(null) as Record<string, unknown>, { at: new Date(3) });
    class Box {
      constructor(readonly at: Date) {}
    }
    const box = new Box(new Date(4));
    const w = htmlWriter(() => {});
    w.state(w.claim(), [bare, box]);
    const [walked, kept] = w.hydrationState().data;
    expect(JSON.parse(JSON.stringify(walked))).toEqual({ at: { $d: 3 } });
    expect(kept).toBe(box);
  });

  it('state reads the id from the host’s start tag, and a host with none fills nothing', () => {
    const w = htmlWriter(() => {});
    const host = startTag('ui-x');
    host.set('data-fud-id', String(w.claim()));
    w.state(host, ['v']);
    w.state(startTag('ui-y'), ['lost']);
    expect(w.hydrationState()).toEqual({ offsets: [0, 1], data: ['v'] });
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
    const w = htmlWriter(() => {});
    w.state(w.claim(), ['x']);
    expect(w.hydrationPart()).toEqual({ first: 0, offsets: [0, 1], data: ['x'] });
    w.claim();
    w.state(w.claim(), ['z']);
    expect(w.hydrationPart()).toEqual({ first: 1, offsets: [0, 0, 1], data: ['z'] });
    expect(w.hydrationPart()).toEqual({ first: 3, offsets: [0], data: [] });
  });
});
