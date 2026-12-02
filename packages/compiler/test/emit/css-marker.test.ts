/**
 * SDD-89 §3.4, §3.6 and §4.3 — the page's one stylesheet at `fudic:css`, in the emit.
 *
 * Pruned (`pruneStyles`, what the build and the dev server do): the guide and every sheet of
 * the layout's and the route's heads join one, in cascade order, linked at the marker or in a
 * `<style>` there. Not pruned (a render with no host that prunes): the marker only fixes where
 * the sheets go, each as written. And the route's font hints, from the `<link rel="preload"
 * as="font">` of its heads.
 *
 * The pages are emitted and rendered, and the HTML read back.
 */

import { describe, expect, it } from 'vitest';
import {
  AssetLinker,
  emitLayoutModule,
  emitRouteModuleMapped,
  resolveDocument,
  type DocumentGraph,
  type EmitOptions,
} from '../../src/emit/index.js';
import { fontHintsOf, planPageSheets, type PageSheets } from '../../src/emit/page-sheets.js';
import { joinedSheetsExpr, mergeableSheet, mergedMedia } from '../../src/emit/parts.js';
import type { ElementNode } from '../../src/html/index.js';
import { drain, memoryIo, minimalSsr, pageModuleOf, parse } from './_support.js';

const SHEETS: Record<string, string> = {
  './guide.css': ':root { --ink: #111; }\nh1 { color: var(--ink); }\npre { tab-size: 2; }',
  './layout.css': '.l { margin: 0; }\n.unused { margin: 1px; }',
  './print.css': '.l { color: black; }',
  './route.css': '.r { padding: 0; }',
  './empty.css': '.nobody { x: 1; }',
  './fonts.css': '@font-face { font-family: "Brand"; src: url(./brand.woff2); }',
};

/** The layout with `head` before `@RenderHead()`. */
const LAYOUT = (head: string): string =>
  `<!DOCTYPE html>\n<html>\n<head>\n<meta charset="utf-8">\n${head}\n@RenderHead()\n</head>\n<body>@RenderBody()</body>\n</html>\n`;

const ROUTE = (head = '<link rel="stylesheet" href="./route.css">\n<style>.s { color: teal; }</style>'): string =>
  `<link rel="layout" href="./_layout.fud">\n<head>\n<title>T</title>\n${head}\n</head>\n<h1 class="l r s">x</h1>\n`;

function graphOf(layoutHead: string, routeHead?: string): DocumentGraph {
  return resolveDocument('/app/index.fud', memoryIo({ '/app/_layout.fud': LAYOUT(layoutHead), '/app/index.fud': ROUTE(routeHead) })).value;
}

interface Host {
  readonly options: EmitOptions;
  readonly copies: { spec: string; css: string }[];
}

/** A host that prunes, names every URL and publishes copies; `sheet: false` publishes none. */
function host(extra: Partial<EmitOptions> = {}, sheet = true): Host {
  const copies: { spec: string; css: string }[] = [];
  return {
    copies,
    options: {
      linkAssets: true,
      pruneStyles: true,
      assetUrl: (spec) => `/assets/${spec.replace(/^\.\//u, '')}`,
      assetText: (spec) => SHEETS[spec] ?? null,
      assetExists: (path) => !path.includes('missing'),
      ...(sheet
        ? {
            assetSheet: (spec: string, css: string) => {
              copies.push({ spec, css });
              return `/assets/${spec.replace(/^\.\//u, '').replace(/\.css$/u, '')}-H.css`;
            },
          }
        : {}),
      guides: [{ spec: './guide.css', sheet: { css: SHEETS['./guide.css']!, regions: [], files: ['./guide.css'], diagnostics: [] } }],
      ...extra,
    } as EmitOptions,
  };
}

function linkerOf(options: EmitOptions): AssetLinker {
  return new AssetLinker(options.linkAssets ?? false, options.assetExists, options.assetUrl, options.assetText, options.assetSheet);
}

function plan(graph: DocumentGraph, options: EmitOptions): PageSheets {
  const out = planPageSheets(graph, options, linkerOf(options));
  if (out === null) throw new Error('no plan');
  return out;
}

const NONCE = ' nonce="N"';
const evaluate = (expr: string): string => new Function('$nonce', `return ${expr};`)(NONCE) as string;

async function render(graph: DocumentGraph, options: EmitOptions): Promise<string> {
  const page = await pageModuleOf(graph, options);
  return drain(page({}, minimalSsr()));
}

const headOf = (html: string): string => html.slice(html.indexOf('<head>'), html.indexOf('</head>'));

describe('pruned: the page has one sheet (criterion 18)', () => {
  const MARKER = '<link rel="stylesheet" href="fudic:css">\n<link rel="stylesheet" href="./layout.css">';

  it('fudic:css: one <link> to the joined copy, named after the route; the guide, the layout, the route, its <style>', () => {
    const h = host();
    const sheets = plan(graphOf(MARKER), h.options);
    expect(sheets.guide).toBeNull();
    expect(evaluate(sheets.css!)).toBe('<link rel="stylesheet" href="/assets/index-H.css">');
    const joined = h.copies.find((c) => c.spec === './index.css')!.css;
    const order = ['--ink', '.l', '.r', '.s'].map((n) => joined.indexOf(n));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(joined).not.toContain('tab-size');
    expect(joined).not.toContain('unused');
    // Each joined sheet writes nothing where it was.
    expect([...sheets.layout.values()].map(evaluate)).toEqual(['']);
    expect(sheets.hints[0]).toEqual({ href: '/assets/index-H.css', rel: 'preload', as: 'style' });
    expect(sheets.needs).toEqual([]);
  });

  it('fudic:css?inline: a <style> with the nonce, and the need of an inline style', () => {
    const sheets = plan(graphOf(MARKER.replace('fudic:css', 'fudic:css?inline')), host().options);
    const out = evaluate(sheets.css!);
    expect(out.startsWith('<style nonce="N">')).toBe(true);
    expect(out).toContain('.r{padding:0;}');
    expect(sheets.hints.some((hint) => hint.as === 'style')).toBe(false);
    expect(sheets.needs).toEqual([{ loads: 'inline-style', piece: "the page's stylesheet" }]);
  });

  it('fudic:css with no host that publishes copies: a <style> too', () => {
    const sheets = plan(graphOf(MARKER), host({}, false).options);
    expect(evaluate(sheets.css!).startsWith('<style nonce="N">')).toBe(true);
  });

  it('a page whose sheets keep nothing writes nothing at the marker', () => {
    const h = host({ guides: [] });
    const sheets = plan(graphOf('<link rel="stylesheet" href="fudic:css">\n<link rel="stylesheet" href="./empty.css">', ''), h.options);
    expect(evaluate(sheets.css!)).toBe('');
    expect(sheets.hints).toEqual([]);
  });

  it('criterion 19: media becomes @media; a title, another origin and public/ stay apart, in their place', () => {
    const head =
      '<link rel="stylesheet" href="fudic:css">\n' +
      '<link rel="stylesheet" href="./print.css" media="print">\n' +
      '<link rel="stylesheet" href="./layout.css" title="Alt">\n' +
      '<link rel="stylesheet" href="https://cdn.example/x.css">\n' +
      '<link rel="stylesheet" href="/public.css">';
    const h = host();
    const sheets = plan(graphOf(head), h.options);
    expect(h.copies.find((c) => c.spec === './index.css')!.css).toMatch(/@media print \{\n\.l\{color:black;\}\n\}/u);
    const apart = [...sheets.layout.values()].map(evaluate).filter((e) => e !== '');
    expect(apart).toEqual(['<link rel="stylesheet" href="/assets/layout-H.css" title="Alt">']);
    expect(sheets.hints.map((hint) => hint.href)).toEqual([
      '/assets/index-H.css',
      '/assets/layout-H.css',
      'https://cdn.example/x.css',
      '/public.css',
    ]);
  });

  it('the guide\'s icon goes with the sheet when no head links one', () => {
    const graph = graphOf(MARKER);
    expect(evaluate(plan(graph, host({ icon: './logo.svg' }).options).css!)).toBe(
      '<link rel="stylesheet" href="/assets/index-H.css"><link rel="icon" href="/assets/logo.svg">',
    );
    const linked = graphOf(`${MARKER}\n<link rel="icon" href="/mine.png">`);
    expect(plan(linked, host({ icon: './logo.svg' }).options).css!).not.toContain('logo');
    // An icon the host does not name, as written.
    const unnamed = plan(graph, host({ icon: 'logo.svg', linkAssets: false }).options).css!;
    expect(evaluate(unnamed)).toContain('<link rel="icon" href="logo.svg">');
  });

  it('a sheet that stays apart and travels inline still needs the nonce of an embedded sheet', () => {
    const sheets = plan(graphOf(`${MARKER}\n<link rel="stylesheet" href="./print.css?inline" title="Print">`), host().options);
    const apart = [...sheets.layout.values()].map(evaluate).filter((e) => e !== '');
    expect(apart).toHaveLength(1);
    expect(apart[0]).toMatch(/^<style nonce="N"[^>]*>\.l\{color:black;?\}<\/style>$/u);
    expect(sheets.needs.length).toBeGreaterThan(0);
  });

  it('the icon with a route that has no <head> of its own', () => {
    const graph = resolveDocument(
      '/app/index.fud',
      memoryIo({ '/app/_layout.fud': LAYOUT(MARKER), '/app/index.fud': '<link rel="layout" href="./_layout.fud">\n<p class="l">x</p>\n' }),
    ).value;
    expect(evaluate(plan(graph, host({ icon: './logo.svg' }).options).css!)).toContain('<link rel="icon" href="/assets/logo.svg">');
  });

  it('without the marker nothing changes: the guide on its own, each sheet in its place', () => {
    const sheets = plan(graphOf('<link rel="stylesheet" href="./layout.css">'), host().options);
    expect(sheets.css).toBeNull();
    expect(sheets.guide).not.toBeNull();
    expect([...sheets.layout.values()].map(evaluate)).toEqual(['<link rel="stylesheet" href="/assets/layout-H.css">']);
  });

  it('rendered: the layout writes the route\'s sheet at the marker, and the route its own head', async () => {
    const graph = graphOf(MARKER);
    const html = headOf(await render(graph, host().options));
    const at = html.indexOf('/assets/index-H.css');
    expect(at).toBeGreaterThan(html.indexOf('charset'));
    expect(at).toBeLessThan(html.indexOf('<title>'));
    expect(html).not.toContain('fudic:css');
    expect(html.match(/rel="stylesheet"/gu)).toHaveLength(1);
    expect(emitLayoutModule(graph, graph.layouts[0]!, host().options)).toContain('.css?.(');
  });
});

describe('not pruned: the marker only fixes the place (§4.3)', () => {
  const MARKER = '<link rel="stylesheet" href="fudic:css">\n<link rel="stylesheet" href="./layout.css">\n<style>.ls { margin: 0; }</style>';

  it('the guide, the layout\'s sheets and the route\'s, each as written, at the marker', async () => {
    const { pruneStyles: _, ...options } = host().options;
    const html = headOf(await render(graphOf(MARKER), options));
    const at = (needle: string): number => html.indexOf(needle);
    expect(html).not.toContain('fudic:css');
    expect(at('guide')).toBeGreaterThan(at('charset'));
    expect(at('layout.css')).toBeGreaterThan(at('guide'));
    expect(at('.ls{')).toBeGreaterThan(at('layout.css'));
    expect(at('route.css')).toBeGreaterThan(at('.ls{'));
    expect(at('.s{')).toBeGreaterThan(at('route.css'));
    expect(at('<title>')).toBeGreaterThan(at('.s{'));
    // Once each.
    expect(html.match(/layout\.css/gu)).toHaveLength(1);
    expect(html.match(/route\.css/gu)).toHaveLength(1);
  });

  it('a route with no <head> of its own: the guide and the layout\'s sheets only', async () => {
    const graph = resolveDocument(
      '/app/index.fud',
      memoryIo({ '/app/_layout.fud': LAYOUT(MARKER), '/app/index.fud': '<link rel="layout" href="./_layout.fud">\n<p>x</p>\n' }),
    ).value;
    const { pruneStyles: _, ...options } = host().options;
    const html = headOf(await render(graph, options));
    expect(html.indexOf('layout.css')).toBeGreaterThan(html.indexOf('guide'));
    expect(html).not.toContain('route.css');
  });

  it('a layout with the marker and no sheet of its own', async () => {
    const html = headOf(await render(graphOf('<link rel="stylesheet" href="fudic:css">', ''), {}));
    expect(html).not.toContain('fudic:css');
    expect(html).not.toContain('stylesheet');
  });
});

describe('mergeableSheet, mergedMedia and joinedSheetsExpr', () => {
  const linker = linkerOf(host().options);
  const head = (markup: string): ElementNode => {
    const doc = parse(LAYOUT(markup));
    if (doc.type !== 'layout-document') throw new Error('not a layout');
    return doc.head as unknown as ElementNode;
  };
  const elements = (markup: string): ElementNode[] =>
    head(markup).children.filter((c): c is ElementNode => c.type === 'element' && c.name !== 'meta');

  it('a <style> joins unless an attribute interpolates; a <link> with rel, href and media only, and prunable', () => {
    const [style, bound, plain, media, titled, cdn, missing] = elements(
      '<style>a{}</style><style media="@(x)">b{}</style>' +
        '<link rel="stylesheet" href="./layout.css"><link rel="stylesheet" href="./print.css" media="print">' +
        '<link rel="stylesheet" href="./layout.css" title="t"><link rel="stylesheet" href="https://cdn.example/x.css">' +
        '<link rel="stylesheet" href="./missing.css">',
    );
    expect([style, bound, plain, media, titled, cdn, missing].map((el) => mergeableSheet(el!, linker))).toEqual([
      true, false, true, true, false, false, false,
    ]);
    expect(mergedMedia(media!)).toBe('print');
    expect(mergedMedia(plain!)).toBeNull();
    expect(mergedMedia(style!)).toBeNull();
  });

  it('joinedSheetsExpr: the joined ones as written, the need of a <style>, nothing for none', () => {
    const source = LAYOUT('<style>a{}</style><link rel="stylesheet" href="./layout.css"><link rel="component" href="./x.fud">');
    const doc = parse(source);
    if (doc.type !== 'layout-document') throw new Error('not a layout');
    const joined = joinedSheetsExpr(source, doc.head as unknown as ElementNode, linker);
    expect(joined.joined.size).toBe(2);
    expect(evaluate(joined.expr)).toBe('<style nonce="N">a{}</style><link rel="stylesheet" href="/assets/layout.css">');
    expect(joined.needs.length).toBeGreaterThan(0);
    const none = joinedSheetsExpr(source, undefined, linker);
    expect(none).toEqual({ expr: "''", joined: new Set(), needs: [] });
    const onlyLink = parse(LAYOUT('<link rel="stylesheet" href="./layout.css">'));
    if (onlyLink.type !== 'layout-document') throw new Error('not a layout');
    expect(joinedSheetsExpr(LAYOUT('<link rel="stylesheet" href="./layout.css">'), onlyLink.head as unknown as ElementNode, linker).needs).toEqual([]);
  });
});

describe('the fonts the page preloads (§3.4, criterion 3)', () => {
  const FONTS =
    '<link rel="preload" href="./brand.woff2" as="font" type="font/woff2" crossorigin>\n' +
    '<link rel="preload" href="/public.woff2" as="font">\n' +
    '<link rel="preload" href="https://cdn.example/f.woff2" as="FONT" crossorigin="anonymous">\n' +
    '<link rel="preload" href="./missing.woff2" as="font">\n' +
    '<link rel="preload" href="./@(x).woff2" as="font">\n' +
    '<link rel="preload" as="font">\n' +
    '<link rel="preload" href="./a.css" as="style">\n' +
    '<link rel="icon" href="./favicon.svg">';

  it('each preload of a font of the heads, layout first, under the URL the page asks for; nothing else', () => {
    const graph = graphOf(FONTS, '<link rel="preload" href="./route.woff2" as="font" type="font/woff2" crossorigin>');
    expect(fontHintsOf(graph, linkerOf(host().options))).toEqual([
      { href: '/assets/brand.woff2', rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: '' },
      { href: '/public.woff2', rel: 'preload', as: 'font' },
      { href: 'https://cdn.example/f.woff2', rel: 'preload', as: 'font', crossorigin: 'anonymous' },
      { href: '/assets/route.woff2', rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: '' },
    ]);
  });

  it('the route module carries them after its sheets', () => {
    const graph = graphOf(`<link rel="stylesheet" href="fudic:css">\n${FONTS}`);
    const out = emitRouteModuleMapped(graph, host().options);
    expect(out.hints?.[0]).toMatchObject({ as: 'style' });
    expect(out.hints?.filter((hint) => hint.as === 'font').map((hint) => hint.href)).toEqual([
      '/assets/brand.woff2',
      '/public.woff2',
      'https://cdn.example/f.woff2',
    ]);
  });

  it('AssetLinker.urlOf: the published URL of a file that is there, or null', () => {
    const linker = linkerOf(host().options);
    expect(linker.urlOf('./brand.woff2')).toBe('/assets/brand.woff2');
    expect(linker.urlOf('./missing.woff2')).toBeNull();
    expect(linker.urlOf('data:font/woff2;base64,AA')).toBeNull();
    expect(new AssetLinker(false, undefined, (s) => s).urlOf('./brand.woff2')).toBeNull();
    expect(new AssetLinker(true).urlOf('./brand.woff2')).toBeNull();
    // With no check of existence, any linkable file is asked for.
    expect(new AssetLinker(true, undefined, (s) => `/x/${s}`).urlOf('./brand.woff2')).toBe('/x/./brand.woff2');
  });

  it('a route with no head of its own still reads the layout\'s', () => {
    const graph = resolveDocument(
      '/app/index.fud',
      memoryIo({ '/app/_layout.fud': LAYOUT(FONTS), '/app/index.fud': '<link rel="layout" href="./_layout.fud">\n<p>x</p>\n' }),
    ).value;
    expect(fontHintsOf(graph, linkerOf(host().options))).toHaveLength(3);
  });
});
