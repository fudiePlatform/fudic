/**
 * SDD-84 §3.4 and §4.7 — what the emit puts in a page that a CSP has to let in, and the nonce on it.
 *
 * Every place that writes something inline, or a script of the app, records its need in the output
 * of the compilation, declared beside the code that writes it; the build compares them with
 * `page.headers`. And everything the parser meets under `'strict-dynamic'` carries the response's
 * nonce: the runtime's tags, each `modulepreload`, and the author's own scripts and import map —
 * never JSON-LD, which nothing runs.
 */

import { describe, expect, it } from 'vitest';
import { GESTURE_LISTENER, TRUSTED_TYPES_NEEDS } from '@fudic/dom';
import {
  emitComponentClientModuleMapped,
  emitLayoutModuleMapped,
  emitRouteClientModuleMapped,
  emitRouteModuleMapped,
  resolveComponents,
  resolveDocument,
  type EmitOptions,
} from '../../src/emit/index.js';
import type { CspNeed } from '@fudic/config';
import { HEAD_NEEDS, headScriptNeeds, runtimeFormOf, runtimeNeeds, uniqueNeeds } from '../../src/emit/parts.js';
import { POLYFILL_NEEDS } from '../../src/emit/polyfill.js';
import { drain, memoryIo, pageIo, pageModuleOf, parse } from './_support.js';
import type { ElementNode } from '../../src/html/index.js';

/** A styled component that hydrates: the polyfill, a style module and the runtime. */
const COUNTER = [
  '@code { const n = signal(0); }',
  '<head><style>p { color: red; }</style></head>',
  '<x-count><template shadowrootmode="open"><p @click=@(() => n.set(n() + 1))>@n()</p></template></x-count>',
].join('\n');

/**
 * A route composing the counter, and its layout, whose head is `head`: every page links a layout
 * since SDD-88, and the head of the document (its scripts, its runtime marker) is the layout's.
 */
function page(head: string): Record<string, string> {
  return {
    '/_layout.fud': ['<!DOCTYPE html><html><head>', head, '@RenderHead()</head><body>@RenderBody()</body></html>'].join('\n'),
    '/home.fud': ['<link rel="layout" href="./_layout.fud">', '<link rel="component" href="./x-count.fud">', '<x-count></x-count>'].join('\n'),
  };
}

/** The graph of `/home.fud` among `files`, its layout included. */
function routeGraph(files: Record<string, string>) {
  return resolveDocument('/home.fud', memoryIo(files)).value;
}

/** What the route and its layout record, each on its own. */
function needsOf(files: Record<string, string>, options: EmitOptions = {}): { route: readonly CspNeed[]; layout: readonly CspNeed[] } {
  const graph = routeGraph(files);
  return {
    route: emitRouteModuleMapped(graph, options).needs,
    layout: emitLayoutModuleMapped(graph, graph.layouts[0]!, options).needs,
  };
}

const RUNTIME = { boot: '/boot.js', main: '/main.js', pieces: ['/p1.js', '/p2.js'], inline: 'go()' };

describe('the nonce on everything the parser meets (§4.7)', () => {
  it('the runtime, its boot, each modulepreload and the import map carry it; JSON-LD does not', async () => {
    const files = {
      ...page(
        [
          '<script type="importmap">{"imports":{}}</script>',
          '<script type="application/ld+json">{"@type":"Thing"}</script>',
          '<script src="fudic:runtime"></script>',
        ].join('\n'),
      ),
      '/x-count.fud': COUNTER,
    };
    const render = await pageModuleOf(routeGraph(files));
    const html = await drain(render({}, { ...pageIo(), nonce: 'N0', runtime: RUNTIME }));
    expect(html).toContain('<script nonce="N0" type="importmap">{"imports":{}}</script>');
    expect(html).toContain('<script type="application/ld+json">');
    expect(html).toContain('<script type="module" nonce="N0" src="/boot.js"></script>');
    // What starts the capturer carries no priority of its own; with nothing raised at load, no
    // low preload either.
    expect(html).toContain('<link rel="modulepreload" nonce="N0" href="/p1.js"><link rel="modulepreload" nonce="N0" href="/p2.js">');
    expect(html).not.toContain('fetchpriority');
    // What the page raises at load follows, at low priority and with the nonce, before `main`.
    const later = await drain(render({}, { ...pageIo(), nonce: 'N0', runtime: { ...RUNTIME, later: ['/h/x.js'] } }));
    expect(later).toContain(
      '<link rel="modulepreload" nonce="N0" href="/p2.js"><link rel="modulepreload" fetchpriority="low" nonce="N0" href="/h/x.js"><script type="module" nonce="N0" src="/main.js">',
    );
    expect(html).toContain('<script type="module" nonce="N0" src="/main.js"></script>');
    // The page's own inline things, as before.
    expect(html).toContain('<script nonce="N0">');
    expect(html).toContain('<style type="module" nonce="N0" specifier="x-count">');
    // Without a nonce, not a trace of one (criterion 15).
    const plain = await drain(render({}, { ...pageIo(), runtime: RUNTIME }));
    expect(plain).not.toContain('nonce');
    expect(plain).toContain('<script type="module" src="/main.js"></script>');
  });

  it('a script in the BODY of the page carries it as in the head (finding 97)', async () => {
    const files = {
      ...page(''),
      '/home.fud': [
        '<link rel="layout" href="./_layout.fud">',
        '<p>x</p>',
        '<script type="module" src="/hello.js"></script>',
        '<script type="application/ld+json">{"@type":"Thing"}</script>',
      ].join('\n'),
    };
    const render = await pageModuleOf(routeGraph(files));
    const html = await drain(render({}, { ...pageIo(), nonce: 'N2' }));
    expect(html).toContain('<script type="module" src="/hello.js" nonce="N2"></script>');
    // JSON-LD is read, never run: no nonce, as in the head.
    expect(html).toContain('<script type="application/ld+json">');
    const plain = await drain(render({}, pageIo()));
    expect(plain).not.toContain('nonce');
  });

  it('an inline script of the layout and of the route runs with its body and the nonce (finding 50)', async () => {
    const files = {
      ...page('<script>document.documentElement.dataset.a = "1";</script>'),
      '/home.fud': [
        '<link rel="layout" href="./_layout.fud">',
        '<head><script>window.b = 2 < 3;</script></head>',
        '<p>x</p>',
        '<script>window.c = "@x";</script>',
      ].join('\n'),
    };
    const render = await pageModuleOf(routeGraph(files));
    const html = await drain(render({}, { ...pageIo(), nonce: 'N3' }));
    expect(html).toContain('<script nonce="N3">document.documentElement.dataset.a = "1";</script>');
    expect(html).toContain('<script nonce="N3">window.b = 2 < 3;</script>');
    // The body as written: not escaped, and a `@` is the character, never Razor.
    expect(html).toContain('<script nonce="N3">window.c = "@x";</script>');
  });

  it('a script of the head with an interpolated attribute carries it too', async () => {
    // The interpolated head is the route's own: the layout's head reads no `data`.
    const files = {
      ...page(''),
      '/home.fud': [
        '<link rel="layout" href="./_layout.fud">',
        '<link rel="component" href="./x-count.fud">',
        '<head><script src="/a.js" data-v="@data.v"></script>\n<meta name="x" content="@data.v"></head>',
        '<x-count></x-count>',
      ].join('\n'),
      '/x-count.fud': COUNTER,
    };
    const render = await pageModuleOf(routeGraph(files));
    const html = await drain(render({ v: '1' }, { ...pageIo(), nonce: 'N1' }));
    expect(html).toContain('<script src="/a.js" data-v="1" nonce="N1"></script>');
    expect(html).toContain('<meta name="x" content="1">');
  });

  it('the inline runtime carries it, and records the need of a script inside the page', () => {
    const { route, layout } = needsOf({ ...page('<script src="fudic:runtime?inline"></script>'), '/x-count.fud': COUNTER });
    // The route writes the runtime in its layout's marker, and the polyfill and the style
    // modules of its components; the layout writes nothing inline of its own.
    expect(route).toEqual(uniqueNeeds([...POLYFILL_NEEDS, ...HEAD_NEEDS.styleModules, ...HEAD_NEEDS.inlineRuntime]));
    expect(layout).toEqual([]);
  });
});

describe('the listener of the gestures is only in a page with state', () => {
  /** The `<head>` and `<body>` of `/home.fud` with the component `x-count`, on a layout that asks for the runtime. */
  const htmlWith = async (component: string, marker = 'fudic:runtime'): Promise<string> => {
    const files = { ...page(`<script src="${marker}"></script>`), '/x-count.fud': component };
    return drain((await pageModuleOf(routeGraph(files)))({}, { ...pageIo(), runtime: { ...RUNTIME, boot: '' } }));
  };
  const STILL = [
    "@code { const name = 'Ana'; }",
    '<x-count><template shadowrootmode="open"><a href="/x">@name</a><button type="button">x</button></template></x-count>',
  ].join('\n');

  it.each(['fudic:runtime', 'fudic:runtime?inline'])('with %s: a signal brings it, once; without one, not one byte of script', async (marker) => {
    expect((await htmlWith(COUNTER, marker)).split(GESTURE_LISTENER)).toHaveLength(2);
    const still = await htmlWith(STILL, marker);
    expect(still).toContain('Ana');
    expect(still).not.toContain('<script');
  });
});

describe('what each writer records (§3.4)', () => {
  it('a route and its layout: the scripts, the runtime, the polyfill and the style modules, each once', () => {
    const { route, layout } = needsOf({
      ...page(
        [
          '<script type="importmap">{}</script>',
          '<script type="application/ld+json">{}</script>',
          '<script src="/a.js"></script>',
          '<script type="module" src="/b.js"></script>',
          '<script type="text/plain">x</script>',
          '<style>body { margin: 0; }</style>',
          '<script src="fudic:runtime"></script>',
        ].join('\n'),
      ),
      '/x-count.fud': COUNTER,
    });
    expect(route).toEqual([...POLYFILL_NEEDS, ...HEAD_NEEDS.styleModules, ...HEAD_NEEDS.runtime]);
    // The module one is loaded as written: a script, and no policy of its own (SDD-93 task 31).
    expect(layout).toEqual([...HEAD_NEEDS.importMap, ...HEAD_NEEDS.headScript, ...HEAD_NEEDS.headModule, ...HEAD_NEEDS.headStyle]);
  });

  it('a route with nothing inline and nothing to hydrate needs nothing', () => {
    const { route, layout } = needsOf({
      ...page('<title>t</title>'),
      '/home.fud': '<link rel="layout" href="./_layout.fud">\n<p>x</p>',
    });
    expect(route).toEqual([]);
    expect(layout).toEqual([]);
  });

  it('an embedded stylesheet written inside the layout needs the nonce of a style', () => {
    const options: EmitOptions = { linkAssets: true, assetExists: () => true, assetText: () => 'p { color: red }' };
    const { route, layout } = needsOf(
      { ...page('<link rel="stylesheet" href="./t.css?inline">'), '/home.fud': '<link rel="layout" href="./_layout.fud">\n<p>x</p>' },
      options,
    );
    expect(layout).toEqual(HEAD_NEEDS.embeddedSheet);
    expect(route).toEqual([]);
  });

  it('a route records the form of its layout’s marker, and the layout what its own head writes', () => {
    const route = ['<link rel="layout" href="./l.fud">', '@code { const n = signal(1); }', '<output>@n()</output>'].join('\n');
    const layoutOf = (marker: string): string =>
      ['<!DOCTYPE html><html><head>', marker, '<style>body { margin: 0; }</style>', '@RenderHead()</head>', '<body>@RenderBody()</body></html>'].join('\n');
    for (const [marker, needs] of [
      ['<script src="fudic:runtime"></script>', HEAD_NEEDS.runtime],
      ['<script src="fudic:runtime?inline"></script>', HEAD_NEEDS.inlineRuntime],
      ['<title>t</title>', []],
    ] as const) {
      const graph = resolveDocument('/r.fud', memoryIo({ '/r.fud': route, '/l.fud': layoutOf(marker) })).value;
      // A built route, so it claims an id and carries the runtime that reads it.
      expect(emitRouteModuleMapped(graph, { routeName: 'r' }).needs).toEqual(needs);
      expect(emitLayoutModuleMapped(graph, graph.layouts[0]!).needs).toEqual(HEAD_NEEDS.headStyle);
    }
  });

  it('a layout with a script of its own reads the nonce, and one without reads none', () => {
    const route = '<link rel="layout" href="./l.fud">\n<p>x</p>';
    const layoutWith = (head: string): string => {
      const layout = `<!DOCTYPE html><html><head>${head}@RenderHead()</head><body>@RenderBody()</body></html>`;
      const graph = resolveDocument('/r.fud', memoryIo({ '/r.fud': route, '/l.fud': layout })).value;
      return emitLayoutModuleMapped(graph, graph.layouts[0]!).code;
    };
    const own = layoutWith('<script src="/a.js"></script>');
    expect(own).toContain("const $nonce = io.nonce ? ' nonce=\"' + io.nonce + '\"' : '';");
    expect(own).toContain('"<script" + $nonce + " src=\\"/a.js\\"></script>"');
    // The marker is the route's slot, written in the route's module: nothing to read here.
    expect(layoutWith('<script src="fudic:runtime"></script>')).not.toContain('const $nonce');
  });

  it('a route’s own head contributions record theirs', () => {
    const route = ['<link rel="layout" href="./l.fud">', '<head><script src="/x.js"></script></head>', '<p>x</p>'].join('\n');
    const layout = '<!DOCTYPE html><html><head>@RenderHead()</head><body>@RenderBody()</body></html>';
    const graph = resolveDocument('/r.fud', memoryIo({ '/r.fud': route, '/l.fud': layout })).value;
    expect(emitRouteModuleMapped(graph).needs).toEqual(HEAD_NEEDS.headScript);
  });

  it('a <script> of the body records its need too, in a route, its sections and its layout: it carries the nonce (finding 97)', () => {
    const src = { loads: 'script', piece: 'a <script src> of the body' };
    const inline = { loads: 'inline-script', piece: 'a <script> of the body' };
    const route = [
      '<link rel="layout" href="./l.fud">',
      '<main><script type="module" src="/hello.js"></script></main>',
      '<script>go()</script>',
      '<script type="importmap">{}</script>',
      '<script type="application/ld+json">{}</script>',
      '@section aside { <script src="/aside.js"></script> }',
    ].join('\n');
    const layout =
      '<!DOCTYPE html><html><head>@RenderHead()</head><body>@RenderBody()@RenderSection("aside", false)<script src="/l.js"></script></body></html>';
    const graph = resolveDocument('/r.fud', memoryIo({ '/r.fud': route, '/l.fud': layout })).value;
    // In the order first met: the module of <main>, the inline script, the import map, the section's.
    expect(emitRouteModuleMapped(graph).needs).toEqual([
      { loads: 'script', piece: 'a <script type="module" src> of the body' },
      inline,
      ...HEAD_NEEDS.importMap,
      src,
    ]);
    expect(emitLayoutModuleMapped(graph, graph.layouts[0]!).needs).toEqual([src]);
  });
});

describe('the policy of Trusted Types, where the client paints HTML (§4.6)', () => {
  const client = (template: string, code = ''): readonly unknown[] => {
    const io = memoryIo({
      '/home.fud': '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./m.fud">\n',
      '/m.fud': `@code {\n${code}\n}\n<m-el>\n  <template shadowrootmode="open">${template}</template>\n</m-el>\n`,
    });
    const graph = resolveComponents('/home.fud', io);
    return emitComponentClientModuleMapped(graph, graph.components.get('m-el')!).needs;
  };

  it('an @raw that the client rewrites needs the policy’s name', () => {
    expect(client('<div>@raw(html())</div>', '  const html = signal("<b>x</b>");')).toEqual(TRUSTED_TYPES_NEEDS);
  });

  it('a form’s summary does too', () => {
    const form = "  import { f } from './user.form.js';";
    expect(client('<form control="@f"><div summary="@f"></div></form>', form)).toEqual(TRUSTED_TYPES_NEEDS);
  });

  it('and so does any chunk that carries a template: it is parsed through the policy (SDD-85 §4.7)', () => {
    const form = "  import { f } from './user.form.js';";
    expect(client('<input control="@f.title"><p error="@f.title"></p>', form)).toEqual(TRUSTED_TYPES_NEEDS);
    expect(client('<p @click=@(() => n.set(1))>@n()</p>', '  const n = signal(0);')).toEqual(TRUSTED_TYPES_NEEDS);
    // A view of nothing but a text it writes clones nothing, and paints no HTML at all.
    expect(client('@n()', '  const n = signal(0);')).toEqual([]);
  });

  it('a route’s client half that paints HTML needs it as well', () => {
    const layout = '<!DOCTYPE html><html><head>@RenderHead()</head><body>@RenderBody()</body></html>';
    const routed = (markup: string) =>
      resolveDocument('/r.fud', memoryIo({ '/r.fud': `<link rel="layout" href="./l.fud">\n${markup}`, '/l.fud': layout })).value;
    const graph = routed('@code { const h = signal("<i>x</i>"); }\n<div>@raw(h())</div>');
    expect(emitRouteClientModuleMapped(graph)!.needs).toEqual(TRUSTED_TYPES_NEEDS);
    const plain = routed('@code { const n = signal(1); }\n<output>@n()</output>');
    expect(emitRouteClientModuleMapped(plain)!.needs).toEqual([]);
  });
});

describe('the pieces of the decision', () => {
  /** The first element of a parsed layout's body. */
  const element = (markup: string): ElementNode =>
    (parse(`<!DOCTYPE html><html><head>${markup}</head><body>@RenderBody()</body></html>`) as unknown as {
      readonly head: ElementNode;
    }).head.children.find((c): c is ElementNode => c.type === 'element')!;

  it('headScriptNeeds reads the type: code, the import map, or nothing', () => {
    expect(headScriptNeeds(element('<script src="/a.js"></script>'))).toBe(HEAD_NEEDS.headScript);
    expect(headScriptNeeds(element('<script type="text/javascript" src="/a.js"></script>'))).toBe(HEAD_NEEDS.headScript);
    expect(headScriptNeeds(element('<script type="application/x-ecmascript" src="/a.js"></script>'))).toBe(HEAD_NEEDS.headScript);
    expect(headScriptNeeds(element('<script type="module" src="/a.js"></script>'))).toBe(HEAD_NEEDS.headModule);
    expect(headScriptNeeds(element('<script type="module">go()</script>'))).toBe(HEAD_NEEDS.headScript);
    // A module by URL is a script, and needs nothing else: no loader makes a policy for it.
    expect(HEAD_NEEDS.headModule).toEqual([{ loads: 'script', piece: 'a <script type="module" src> of the head' }]);
    expect(HEAD_NEEDS.runtime).toContainEqual(TRUSTED_TYPES_NEEDS[0]);
    expect(headScriptNeeds(element('<script type=" ImportMap ">{}</script>'))).toBe(HEAD_NEEDS.importMap);
    expect(headScriptNeeds(element('<script type="application/ld+json">{}</script>'))).toBeNull();
    expect(headScriptNeeds(element('<meta charset="utf-8">'))).toBeNull();
  });

  it('runtimeFormOf and runtimeNeeds', () => {
    expect(runtimeFormOf([element('<title>t</title>')])).toBeNull();
    expect(runtimeNeeds(false, 'file')).toEqual([]);
    expect(runtimeNeeds(true, null)).toEqual([]);
    expect(runtimeNeeds(true, 'file')).toBe(HEAD_NEEDS.runtime);
  });

  it('uniqueNeeds keeps each need once, in the order first met', () => {
    expect(uniqueNeeds([...HEAD_NEEDS.runtime, ...POLYFILL_NEEDS, ...HEAD_NEEDS.runtime])).toEqual([...HEAD_NEEDS.runtime, ...POLYFILL_NEEDS]);
  });
});

describe('the Service Worker registration (SDD-84 §4.6)', () => {
  it('needs a script and the fudic policy: it hands the worker URL through it', () => {
    expect(HEAD_NEEDS.boot).toEqual([
      { loads: 'script', piece: 'the Service Worker registration' },
      { loads: 'policy', policy: 'fudic', piece: 'the Trusted Types policy of fudic' },
    ]);
  });
});
