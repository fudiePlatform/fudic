/**
 * What a layout, a route and a component emit in the places no other file asks about: an asset
 * and a snippet of the layout's own body, a layout that forgot where the head goes, a route whose
 * layout is not there, and a marked control of the page itself.
 */

import { describe, expect, it } from 'vitest';
import { emitComponentModule, emitLayoutModule, emitRouteModule, resolveComponents, resolveDocument, type EmitOptions } from '../../src/emit/index.js';
import type { SnippetModule } from '../../src/emit/snippets.js';
import { memoryIo } from './_support.js';

const LAYOUT = (head: string, body: string, links = ''): string =>
  `<!DOCTYPE html>\n<html>\n<head>\n${links}${head}</head>\n<body>${body}@RenderBody()</body>\n</html>\n`;
const PAGE = '<link rel="layout" href="./_layout.fud">\n<head><title>t</title></head>\n<p>x</p>\n';

const graphOf = (files: Record<string, string>) => resolveDocument('/p.fud', memoryIo({ '/p.fud': PAGE, ...files })).value;
function layoutOf(files: Record<string, string>, options: EmitOptions = {}): string {
  const graph = graphOf(files);
  return emitLayoutModule(graph, graph.layouts[0]!, options);
}

describe('a layout', () => {
  it('imports the asset its own markup names', () => {
    const code = layoutOf({ '/_layout.fud': LAYOUT('@RenderHead()', '<img src="./logo.png" alt="">') }, { linkAssets: true });
    expect(code).toContain('import __fudic_asset_0 from "./logo.png";');
  });

  it('imports the snippet its own markup renders, when the host makes a module of it', () => {
    const snippetModule: SnippetModule = () => 'fudic:snippet/1';
    const files = {
      '/ui.fud': '@snippet badge(label: string) { <b>@label</b> }',
      '/_layout.fud': LAYOUT('@RenderHead()', '@render badge("a")', '<link rel="snippet" href="./ui.fud">\n'),
    };
    expect(layoutOf(files, { snippetModule })).toMatch(/^import \$markup0 from "fudic:snippet\/1";$/mu);
  });

  it('with no @RenderHead() puts what the route brings at the end of its head', () => {
    const code = layoutOf({ '/_layout.fud': LAYOUT('<meta charset="utf-8">', '') });
    expect(code.indexOf('charset')).toBeGreaterThan(-1);
    expect(code.indexOf('.head();')).toBeGreaterThan(code.indexOf('charset'));
  });

  it('writes a <link> whose href has no value as it is', () => {
    expect(layoutOf({ '/_layout.fud': LAYOUT('<link rel="icon" href>@RenderHead()', '') }, { linkAssets: true })).toContain('<link rel=\\"icon\\" href>');
  });
});

it('a route whose layout is not there imports none', () => {
  expect(emitRouteModule(graphOf({}))).not.toContain('import { layout }');
});

it('a component imports the snippet it renders, when the host makes a module of it', () => {
  const graph = resolveComponents('/p.fud', memoryIo({
    '/p.fud': '<link rel="component" href="./x-a.fud">\n<x-p><template shadowrootmode="open"><x-a></x-a></template></x-p>\n',
    '/x-a.fud': '<link rel="snippet" href="./ui.fud">\n<x-a><template shadowrootmode="open">@render badge("a")</template></x-a>\n',
    '/ui.fud': '@snippet badge(label: string) { <b>@label</b> }',
  }));
  expect(emitComponentModule(graph, graph.components.get('x-a')!, { snippetModule: () => 'fudic:snippet/1' })).toContain('from "fudic:snippet/1";');
});

it('a control of the page that is a marked component is told apart from a plain element', () => {
  const page =
    '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./x-in.fud">\n@code {\n  import { f } from "./f.form";\n}\n' +
    '<form control=@f><x-in control=@f.a></x-in><p error=@f.a></p></form>\n';
  const files = {
    '/p.fud': page,
    '/_layout.fud': LAYOUT('@RenderHead()', ''),
    '/x-in.fud': '<x-in>\n  <template shadowrootmode="open" formassociated><input></template>\n</x-in>\n',
  };
  expect(emitRouteModule(graphOf(files))).toContain('x-in');
});
