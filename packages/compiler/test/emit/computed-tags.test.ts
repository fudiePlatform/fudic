/**
 * SDD-95 criterion 4: the tags whose content is only known when painting give the same HTML the
 * tree gave. A component host with `role` and a reflected prop, a spread between explicit
 * attributes, `class:` and `style:` over a literal, an attribute written twice, a `<select>` with
 * a live value (an `<option>` without `value` chosen by its text), a `<textarea>` whose value
 * starts with a line break, and `@raw` trusted and not.
 *
 * The expected documents are what `main` rendered with `SsrDom` before the writer (2026-12-20),
 * byte for byte: this file fixes them so the writer cannot drift from them.
 */
import { describe, expect, it } from 'vitest';
import { resolveDocument } from '../../src/emit/resolve.js';
import { memoryIo, renderPageHtml, withLayout } from './_support.js';

const COMPONENT = [
  '@code {',
  '  const { variant, attrs, extra, on, w, v, txt, title } = props<{ variant?: unknown; attrs?: Record<string, unknown>; extra?: Record<string, unknown>; on?: boolean; w?: string; v?: string; txt?: string; title?: string }>();',
  "  const mark = (s) => ({ [Symbol.for('fudic.trustedHtml')]: s, fudicTrustedHtml: s });",
  '}',
  '<x-crit role="group" variant="@variant">',
  '  <template shadowrootmode="open">',
  '    <a id="i" ...attrs title="@title" ...extra rel="r">x</a>',
  '    <p class="lit" class:on="@on" style="color:red" style:width="@w">p</p>',
  '    <span data-x="1" title="t" data-x="2">s</span>',
  '    <select value="@v"><option value="a">A</option><option value="b">B</option><option>c</option></select>',
  '    <textarea value="@txt"></textarea>',
  "    <div>@raw(mark('<b>trusted</b> &amp; ok'))</div><div>@raw(title)</div>",
  '  </template>',
  '</x-crit>',
  '',
].join('\n');

const PAGE =
  '<link rel="layout" href="./_layout.fud">\n' +
  '<link rel="component" href="./x-crit.fud">\n' +
  '<head><title>t</title></head>\n' +
  '<x-crit .variant=@data.variant .attrs=@data.attrs .extra=@data.extra .on=@data.on .w=@data.w .v=@data.v .txt=@data.txt .title=@data.title></x-crit>\n';

const graph = resolveDocument('/home.fud', memoryIo(withLayout({ '/home.fud': PAGE, '/x-crit.fud': COMPONENT }))).value;

describe('tags computed when painting give the HTML of the tree (criterion 4)', () => {
  it('everything on: the reflected prop, the spreads, the class and the style, b selected, a leading line break', async () => {
    const html = await renderPageHtml(graph, {
      variant: 'hi',
      attrs: { 'data-a': '1', title: 'from-spread' },
      extra: { rel: 'over', hidden: true },
      on: true,
      w: '3px',
      v: 'b',
      txt: '\nhello',
      title: '<em>t</em>',
    });
    expect(html).toBe(
      '<!DOCTYPE html><html><head><title>t</title></head><body>' +
        '<x-crit role="group" variant="hi"><template shadowrootmode="open"> ' +
        '<a id="i" data-a="1" hidden="" title="<em>t</em>" rel="r">x</a> ' +
        '<p class="lit on" style="color:red; width: 3px">p</p> ' +
        '<span data-x="2" title="t">s</span> ' +
        '<select><option value="a">A</option><option value="b" selected="">B</option><option>c</option></select> ' +
        '<textarea>\n\nhello</textarea> ' +
        '<div><b>trusted</b> &amp; ok</div><div>&lt;em&gt;t&lt;/em&gt;</div> ' +
        '</template></x-crit></body></html>',
    );
  });

  it('everything off: no reflected prop, the literal class and style alone, an option chosen by its text', async () => {
    const html = await renderPageHtml(graph, {
      variant: null,
      attrs: { class: 'k' },
      extra: {},
      on: false,
      w: '',
      v: 'c',
      txt: 'plain',
      title: 'x"y',
    });
    expect(html).toBe(
      '<!DOCTYPE html><html><head><title>t</title></head><body>' +
        '<x-crit role="group"><template shadowrootmode="open"> ' +
        '<a id="i" class="k" title="x&quot;y" rel="r">x</a> ' +
        '<p class="lit" style="color:red">p</p> ' +
        '<span data-x="2" title="t">s</span> ' +
        '<select><option value="a">A</option><option value="b">B</option><option selected="">c</option></select> ' +
        '<textarea>plain</textarea> ' +
        '<div><b>trusted</b> &amp; ok</div><div>x"y</div> ' +
        '</template></x-crit></body></html>',
    );
  });
});
