/**
 * BUG-07: nothing the compiler emits as HTML goes through minification. The page is
 * produced by draining the render stream and written verbatim as an asset, so Vite never
 * sees it as HTML input — there is no stage to hook, not a missing option (§2.1).
 *
 * This file owns the acceptance criteria of BUG-07 about the page. It works on the HTML a
 * page module actually PRODUCES, not on the emitted source: what ships is the document, and
 * the document is what the criteria are about. The polyfill's own criteria (§6.1 minified and
 * not stale, §6.2 the same behaviour) live with its one copy, in `@fudic/ssr` (SDD-95 §4.8).
 */
import { describe, expect, it, beforeAll } from 'vitest';
import { join } from 'node:path';
import { STYLE_POLYFILL } from '@fudic/ssr';
import {
  resolveDocument,
  emitRouteModule,
  emitLayoutModule,
  emitComponentModule,
  type DocumentGraph,
} from '../../src/emit/index.js';
import { fixturesDir, fixtureIo, LINK_LAYOUT, memoryIo, renderPageHtml, withLayout } from './_support.js';

const graph: DocumentGraph = resolveDocument(join(fixturesDir, 'home.fud'), fixtureIo).value;

const PAGE_DATA = {
  title: 'Inicio',
  items: [{ id: '1', title: 'Primero', description: 'Desc', featured: true }],
};

/** The body of the one inline `<script>` of a page: the style-adoption polyfill. */
function inlineScript(html: string): string {
  const match = /<script[^>]*>([\s\S]*?)<\/script>/u.exec(html);
  return match?.[1] ?? '';
}

/**
 * The document with the CONTENT of every raw-text and preformatted element blanked out.
 *
 * The exclusion list of §6.3, applied once. `<script>` and `<style>` are raw text — the
 * CSS inside a `<style>` is BUG-08's and no HTML minifier reaches it — and `<pre>` and
 * `<textarea>` are the two elements whose whitespace is structural (§4.4).
 */
const RAW_TEXT = /<(script|style|pre|textarea)\b([^>]*)>[\s\S]*?<\/\1>/gu;
const skeletonOf = (html: string): string => html.replace(RAW_TEXT, '<$1$2></$1>');

describe('BUG-07 §6.1 — the page writes the minified polyfill inline', () => {
  it('is the renderer’s one copy, written whole into the page’s one inline <script>', async () => {
    // Whether that copy is minified and not stale is `@fudic/ssr`'s test; what the page owes is
    // to write exactly it.
    expect(inlineScript(await renderPageHtml(graph, PAGE_DATA))).toBe(STYLE_POLYFILL);
  });
});

describe('BUG-07 §4.2 — the document skeleton carries no whitespace', () => {
  let html = '';

  beforeAll(async () => {
    html = await renderPageHtml(graph, PAGE_DATA);
  });

  it('runs the doctype into <html> and <head> with nothing between them', () => {
    // The fixture's layout writes a bare `<html>`: the document is the layout's (SDD-88).
    expect(html.startsWith('<!DOCTYPE html><html><head>')).toBe(true);
    expect(html.endsWith('</html>')).toBe(true);
  });

  it('puts the head elements back to back: no indent, no newline', () => {
    expect(html).toContain('</head><body>');
    expect(html).toContain('</script><style type="module"');
    expect(html).toContain('</style><style type="module"');
    // The author's own head elements too — the `<meta>` the layout wrote and the route's
    // `<title>` its `@RenderHead()` puts after them.
    expect(html).toMatch(/<head><meta\b[^>]*><meta\b[^>]*><title>[^<]*<\/title>/u);
  });

  it('has no newline anywhere in the head, outside the raw-text elements', () => {
    // The whole reason this half is free: not one of these renders in any context, so
    // there is no `white-space` caution to take (§4.4 is about the body, not this). The
    // CSS inside the `<style>` elements still has its newlines — that is BUG-08, and this
    // BUG explicitly does not reach inside a raw-text element.
    const skeleton = skeletonOf(html);
    expect(skeleton.slice(0, skeleton.indexOf('<body>'))).not.toContain('\n');
  });
});

describe('BUG-07 §6.3–§6.5 — the markup collapses, and nothing disappears', () => {
  let html = '';

  beforeAll(async () => {
    html = await renderPageHtml(graph, PAGE_DATA);
  });

  it('§6.3 has no newline at all outside pre/textarea/script/style', () => {
    expect(skeletonOf(html)).not.toContain('\n');
  });

  it('§6.3 collapses every text NODE to at most one space per run', () => {
    // Stated per node, which is where it is true and provable. Two ADJACENT text nodes
    // can still put two spaces in the output — `@if` and `@foreach` split the text around
    // them into separate nodes — and that is deliberate:
    //
    //  - merging them means emptying one, and an empty text node does not survive the
    //    parser: that is the deletion §4.5 rules out, arrived at sideways;
    //  - it is not even decidable here. Whether the node before this one is emitted at
    //    all depends on a branch taken at RENDER time, not at compile time.
    //
    // The browser collapses across text nodes anyway, so the render is identical either
    // way. What is left is a handful of bytes, and the price of them is slot assignment.
    const sources = [
      emitRouteModule(graph),
      emitLayoutModule(graph, graph.layouts[0]!),
      ...[...graph.components.values()].map((c) => emitComponentModule(graph, c)),
    ];
    // The static text is in the static pieces: every run between two tags of every piece.
    const pieces = sources.flatMap((src) => {
      const table = /const \$S = statics\((.*)\);/u.exec(src);
      return table === null ? [] : (JSON.parse(`[${table[1]}]`) as string[]);
    });
    const texts = pieces.flatMap((piece) => piece.split(/<[^>]*>/u)).filter((text) => text.trim() !== '');
    expect(texts.length).toBeGreaterThan(0);
    for (const text of pieces.flatMap((piece) => piece.split(/<[^>]*>/u))) {
      expect(text).not.toMatch(/ {2,}/u);
      expect(text).not.toMatch(/[\t\n\f\r]/u);
    }
  });

  it('§6.5 keeps every text node: a whitespace run becomes one space, not nothing', () => {
    // The criterion that blinds §4.5. A whitespace-only node counts as assigned slot
    // content and defeats `:empty`; deleting it is observable and buys 0.4 % gzip.
    expect(html).toContain('<app-badge data-fud-adopt="app-badge">');
    // The light DOM of the badge and the space around it both survive.
    expect(html).toMatch(/<\/template>[^<]*Destacado/u);
  });

  it('§6.3 does not glue two custom elements together', () => {
    // An unknown tag is a custom element and its default `display` is `inline`, so the
    // whitespace between two of them RENDERS. A classic minifier deletes it because
    // neither tag is in its block list; this one collapses it to the single space the
    // browser was going to paint.
    expect(html).not.toMatch(/<\/app-card><app-card/u);
  });
});

describe('BUG-07 §6.4 — a preserving component keeps its whitespace', () => {
  it('leaves the content verbatim when its own <style> declares white-space: pre', async () => {
    const io = memoryIo(withLayout({
      '/home.fud': LINK_LAYOUT + '<link rel="component" href="./m-pre.fud">\n<head><title>t</title></head>\n<m-pre></m-pre>',
      // The fact no external minifier can reach: the rule is in the component's OWN file.
      '/m-pre.fud':
        '<head><style>:host { white-space: pre; }</style></head>\n' +
        '<m-pre><template shadowrootmode="open"><code>one\n  two   three</code></template></m-pre>',
    }));
    const html = await renderPageHtml(resolveDocument('/home.fud', io).value, {});
    expect(html).toContain('one\n  two   three');
  });

  it('collapses the same content when the component says nothing about white-space', async () => {
    const io = memoryIo(withLayout({
      '/home.fud': LINK_LAYOUT + '<link rel="component" href="./m-plain.fud">\n<head><title>t</title></head>\n<m-plain></m-plain>',
      '/m-plain.fud':
        '<head><style>:host { display: block; }</style></head>\n' +
        '<m-plain><template shadowrootmode="open"><code>one\n  two   three</code></template></m-plain>',
    }));
    const html = await renderPageHtml(resolveDocument('/home.fud', io).value, {});
    expect(html).toContain('one two three');
  });

  it('preserves a <pre> whatever the stylesheet says, and only inside it', async () => {
    const io = memoryIo(withLayout({
      '/home.fud': LINK_LAYOUT + '<link rel="component" href="./m-code.fud">\n<head><title>t</title></head>\n<m-code></m-code>',
      '/m-code.fud':
        '<m-code><template shadowrootmode="open">' +
        '<pre>keep   me</pre><span>drop   me</span>' +
        '</template></m-code>',
    }));
    const html = await renderPageHtml(resolveDocument('/home.fud', io).value, {});
    expect(html).toContain('<pre>keep   me</pre>');
    expect(html).toContain('<span>drop me</span>'); // the walk left the preserving context
  });

  it('honours the explicit escape attribute for what it cannot deduce', async () => {
    // `white-space` inherits and crosses the shadow boundary, so an ancestor in another
    // file can put this subtree in a preserving context. Nothing here can see that —
    // hence an attribute, and not a guess (§4.4).
    const io = memoryIo(withLayout({
      '/home.fud': LINK_LAYOUT + '<link rel="component" href="./m-esc.fud">\n<head><title>t</title></head>\n<m-esc></m-esc>',
      '/m-esc.fud':
        '<m-esc><template shadowrootmode="open">' +
        '<div data-fud-space="preserve"><b>keep   me</b></div><i>drop   me</i>' +
        '</template></m-esc>',
    }));
    const html = await renderPageHtml(resolveDocument('/home.fud', io).value, {});
    expect(html).toContain('<b>keep   me</b>'); // and its descendants too: it inherits
    expect(html).toContain('<i>drop me</i>');
  });
});
