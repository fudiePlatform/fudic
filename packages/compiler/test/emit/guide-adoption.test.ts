/**
 * SDD-79 §4.9 — whether a component adopts the pieces of the guide its template needs
 * (`guideAdoptionDiagnostics`, over `templateSurface` as the editor reads a file alone and over
 * `shadowSurface` as the build reads the page), criteria 20–22 at the compiler's level; and the
 * `url()` of an adopted sheet read from its own file (§4.6, criterion 14).
 */

import { describe, expect, it } from 'vitest';
import {
  ancestorTagsAt,
  entryComponent,
  guideAdoptionDiagnostics,
  ownStyleCss,
  headingDiagnostics,
  resolveDocument,
  shadowSurface,
  templateSurface,
} from '../../src/emit/index.js';
import { projectCss } from '../../src/emit/project-styles.js';
import { rebaseUrls } from '../../src/css/index.js';
import type { GuidePiece } from '../../src/css/index.js';
import type { ComponentDocument } from '../../src/document/index.js';
import { remapDiagnostics } from '../../src/expand/index.js';
import type { ElementNode } from '../../src/html/index.js';
import { BARE_LAYOUT, memoryIo, parse } from './_support.js';

const PIECES: readonly GuidePiece[] = [
  { name: 'h1', path: './h1.css', css: ':where(h1) { margin: 0; }' },
  { name: 'button', path: './button.css', css: ':where(button) { padding: 0; }' },
  { name: 'ul', path: './ul.css', css: ':where(ul) > :where(li) { margin: 0; }' },
  { name: 'ol', path: './ol.css', css: ':where(ol) > :where(li) { margin: 0; }' },
  { name: 'cards', path: './cards.css', css: '.card { padding: 0; }' },
];

/** The root template of a component written with `body` inside it, and the source. */
function templateOf(body: string, adopt?: string): { template: ElementNode; source: string } {
  const attr = adopt === undefined ? '' : ` shadowrootadoptedstylesheets="${adopt}"`;
  const source = `<x-card>\n  <template shadowrootmode="open"${attr}>${body}</template>\n</x-card>\n`;
  const template = (parse(source) as ComponentDocument).template!;
  return { template, source };
}

function check(body: string, adopt?: string) {
  const { template, source } = templateOf(body, adopt);
  const found = guideAdoptionDiagnostics(template, PIECES, templateSurface(template.children));
  return found.map((d) => ({ code: d.code, at: source.slice(d.span.start, d.span.end), message: d.message }));
}

describe('FUD1440: a piece the template needs and does not adopt (criterion 20)', () => {
  it('over the tag of the first element of each kind', () => {
    const found = check('<button>a</button><p><button>b</button></p><ul><li>x</li><li>y</li></ul>');
    expect(found.map((f) => [f.code, f.at])).toEqual([
      ['FUD1440', 'button'],
      ['FUD1440', 'li'],
    ]);
  });

  it('an li needs the sheet of its own list, not of the other one', () => {
    expect(check('<ul><li>a</li></ul>', 'ul')).toEqual([]);
    const found = check('<ol><li>a</li></ol>', 'ul');
    // And `ul`, which styles only an li of a `<ul>`, styles nothing here.
    expect(found.map((f) => [f.code, f.at])).toEqual([['FUD1440', 'li'], ['FUD1441', 'ul']]);
    expect(found[0]!.message).toContain('"ol"');
    expect(found[0]!.message).not.toContain('"ul"');
  });

  it('nothing when it is adopted, in any branch', () => {
    expect(check('@if (x) {<h1>a</h1>} else {<button>b</button>}', 'h1 button')).toEqual([]);
  });

  it('inside a control branch, too', () => {
    expect(check('@if (x) {<button>a</button>}').map((f) => f.at)).toEqual(['button']);
  });
});

describe('FUD1441: an adopted piece that styles nothing (criteria 21, 22)', () => {
  it('over the name in the attribute', () => {
    const found = check('<p>x</p>', 'h1');
    expect(found.map((f) => [f.code, f.at])).toEqual([['FUD1441', 'h1']]);
  });

  it('not when the prune is not sure: a class written with an expression', () => {
    expect(check('<div class="@cls">x</div>', 'cards')).toEqual([]);
  });

  it('a class piece the template uses is used', () => {
    expect(check('<div class="card">x</div>', 'cards')).toEqual([]);
    expect(check('<div class="other">x</div>', 'cards').map((f) => f.code)).toEqual(['FUD1441']);
  });

  it('a name that is not a piece is not its business', () => {
    expect(check('<p>x</p>', 'theme')).toEqual([]);
  });

  it('nothing is unused when the surface cannot be known', () => {
    const { template } = templateOf('<p>x</p>', 'h1');
    expect(guideAdoptionDiagnostics(template, PIECES, null)).toEqual([]);
  });
});

describe('nothing to say', () => {
  it('without a template, or without pieces', () => {
    const { template } = templateOf('<h1>x</h1>');
    expect(guideAdoptionDiagnostics(undefined, PIECES, null)).toEqual([]);
    expect(guideAdoptionDiagnostics(template, [], templateSurface(template.children))).toEqual([]);
  });
});

describe('the surface of the build: snippets expanded (criterion 22)', () => {
  it('an h1 a snippet renders inside the component keeps the h1 piece', () => {
    const files = {
      '/app/x-card.fud':
        '<link rel="snippet" href="./parts.fud">\n' +
        '<x-card>\n  <template shadowrootmode="open" shadowrootadoptedstylesheets="h1">@render title()</template>\n</x-card>\n',
      '/app/parts.fud': '@snippet title() {\n  <h1>t</h1>\n}\n',
      '/app/_layout.fud': BARE_LAYOUT,
      '/app/index.fud': '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./x-card.fud">\n<x-card></x-card>\n',
    };
    const graph = resolveDocument('/app/index.fud', memoryIo(files)).value;
    const template = (graph.components.get('x-card')!.doc as ComponentDocument).template;
    expect(guideAdoptionDiagnostics(template, PIECES, shadowSurface(graph, 'x-card'))).toEqual([]);
  });
});

describe('markup a @render pulled in is not judged for FUD1440 (finding 54)', () => {
  const files = {
    '/app/x-card.fud':
      '<link rel="snippet" href="./parts.fud">\n' +
      '<x-card>\n  <template shadowrootmode="open">@render actions()<p><button>own</button></p></template>\n</x-card>\n',
    '/app/parts.fud': '@snippet actions() {\n  <a href="/">home</a><h2>t</h2><button>go</button>\n}\n',
  };

  it('what the snippet writes says nothing; what the component writes still does', () => {
    const graph = resolveDocument('/app/x-card.fud', memoryIo(files)).value;
    const own = entryComponent(graph)!;
    const pieces = [...PIECES, { name: 'a', path: './a.css', css: ':where(a) { color: red; }' }];
    const found = guideAdoptionDiagnostics(own.doc.template, pieces, null, graph.entryMap);
    expect(found.map((d) => [d.code, graph.entrySource.slice(d.span.start, d.span.end)])).toEqual([['FUD1440', 'button']]);
    expect(found[0]!.span.start).toBeGreaterThan(graph.entrySource.indexOf('<p>'));
    // Without the table every element is the template's, the snippet's `<a>` included.
    expect(guideAdoptionDiagnostics(own.doc.template, pieces, null).map((d) => d.message)).toEqual([
      expect.stringContaining('<a>'),
      expect.stringContaining('<button>'),
    ]);
    // Nor a heading the snippet writes.
    expect(headingDiagnostics(own.doc.template, own.doc.snippets, { map: graph.entryMap, entry: own.path })).toEqual([]);
  });
});

describe('a heading goes to the page (finding 59)', () => {
  it('FUD1445 over each h1-h6 of the template, at any depth, and FUD1440 does not offer its sheet', () => {
    const { template, source } = templateOf('<h1>a</h1>@if (x) {<div><H3>b</H3></div>}<header>c</header>');
    expect(headingDiagnostics(template, []).map((d) => [d.code, source.slice(d.span.start, d.span.end)])).toEqual([
      ['FUD1445', 'h1'],
      ['FUD1445', 'H3'],
    ]);
    expect(check('<h1>a</h1>')).toEqual([]);
  });

  it('nothing without a template', () => {
    expect(headingDiagnostics(undefined, [])).toEqual([]);
  });

  it("a heading in the component's own @snippet counts once, at its declaration, built or in the editor", () => {
    const source =
      '<x-card>\n  <template shadowrootmode="open">@render title("a")<p>b</p>@render title("c")</template>\n</x-card>\n' +
      '@snippet title(text: string) {\n  <h2>@text</h2>\n}\n';
    const graph = resolveDocument('/app/x-card.fud', memoryIo({ '/app/x-card.fud': source })).value;
    const own = entryComponent(graph)!;
    const built = headingDiagnostics(own.doc.template, own.doc.snippets, { map: graph.entryMap, entry: own.path });
    const placed = remapDiagnostics(built, graph.entryMap, own.path);
    expect(placed.map((d) => [d.code, d.file, source.slice(d.span.start, d.span.end)])).toEqual([['FUD1445', undefined, 'h2']]);
    expect(placed[0]!.span.start).toBeGreaterThan(source.indexOf('@snippet'));
    // The editor holds the file as written: the declaration, not its copies.
    const doc = graph.entryOrigin.document as ComponentDocument;
    expect(headingDiagnostics(doc.template, doc.snippets).map((d) => source.slice(d.span.start, d.span.end))).toEqual(['h2']);
  });
});

describe('ancestorTagsAt: the elements around an offset, nearest first', () => {
  it('inside the content of each, never the template; an element is not its own ancestor', () => {
    const { template, source } = templateOf('<ul><li>a</li></ul><p>x</p>');
    expect(ancestorTagsAt(template, source.indexOf('<li>') + 1)).toEqual(['ul']);
    expect(ancestorTagsAt(template, source.indexOf('a</li>') + 1)).toEqual(['li', 'ul']);
    expect(ancestorTagsAt(template, source.indexOf('<p>'))).toEqual([]);
  });

  it('a void element has no content to be inside of', () => {
    const { template, source } = templateOf('<p><img src="x.png"><b>y</b></p>');
    expect(ancestorTagsAt(template, source.indexOf('src='))).toEqual(['p']);
    expect(ancestorTagsAt(template, source.indexOf('y</b>') + 1)).toEqual(['b', 'p']);
  });
});

describe('the url() of an adopted sheet resolve from its file (§4.6, criterion 14)', () => {
  it('rebaseUrls writes each relative url() from the sheet\'s spec', () => {
    const css = 'select { background: url(./icons/arrow.svg), url("../x.png"), url(https://cdn/x.png), url(/abs.png), url(data:x); }';
    expect(rebaseUrls(css, '../libs/guide/select.css')).toBe(
      'select { background: url(../libs/guide/icons/arrow.svg), url("../libs/x.png"), url(https://cdn/x.png), url(/abs.png), url(data:x); }',
    );
  });

  it('projectCss rebases with a spec, and leaves the CSS as written without one', () => {
    const css = 'a { background: url(./i.svg); }';
    expect(projectCss({ specifier: 'a', css, spec: '../lib/a.css' })).toBe('a { background: url(../lib/i.svg); }');
    expect(projectCss({ specifier: 'a', css })).toBe(css);
  });
});

describe('FUD1440 and the component\'s own <style> (SDD-89 §3.9, criterion 24)', () => {
  const ownCheck = (body: string, own: string, adopt?: string) => {
    const { template, source } = templateOf(body, adopt);
    return guideAdoptionDiagnostics(template, PIECES, templateSurface(template.children), undefined, own).map((d) => [
      d.code,
      source.slice(d.span.start, d.span.end),
    ]);
  };

  it('an element its own <style> paints with a type selector in the subject lacks no piece', () => {
    expect(ownCheck('<button>a</button>', ':where(button) { padding: 0; }')).toEqual([]);
    expect(ownCheck('<ul><li>a</li></ul>', ':where(ul) > :where(li) { margin: 0; }')).toEqual([]);
  });

  it('a rule that paints something else, or names the tag only as an ancestor, does not count', () => {
    expect(ownCheck('<button>a</button>', '.x { padding: 0; }')).toEqual([['FUD1440', 'button']]);
    expect(ownCheck('<button>a</button>', 'button .x { padding: 0; }')).toEqual([['FUD1440', 'button']]);
    // An li of an <ol> is not painted by a rule for the li of a <ul>.
    expect(ownCheck('<ol><li>a</li></ol>', ':where(ul) > :where(li) { margin: 0; }')).toEqual([['FUD1440', 'li']]);
  });

  it('with no <style> of its own, as before', () => {
    expect(ownCheck('<button>a</button>', '')).toEqual([['FUD1440', 'button']]);
  });
});

describe('ownStyleCss', () => {
  const headOf = (source: string): ElementNode | undefined => (parse(source) as ComponentDocument).head as ElementNode | undefined;

  it('the text of the <style> of the component\'s <head>, or nothing', () => {
    const withStyle = '<head><style>button { padding: 0; }</style></head>\n<x-a>\n  <template shadowrootmode="open"></template>\n</x-a>\n';
    expect(ownStyleCss(headOf(withStyle), withStyle)).toBe('button { padding: 0; }');
    const noStyle = '<head><title>t</title></head>\n<x-a>\n  <template shadowrootmode="open"></template>\n</x-a>\n';
    expect(ownStyleCss(headOf(noStyle), noStyle)).toBe('');
    expect(ownStyleCss(undefined, '')).toBe('');
  });
});
