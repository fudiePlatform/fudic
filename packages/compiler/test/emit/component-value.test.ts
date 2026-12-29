/**
 * `$value` on the tag of a component that is a control: the value of its field, through the host.
 */

import { describe, expect, it } from 'vitest';
import {
  componentValue,
  emitComponentClientModule,
  emitRouteClientModule,
  graphRegistry,

  resolveDocument,
} from '../../src/emit/index.js';
import type { ComponentDocument } from '../../src/document/index.js';
import { memoryIo, parse } from './_support.js';

const LAYOUT = '<!DOCTYPE html><html><head>@RenderHead()</head><body><main>@RenderBody()</main></body></html>';

const field = (html: string, code = '', attrs = 'formassociated shadowrootreferencetarget="f"'): string =>
  `${code === '' ? '' : `@code {\n  ${code}\n}\n`}<x-f><template shadowrootmode="open" ${attrs}>${html}</template></x-f>\n`;

const valueOf = (source: string) => componentValue(source, parse(source) as ComponentDocument);
const typeOf = (source: string): string => {
  const value = valueOf(source);
  return value === undefined ? 'none' : value.kind === 'value' ? value.type : value.kind;
};

describe('the value of a component', () => {
  it('is the one of the field its author named, wherever it is in the template', () => {
    expect(typeOf(field('<label><input id="f" type="checkbox"></label><input id="other">'))).toBe('boolean');
    expect(typeOf(field('<div>@if (true) { <input id="f"> }</div>'))).toBe('string');
    expect(typeOf(field('<input id="f" type="number">'))).toBe('number | null');
    expect(typeOf(field('<select id="f" multiple></select>'))).toBe('string[]');
    // The group of its radios: the one chosen, that the host answers.
    expect(typeOf(field('<fieldset id="f">@foreach (const x of ["a"]) key (x) { <input type="radio" value=@x> }</fieldset>'))).toBe('string');
    expect(typeOf(field('<fieldset id="f"><input></fieldset>'))).toBe('none');
    expect(valueOf(field('<input id="f" type="checkbox">'))).toMatchObject({ what: 'checked of the checkbox in <x-f>' });
  });

  it('is read through the host, and files and lists off the field, so no page pays for them without one', () => {
    const read = (html: string): string => {
      const value = valueOf(field(html));
      return value?.kind === 'value' ? value.read('$el') : '';
    };
    expect(read('<input id="f" type="checkbox">')).toBe('$el.checked');
    expect(read('<select id="f"></select>')).toBe('$el.value');
    expect(read('<select id="f" multiple></select>')).toBe('Array.from($el.shadowRoot.getElementById("f").selectedOptions, ($o) => $o.value)');
    expect(read('<input id="f" type="file">')).toBe('($el.shadowRoot.getElementById("f").files?.[0] ?? null)');
    expect(read('<input id="f" type="file" multiple>')).toBe('Array.from($el.shadowRoot.getElementById("f").files ?? [])');
  });

  it('is read off the type of the prop, when that is where its `type` comes from', () => {
    const typed = (type: string, attr = '@type'): string => typeOf(field(`<input id="f" type=${attr}>`, `const { type } = props<{ type?: ${type} }>();`));
    expect(typed('"text" | "email" | "password"')).toBe('string');
    expect(typed('"number"')).toBe('number | null');
    for (const mixed of ['"text" | "number"', '"number" | "range"', '"text" | "file"', '"submit"', 'string']) expect(typed(mixed)).toBe('dynamic');
    expect(typed('"text"', '"@(type)x"')).toBe('dynamic');
  });

  it('is none for a component that is not a control, or that names no field', () => {
    expect(typeOf(field('<input id="f">', '', 'shadowrootreferencetarget="f"'))).toBe('none');
    expect(typeOf(field('<input id="f">', '', 'formassociated'))).toBe('none');
    expect(typeOf(field('<button id="f">x</button>'))).toBe('none');
    expect(typeOf('<x-f></x-f>\n')).toBe('none');
  });
});

describe('a handler on its tag', () => {
  const graph = resolveDocument(
    '/page.fud',
    memoryIo({
      '/page.fud':
        '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./x-f.fud">\n<link rel="component" href="./x-box.fud">\n@code {\n  function save(on: boolean) { console.log(on); }\n}\n' +
        '<x-f @change=@save($value)></x-f><x-box></x-box>\n',
      '/_layout.fud': LAYOUT,
      '/x-f.fud': field('<input id="f" type="checkbox">'),
      '/x-box.fud':
        '<link rel="component" href="./x-f.fud">\n@code {\n  const rows = [1];\n  function mark(row: number, on: boolean) { console.log(row, on); }\n}\n' +
        '<x-box><template shadowrootmode="open"><ul @change=@mark(row, $value)>@foreach (const row of rows) key (row) { <li><x-f delegate:row></x-f></li> }</ul></template></x-box>\n',
    }),
  ).value;

  it('is given it, in a route and in a component, alone and delegated', () => {
    expect(emitRouteClientModule(graph)).toContain('($event) => { const $value = $event.currentTarget.checked; return save($value); }');
    expect(emitComponentClientModule(graph, graph.components.get('x-box')!)).toMatch(/const \$value = \$x\.checked; return mark\(\$z0\(\), \$value\);/u);
  });

  it('is known by the registry of the build, which says nothing of a tag it does not have', () => {
    const { fieldValue } = graphRegistry(graph);
    expect(fieldValue!('x-f')).toMatchObject({ type: 'boolean' });
    expect(fieldValue!('x-box')).toBeUndefined();
    expect(fieldValue!('x-none')).toBeUndefined();
  });
});

