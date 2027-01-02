/** Who hydrates in one page: only the ones somebody moves, or the browser may create. */

import { describe, expect, it } from 'vitest';
import { emitComponentClientModule, emitComponentModule, emitRouteModule, hydratableTags, pageHydratableTags, resolveDocument, stillTags } from '../../src/emit/index.js';
import { memoryIo } from './_support.js';

const LAYOUT = '<!DOCTYPE html>\n<html lang="en">\n  <head>@RenderHead()</head>\n  <body>@RenderBody()</body>\n</html>\n';
const links = (tags: readonly string[]): string => tags.map((t) => `<link rel="component" href="./${t}.fud">\n`).join('');
const component = (tag: string, code: string, view: string, uses: readonly string[] = []): string =>
  `${links(uses)}\n@code {\n${code}\n}\n\n<${tag}>\n  <template shadowrootmode="open">${view}</template>\n</${tag}>\n`;

/** An icon in a spinner in a button, as in a library: none does anything by itself. */
const LIBRARY = {
  '/x-icon.fud': component('x-icon', '  const { size } = props<{ size?: string }>();', '<i class:big=@(size === "lg")></i>'),
  '/x-spinner.fud': component('x-spinner', '  const { size } = props<{ size?: string }>();', '<x-icon .size=@size></x-icon>', ['x-icon']),
  '/x-button.fud': component(
    'x-button',
    '  const { label, loading = false } = props<{ label?: string; loading?: boolean }>();',
    '<button aria-label=@label>@if (loading) {<x-spinner></x-spinner>} else {<slot name="start"></slot>}<slot></slot></button>',
    ['x-spinner'],
  ),
  '/x-dialog.fud': component(
    'x-dialog',
    '  const { title, close = "Close" } = props<{ title: string; close?: string }>();\n  function dismiss() {}',
    '<h2>@title</h2><x-button .label=@close @click=@dismiss></x-button>',
    ['x-button'],
  ),
};

function page(code: string, view: string, uses: readonly string[], more: Record<string, string> = {}): { up: string[]; still: string[]; could: string[] } {
  const graph = resolveDocument(
    '/home.fud',
    memoryIo({ '/_layout.fud': LAYOUT, ...LIBRARY, ...more, '/home.fud': `<link rel="layout" href="./_layout.fud">\n${links(uses)}\n@code {\n${code}\n}\n\n${view}\n` }),
  ).value;
  return { up: [...pageHydratableTags(graph)].toSorted(), still: [...stillTags(graph)], could: [...hydratableTags(graph)].toSorted() };
}

const SIGNAL = "  import { signal } from '@fudic/core';\n  const busy = signal(false);\n  const name = signal(\"\");";

describe('who hydrates in a page', () => {
  it('a dialog comes up and its button does not, nor what the button would show while loading', () => {
    const { up, still, could } = page('', '<x-dialog .title="Hi"></x-dialog>', ['x-dialog']);
    expect(up).toEqual(['x-dialog']);
    expect(still).toEqual(['x-button', 'x-icon', 'x-spinner']);
    // The file rule says what it said: their chunks are still built, for the page that needs them.
    expect(could).toEqual(['x-button', 'x-dialog', 'x-icon', 'x-spinner']);
  });

  it('a prop that moves in the page is followed down to where it goes', () => {
    const { up } = page(SIGNAL, '<x-button .loading=@busy()></x-button>', ['x-button']);
    expect(up).toEqual(['x-button', 'x-icon', 'x-spinner']);
  });

  it('only the prop that moves counts: one the block does not read builds nothing', () => {
    const { up, still } = page(SIGNAL, '<x-button .label=@name()></x-button>', ['x-button']);
    expect(up).toEqual(['x-button']);
    expect(still).toEqual(['x-icon', 'x-spinner']);
  });

  it('it crosses a component that hands it on', () => {
    const { up } = page(SIGNAL, '<x-dialog .title="Hi" .close=@name()></x-dialog>', ['x-dialog']);
    expect(up).toEqual(['x-button', 'x-dialog']);
  });

  it('what the browser may create comes up with everything it renders', () => {
    const { up } = page(SIGNAL, '@if (busy()) {<x-dialog .title="Hi"></x-dialog>}', ['x-dialog']);
    expect(up).toEqual(['x-button', 'x-dialog', 'x-icon', 'x-spinner']);
  });

  it.each([
    ['a helper of its own, that may read anything', '  const { size } = props<{ size?: string }>();\n  function big() { return size; }\n  function go() {}', '<x-icon .size=@big(size) @click=@go></x-icon>'],
    ['a spread of something that moves', '  let row = { size: "lg" };\n  function go() { row = { size: "sm" }; }', '<p @click=@go></p><x-icon ...row></x-icon>'],
    ['a list', '  const { rows } = props<{ rows?: string[] }>();\n  function go() {}', '<p @click=@go></p>@foreach (const r of rows) key (r) {<x-icon></x-icon>}'],
  ])('%s still moves', (_, code, view) => {
    const { up } = page('', '<x-box></x-box>', ['x-box'], { '/x-box.fud': component('x-box', code, view, ['x-icon']) });
    expect(up).toContain('x-icon');
  });

  it('a page where nothing hydrates has nobody to keep still', () => {
    const { up, still } = page('', '<x-button .label="Hi"></x-button>', ['x-button']);
    expect(up).toEqual([]);
    expect(still).toEqual([]);
  });
});

describe('what the emit writes of it', () => {
  const FILES = { '/_layout.fud': LAYOUT, ...LIBRARY, '/home.fud': `<link rel="layout" href="./_layout.fud">\n${links(['x-dialog'])}\n<x-dialog .title="Hi"></x-dialog>\n` };
  const graph = resolveDocument('/home.fud', memoryIo(FILES)).value;
  const dialog = graph.components.get('x-dialog')!;

  it('the page says who stays before it paints, and is the only one that claims with no question', () => {
    const route = emitRouteModule(graph);
    expect(route).toContain('$w.keep(["x-button","x-icon","x-spinner"]);');
    expect(route.indexOf('$w.keep(')).toBeLessThan(route.indexOf('$w.claim()'));
    expect(route).not.toContain('comesUp');
  });

  it('a component asks for the child it would bring up only if somebody moved it', () => {
    expect(emitComponentModule(graph, dialog)).toContain('if ($w.comesUp("x-button")) ');
  });

  it('and hands it its values with care, because it may not be up', () => {
    expect(emitComponentClientModule(graph, dialog)).toContain('.u?.([, , (close)]);');
  });
});
