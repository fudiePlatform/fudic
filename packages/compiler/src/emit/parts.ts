/**
 * Emit pieces shared by the four document roles. They live here — and not in `module.ts` —
 * because SDD-21 made every one of them have two callers: a page and a layout both write a
 * `<head>`, a page and a route both interpolate a `<title>`, a component module and a layout
 * module both import their children by tag.
 *
 * Text only, like the rest of the emit: no runtime is imported and no filesystem is touched.
 */

import type { AttributeValuePart, ElementNode, HtmlContent } from '../html/index.js';
import { cssMarkerForm, isComponentLink, isLayoutLink, isServerLink, isSnippetLink } from '../document/index.js';
import type { Span } from '../types/index.js';
import type { StyleNode } from '../css/index.js';
import type { ComponentGraph, ResolvedComponent, ResolvedLayout } from './resolve.js';
import type { CodeWriter } from './writer.js';
import { AssetLinker } from './assets.js';
import { isAssetAttr } from './markup.js';
import { compactProjectCss } from './project-styles.js';
import { compactStyleCss } from './css-compact.js';
import { TRUSTED_TYPES_NEEDS } from '@fudic/dom';
import { isLiteralText, literalText } from './runs.js';
import type { ExtractedCode, Reactive } from './oxc-code.js';
import { NO_SIGNALS, writeElementAttrs } from './attrs.js';
import type { CspNeed } from '@fudic/config';
import { POLYFILL_NEEDS } from './polyfill.js';

/**
 * What each thing a document's head carries needs from the page's CSP (SDD-84 §3.4), declared
 * beside the code that writes it. The emit records the ones it really wrote in its output, and the
 * build compares them with `page.headers`: a thing that stops being written stops being needed.
 *
 * - The runtime's tags and the `modulepreload`s of its pieces load scripts of the app: `'self'`
 *   lets them in, or the nonce under `'strict-dynamic'`.
 * - The registration of the Service Worker is one more of those, written only when the app has a
 *   worker — which the host knows and the compiler does not, so the host records it.
 * - What goes INSIDE the page — the runtime with `?inline`, the import map, a `<style>` — is let in
 *   by the nonce of the response.
 * - A module `<script src>` of a prerendered page is served through a loader that creates the
 *   `fudic` policy to hand the browser its URL (`@fudic/transport`'s `static-page.ts`), so it
 *   needs the policy's name too. A classic one keeps the nonce and no loader.
 */
export const HEAD_NEEDS = {
  // The registration hands the browser the worker's URL through the `fudic` policy (SDD-84 §4.6).
  boot: [{ loads: 'script', piece: 'the Service Worker registration' }, ...TRUSTED_TYPES_NEEDS],
  runtime: [{ loads: 'script', piece: 'the runtime and its preloads' }, ...TRUSTED_TYPES_NEEDS],
  inlineRuntime: [{ loads: 'inline-script', piece: 'the inline runtime' }],
  styleModules: [{ loads: 'inline-style', piece: 'the style modules' }],
  headStyle: [{ loads: 'inline-style', piece: 'a <style> of the head' }],
  embeddedSheet: [{ loads: 'inline-style', piece: 'an embedded stylesheet' }],
  pageSheet: [{ loads: 'inline-style', piece: "the page's stylesheet" }],
  headScript: [{ loads: 'script', piece: 'a <script src> of the head' }],
  headModule: [{ loads: 'script', piece: 'a <script src> of the head' }, ...TRUSTED_TYPES_NEEDS],
  importMap: [{ loads: 'inline-script', piece: 'the import map' }],
} as const satisfies Readonly<Record<string, readonly CspNeed[]>>;

/**
 * A `<script>` a route or a layout writes in its body carries the response's nonce as in the head
 * (finding 97), so the policy has to let it in too (`bodyScriptNeeds`).
 */
const BODY_NEEDS = {
  script: [{ loads: 'script', piece: 'a <script src> of the body' }],
  module: [{ loads: 'script', piece: 'a <script src> of the body' }, ...TRUSTED_TYPES_NEEDS],
  inlineScript: [{ loads: 'inline-script', piece: 'a <script> of the body' }],
} as const satisfies Readonly<Record<string, readonly CspNeed[]>>;

/** Each need once, in the order first met: what an emit output carries. */
export function uniqueNeeds(needs: readonly CspNeed[]): readonly CspNeed[] {
  const seen = new Map<string, CspNeed>();
  for (const need of needs) {
    const key = JSON.stringify(need);
    if (!seen.has(key)) seen.set(key, need);
  }
  return [...seen.values()];
}

export const slice = (source: string, sp: Span): string => source.slice(sp.start, sp.end);

/** Injected resolver: the specifier under which the importing module imports `component`. */
export type ComponentSpecifier = (component: ResolvedComponent) => string;

/** Injected resolver: the specifier under which a route/layout imports its layout. */
export type LayoutSpecifier = (layout: ResolvedLayout) => string;

/** A module specifier as a quoted JS string literal. */
export function quoteSpecifier(spec: string): string {
  return `'${spec.replace(/\\/gu, '\\\\').replace(/'/gu, "\\'")}'`;
}

/**
 * The specifier of a linked component BY TAG: the injected resolver when the host provides
 * one (it knows where the file lives), else the sibling-file default.
 */
export function specifierResolver(
  graph: ComponentGraph,
  injected: ComponentSpecifier | undefined,
  ext: string,
): (tag: string) => string {
  return (tag: string): string => {
    const component = graph.components.get(tag);
    const spec =
      injected !== undefined && component !== undefined ? injected(component) : `./${tag}${ext}`;
    return quoteSpecifier(spec);
  };
}

/**
 * A `<link rel="stylesheet" href="…?inline">` as the sheet itself, or `null` when this
 * element is not that (SDD-45 §3.6).
 *
 * A stylesheet and nothing else, deliberately. `?inline` is a general instruction — put this
 * resource in the page — but a document has exactly one kind of resource whose embedding is
 * free of consequences: CSS, which is text and which the page was going to apply anyway. An
 * icon or an image embedded as a data URI grows the HTML of EVERY page by a third of the
 * file, and that is a different trade with a different answer. It stays a URL, and the query
 * travels to the bundler, which has its own meaning for it.
 */
function inlineStyleExpr(el: ElementNode, linker: AssetLinker): string | null {
  if (el.name !== 'link') return null;
  if (literalAttr(el, 'rel') !== 'stylesheet') return null;
  const href = literalAttr(el, 'href');
  if (href === null || !asksInline(href)) return null;
  const css = linker.textOf(href);
  if (css === null) return null;
  return `'<style' + $nonce + '>' + ${linker.cssTemplate(compactProjectCss(css))} + '</style>'`;
}

/**
 * The `href` of a `<link rel="stylesheet">` this build can prune, or `null` (SDD-49 §4.1).
 *
 * Only what the compiler can READ: a relative `href`, written literally, whose text the host
 * hands over. A root-absolute URL, another origin, an interpolated `href` or a file nobody can
 * read stays exactly as the author wrote it. The layout and the route ask this same question
 * about the same element, so they cannot disagree about which ones the route delivers.
 *
 * `resolve` turns the `href` into the specifier `linker` understands: the route reads its
 * layout's sheets through its own linker, relative to its own directory.
 */
export function prunableHref(
  el: ElementNode,
  linker: AssetLinker,
  resolve: (href: string) => string,
): string | null {
  if (el.name !== 'link' || literalAttr(el, 'rel') !== 'stylesheet') return null;
  if (interpolatesAttrs(el)) return null;
  const href = literalAttr(el, 'href');
  if (href === null || href.startsWith('/')) return null;
  return linker.textOf(resolve(href)) === null ? null : href;
}

/**
 * Whether the ROUTE delivers this element of a `<head>` (SDD-49 §4.6, SDD-73 §3.5): a sheet it
 * prunes, and with `css: "link"` also a `<style>` it moves to a file. A `<style>` whose
 * attributes carry a `@` is known only when the page is painted, and stays where it is. The
 * layout and the route ask this same question about the same element, so the keys they agree
 * on cannot drift.
 */
export function deliveredSheet(
  el: ElementNode,
  linker: AssetLinker,
  linkCss: boolean,
  resolve: (href: string) => string = (href) => href,
): boolean {
  if (linkCss && el.name === 'style') return !interpolatesAttrs(el);
  return prunableHref(el, linker, resolve) !== null;
}

/** The attributes a `<link>` may carry and still join the page's stylesheet: `media` becomes `@media`. */
const MERGEABLE_ATTRS = new Set(['rel', 'href', 'media']);

/**
 * Whether this element of a `<head>` joins the page's one stylesheet at `fudic:css` (SDD-89
 * §4.3): a `<style>` whose attributes carry no `@`, or a sheet the route prunes whose only
 * attributes are `rel`, `href` and `media`. A sheet of another origin or of `public/` is not
 * pruned, and a `title` or a `disabled` say something CSS cannot: both stay where they are.
 */
export function mergeableSheet(
  el: ElementNode,
  linker: AssetLinker,
  resolve: (href: string) => string = (href) => href,
): boolean {
  if (el.name === 'style') return !interpolatesAttrs(el);
  if (!el.attributes.every((a) => typeof a.name === 'string' && MERGEABLE_ATTRS.has(a.name.toLowerCase()))) return false;
  return prunableHref(el, linker, resolve) !== null;
}

/** The `media` of a `<link>` that joins the page's stylesheet, or `null` when it has none. */
export function mergedMedia(el: ElementNode): string | null {
  return el.name === 'link' ? literalAttr(el, 'media') : null;
}

/**
 * The `href` of a `<link rel="stylesheet">` the page links as the author wrote it, to hint
 * before the page (SDD-73 §3.4), or `null`: a root-absolute file of `public/` or a sheet of
 * another origin, written literally. Neither is pruned, so the URL the page asks for is the
 * one in the source. An embedded sheet (`?inline`) asks for nothing, and an interpolated
 * `href` is not known until the page is painted.
 */
export function fixedSheetHref(el: ElementNode): string | null {
  if (el.name !== 'link' || literalAttr(el, 'rel') !== 'stylesheet') return null;
  if (interpolatesAttrs(el)) return null;
  const href = literalAttr(el, 'href');
  if (href === null || asksInline(href)) return null;
  return href.startsWith('/') || /^https?:\/\//iu.test(href) ? href : null;
}

/**
 * The key under which a route hands its layout each prunable sheet of that layout's `<head>`
 * (SDD-49 §4.6): the layout's depth — how many layouts it has above it, which does not depend
 * on the route — and the sheet's position among the prunable ones of that head.
 */
export function sheetKey(depth: number, ordinal: number): string {
  return `${depth}:${ordinal}`;
}

/**
 * The `<link>` element as the author wrote it, with its `href` replaced by `url` — a JS
 * expression. Every other attribute (`media`, `crossorigin`, …) travels untouched.
 */
export function linkWithHref(source: string, el: ElementNode, url: string): string {
  const href = el.attributes.find((a) => a.name === 'href')!;
  const first = href.value[0]!;
  const last = href.value[href.value.length - 1]!;
  return (
    JSON.stringify(source.slice(el.span.start, first.span.start)) +
    ` + ${url} + ` +
    JSON.stringify(source.slice(last.span.end, el.span.end))
  );
}

/**
 * A `<style>` the author wrote in a document's `<head>`, as a JS expression — or `null` when
 * this element is not one.
 *
 * It used to be copied from the source like any other head element, and that skipped the
 * two passes every other stylesheet of the framework goes through: it reached the page
 * uncompacted, and WITHOUT the response's nonce, which is exactly what a strict `style-src`
 * refuses. It now gets both, and the author's own attributes (`media`) travel untouched.
 */
function headStyleExpr(source: string, el: ElementNode, linker: AssetLinker): string | null {
  if (el.name !== 'style') return null;
  // A parsed `<style>` always holds exactly one `StyleNode`: the lexer hands its body over as
  // a raw-text token even when it is empty, and the parser turns that into the node.
  const body = el.children[0] as StyleNode;
  const attrs = source.slice(el.openSpan.start + '<style'.length, el.openSpan.end - 1);
  return (
    `'<style' + $nonce + ${JSON.stringify(attrs)} + '>' + ` +
    `${linker.cssTemplate(compactStyleCss(body))} + '</style>'`
  );
}

/**
 * The sheets of a `<head>` that join the page's stylesheet, as they are, for a build that does
 * not prune (the dev server, SDD-89 §4.3): `fudic:css` only fixes where they go, each in its
 * own element so a change reloads one file. One JS expression, `''` with none.
 */
export function joinedSheetsExpr(
  source: string,
  head: ElementNode | undefined,
  linker: AssetLinker,
): { readonly expr: string; readonly joined: ReadonlySet<ElementNode>; readonly needs: readonly CspNeed[] } {
  const joined = (head?.children ?? []).filter(
    (c): c is ElementNode => c.type === 'element' && !isFrameworkLink(c) && mergeableSheet(c, linker),
  );
  const parts = joined.map((el) => headStyleExpr(source, el, linker) ?? headElementExpr(source, el, linker));
  return {
    expr: parts.length === 0 ? "''" : parts.join(' + '),
    joined: new Set(joined),
    needs: joined.some((el) => el.name === 'style') ? HEAD_NEEDS.headStyle : [],
  };
}

/**
 * Whether this `<head>` embeds a resource, and therefore needs the response's nonce.
 *
 * Asked by a LAYOUT, which writes no inline anything of its own and so has never declared
 * the binding: the polyfill and the style modules are the route's contribution, written into
 * the route's module where `$nonce` already lives. A layout that embeds a sheet is the first
 * thing to put an inline element in the layout's own head (SDD-45 §3.6).
 */
export function headEmbedsAsset(head: ElementNode, linker: AssetLinker): boolean {
  return head.children.some(
    (child) =>
      child.type === 'element' &&
      (inlineStyleExpr(child, linker) !== null ||
        child.name === 'style' ||
        // A script of its own the page runs, or its import map (SDD-84 §4.7). The marker is not
        // one: it is the route's slot, written into the route's module.
        (headScriptNeeds(child) !== null && runtimeMarkerForm(child) === null)),
  );
}

/**
 * A page `<head>` element as a JS string expression: its verbatim source, with a static,
 * relative asset URL (`<link href>`, `<script src>`) spliced out and replaced by the import
 * binding Vite resolves and hashes (SDD-19 §4.5). Without a linkable URL this is just the
 * quoted source slice.
 *
 * Only for an element whose attributes carry no `@`: one that does is written by
 * `writeOpenTag`, and `writeHeadElements` tells the two apart before calling either.
 */
export function headElementExpr(source: string, el: ElementNode, linker: AssetLinker): string {
  // A stylesheet the author asked to embed (SDD-45 §3.6). It becomes the sheet itself, with
  // the nonce every other inline thing this emit writes carries, and no request is made for
  // it — the import is never registered, so the build publishes no file either.
  //
  // It goes through the SAME two passes a component's `<style>` does — compacted, and its
  // `url(…)` linked — because a second path for CSS is how one of two outputs stops being
  // minified without anybody noticing, which is the defect BUG-08 fixed.
  const inlined = inlineStyleExpr(el, linker);
  if (inlined !== null) return inlined;
  for (const attr of el.attributes) {
    if (typeof attr.name !== 'string' || !isAssetAttr(el.name, attr.name)) continue;
    const parts = attr.value;
    const first = parts[0];
    const last = parts[parts.length - 1];
    if (parts.length === 0 || first === undefined || last === undefined) continue;
    // Every part is text: an element whose attributes carry a `@` never gets here, it goes
    // through `writeOpenTag` instead (BUG-44).
    // `'head'`: this is a document's own head, so what it links is what every page needs to
    // render itself — the shell, by definition rather than by media type.
    const binding = linker.maybeRef(
      parts.map((p) => (p as { value: string }).value).join(''),
      'head',
    );
    if (binding === null) continue; // linking off, already-final URL, or missing file
    return (
      openingText(source, el, first.span.start) +
      ` + ${binding} + ` +
      JSON.stringify(headSlice(source, el, last.span.end, el.span.end))
    );
  }
  // The element ALONE: no indent, no newline around it (BUG-07 §4.2). Whitespace between
  // the children of `<head>` is dropped by the parser before the tree exists.
  return openingText(source, el, el.span.end);
}

/**
 * The source of `el` from its start up to `end`, as a JS string expression — with the response's
 * nonce right after the tag name when `el` is a `<script>` the page runs or its import map
 * (SDD-84 §4.7). Under `'strict-dynamic'` a script the parser meets without it does not load,
 * whatever its URL, and an inline import map is refused by any policy without `'unsafe-inline'`.
 */
function openingText(source: string, el: ElementNode, end: number): string {
  const text = headSlice(source, el, el.span.start, end);
  if (headScriptNeeds(el) === null) return JSON.stringify(text);
  const tag = 1 + el.name.length;
  return `${JSON.stringify(text.slice(0, tag))} + $nonce + ${JSON.stringify(text.slice(tag))}`;
}

/**
 * The source of `el` between `start` and `end`, with each `@@` of its attributes written as the
 * `@` it means (decision 1). A head element is copied from the source, and the escape is the one
 * thing in it that the source does not say literally (finding 3): `href="@@acme/ui/x.woff2"`
 * reached the browser with both characters.
 */
function headSlice(source: string, el: ElementNode, start: number, end: number): string {
  let out = '';
  let at = start;
  for (const attr of el.attributes) {
    for (const part of attr.value) {
      if (part.span.start < start || part.span.end > end || !isAtEscape(source, part)) continue;
      out += source.slice(at, part.span.start) + '@';
      at = part.span.end;
    }
  }
  return out + source.slice(at, end);
}

/** Whether a value part is a `@@`: the parser turns it into a run of its own holding one `@`. */
function isAtEscape(source: string, part: AttributeValuePart): boolean {
  return part.type === 'attribute-text' && part.value === '@' && source.slice(part.span.start, part.span.end) === '@@';
}

/** The `type` of a script the browser runs: none, `module`, or a JavaScript MIME type. */
const CODE_TYPE = /^(?:|module|(?:text|application)\/(?:x-)?(?:java|ecma)script)$/u;

/**
 * What a `<script>` of a head needs from the page's CSP (SDD-84 §3.4), or `null` for an element
 * that is not one the browser runs or reads as its import map — JSON-LD is read by whoever reads
 * the page, never run, and a policy does not look at it. A `type` that is not written down, or is
 * interpolated, is code: what is not known is given the nonce rather than left to be refused.
 */
export function bodyScriptNeeds(nodes: readonly HtmlContent[]): readonly CspNeed[] {
  const out: CspNeed[] = [];
  for (const node of nodes) {
    if (node.type !== 'element') continue;
    const needs = headScriptNeeds(node);
    if (needs === null) out.push(...bodyScriptNeeds(node.children));
    else if (needs === HEAD_NEEDS.importMap) out.push(...needs);
    else if (!hasSrc(node)) out.push(...BODY_NEEDS.inlineScript);
    else out.push(...(needs === HEAD_NEEDS.headModule ? BODY_NEEDS.module : BODY_NEEDS.script));
  }
  return out;
}

export function headScriptNeeds(el: ElementNode): readonly CspNeed[] | null {
  if (el.name.toLowerCase() !== 'script') return null;
  const type = literalAttr(el, 'type')?.trim().toLowerCase();
  if (type === 'importmap') return HEAD_NEEDS.importMap;
  if (type === 'module' && hasSrc(el)) return HEAD_NEEDS.headModule;
  return type === undefined || CODE_TYPE.test(type) ? HEAD_NEEDS.headScript : null;
}

const hasSrc = (el: ElementNode): boolean =>
  el.attributes.some((a) => typeof a.name === 'string' && a.name.toLowerCase() === 'src');

/**
 * The JS expression for a `<title>`'s content: text runs plus escaped interpolations.
 *
 * A title is text like any other, so its literal pieces go through `literalText` — which is
 * what makes `<title>@@fudic</title>` print an `@` here too, and not only in the body.
 */
export function titleExpr(source: string, el: ElementNode): string {
  const inner = el.children
    .map((c) =>
      c.type === 'razor-expression'
        ? `escapeText(String((${slice(source, c.expr)}) ?? ''))`
        : isLiteralText(c)
          ? JSON.stringify(literalText(c))
          : "''",
    )
    .join(' + ');
  return inner || "''";
}

/**
 * The `$nonce` binding of the CSP nonce of THIS response (SDD-20 §4.9). The style-adoption
 * polyfill is an inline script, so without it a strict `script-src 'self'` kills it and no
 * shadow root adopts a sheet. Absent (a plain `renderToString`), the output is unchanged.
 *
 * It is written HERE, once, because two roles emit that polyfill — a page and a route. A
 * copy in either would silently drift: the nonce is invisible in any test whose `io` does
 * not carry one, and the failure only shows up in a browser under a real CSP.
 */
export function writeNonceBinding(w: CodeWriter): void {
  w.line("const $nonce = io.nonce ? ' nonce=\"' + io.nonce + '\"' : '';");
}

/**
 * The `src` a layout writes to say «the fudic runtime goes here» (BUG-31 §T1).
 *
 * A layout used to write the tag itself — `<script type="module" src="/fudic-main.js">` —
 * and that one literal is what made the runtime unconditional: it is opaque text to the
 * emit, so nothing could ask whether this page had anything to hydrate, and nothing could
 * give the file a name carrying the build id. A marker moves both decisions to the side that
 * holds the facts, and leaves the layout saying only WHERE.
 *
 * A `<script src>` and not a new `@` directive, because it is the same statement the author
 * was already making, in the same place — and because a `fudic:` specifier is unmistakably
 * not a path, the way `<link rel="component">` is unmistakably not a stylesheet.
 */
export const RUNTIME_MARKER = 'fudic:runtime';

/**
 * The query that puts a resource INSIDE the page instead of leaving it at a URL
 * (SDD-45 §3.6).
 *
 * It is one query and it means one thing wherever it appears: `fudic:runtime?inline` embeds
 * the coordinator, `href="./tokens.css?inline"` embeds that stylesheet. It never substitutes
 * one thing for another — what the author wrote is still what comes out, only carried by the
 * document rather than fetched from it.
 *
 * **The decision is the developer's and not the framework's**, which is why it is written in
 * the layout: a strict security policy and a slow connection ask for opposite things, and
 * only the person deploying knows which of the two they have. The default is the file: it is
 * what works under the strictest policy and what is cached between navigations.
 */
export const INLINE_QUERY = 'inline';

/** Whether a specifier asks to be embedded: `…?inline`, alone or among other queries. */
export function asksInline(spec: string): boolean {
  const q = spec.indexOf('?');
  if (q === -1) return false;
  return new URLSearchParams(spec.slice(q + 1)).has(INLINE_QUERY);
}

/** How the runtime is carried into the page: as a file, or inside the document (§3.6). */
export type RuntimeForm = 'file' | 'inline';

/**
 * A `<link>` that names the component, layout or snippet graph, or the `.fudapi` of the file:
 * never output, in any role.
 *
 * All four are consumed at compile time and none of them is a stylesheet, a preload or
 * anything a browser would know what to do with. Left in the head they would also reach the
 * asset linker, which would publish the `.fud` they name — source and all — into the page.
 */
const isFrameworkLink = (el: ElementNode): boolean =>
  isComponentLink(el) || isLayoutLink(el) || isSnippetLink(el) || isServerLink(el);

/**
 * Where a `<head>` asks for the runtime to be carried IN the document, or `null` (§3.6).
 *
 * A fact about the source, reported rather than acted on: whether that is allowed depends on
 * the security policy the application ships, and a compiler with no filesystem has never
 * seen it. The host asks this question and raises `FUD0803` — the same split that already
 * governs a missing asset, where the emit collects and the plugin reports.
 */
export function inlineRuntimeMarker(head: ElementNode): Span | null {
  for (const child of head.children) {
    if (child.type !== 'element') continue;
    if (runtimeMarkerForm(child) === 'inline') return child.span;
  }
  return null;
}

/**
 * The form of the runtime marker of a chain of heads — the first one that has a marker — or
 * `null` when none has one, and then the page loads no runtime at all. What a route asks of its
 * layouts to know what its runtime slot really writes (SDD-84 §3.4).
 */
export function runtimeFormOf(heads: readonly ElementNode[]): RuntimeForm | null {
  for (const head of heads) {
    for (const child of head.children) {
      const form = child.type === 'element' ? runtimeMarkerForm(child) : null;
      if (form !== null) return form;
    }
  }
  return null;
}

/** The sink an opening tag is written into, one `$open` per block. */
const OPEN = '$open';

/**
 * An opening tag through the SAME attribute machinery every element of the body uses
 * (SDD-40 §4.4): decision 21's omitted nullish attribute, the class list token by token
 * (SDD-85 §4.5), a spread, the URL guard, the asset linker, and the serializer's escaping.
 *
 * Through the very adapter, too: `writeElementAttrs` writes `$dom.…` calls, and here `$dom` is
 * a server dom of its own (`io.createDom()`), in a block of its own, with the element alone in
 * it. The serializer yields an element's start tag as its first piece, so what the block leaves
 * in `$open` is that tag without its `>` — where the nonce goes in. A `$dom` of one method
 * reimplemented here was a second copy of the class rules, and a spread on the tag had no
 * `setAttrs` to call.
 */
export function writeOpenTag(
  w: CodeWriter,
  source: string,
  el: ElementNode,
  linker: AssetLinker,
  nonce = false,
): void {
  w.line(`let ${OPEN};`);
  w.line('{');
  w.indent();
  w.line('const $dom = io.createDom();');
  w.line(`const $el = $dom.element(${JSON.stringify(el.name)});`);
  writeElementAttrs(source, el, '$el', w, linker, NO_SIGNALS);
  w.line(`${OPEN} = [...io.serialize($el)][0].slice(0, -1);`);
  w.dedent();
  w.line('}');
  // The response's nonce, on a head script the page runs or its import map (SDD-84 §4.7).
  if (nonce) w.line(`${OPEN} += $nonce;`);
  w.line(`${OPEN} += '>';`);
}

/**
 * A head element whose attributes carry a `@`: `<meta property="article:section"
 * content="@seccion">` in a layout, `<meta name="description" content="@data.summary">` in a
 * route or a page (BUG-44).
 *
 * The head was written verbatim, `<title>` aside, so the `@` reached the browser as text. Its
 * opening tag goes through `writeOpenTag`, in a block of its own so each element's `$open` is
 * its own; what follows the tag — nothing, for a `<meta>` — is the source as written.
 */
function writeInterpolatedHeadElement(
  w: CodeWriter,
  source: string,
  el: ElementNode,
  linker: AssetLinker,
): void {
  w.line('{');
  w.indent();
  writeOpenTag(w, source, el, linker, headScriptNeeds(el) !== null);
  w.line(`head += ${OPEN} + ${JSON.stringify(source.slice(el.openSpan.end, el.span.end))};`);
  w.dedent();
  w.line('}');
}

/** Whether the value of any attribute of `el` carries a `@`. */
function interpolatesAttrs(el: ElementNode): boolean {
  return el.attributes.some((a) => a.value.some((p) => p.type === 'razor-expression'));
}

/** The literal text of an attribute, or `null` when it is interpolated. */
function literalAttr(el: ElementNode, name: string): string | null {
  for (const a of el.attributes) {
    if (a.name !== name) continue;
    if (!a.value.every((p) => p.type === 'attribute-text')) return null;
    return a.value.map((p) => (p as { value: string }).value).join('');
  }
  return null;
}

/**
 * Which form of the marker this head element is, or `null` when it is not one.
 *
 * A `<script>` whose `src` is literally `fudic:runtime`, with or without `?inline`. An
 * interpolated `src` is not a marker — a marker is a constant by definition — and neither is
 * `fudic:runtimeish` or a marker with any other query: an unknown query is a typo, and
 * answering it as if it were the default is how a page ends up silently not inlining.
 */
function runtimeMarkerForm(el: ElementNode): RuntimeForm | null {
  if (el.name !== 'script') return null;
  const src = literalAttr(el, 'src');
  if (src === null) return null;
  if (src === RUNTIME_MARKER) return 'file';
  if (src === `${RUNTIME_MARKER}?${INLINE_QUERY}`) return 'inline';
  return null;
}

/**
 * What the marker becomes.
 *
 * `boot` rides every page: fudic is offline-first, so the Service Worker is registered
 * whether or not this page has a line of JavaScript of its own. The coordinator — the module
 * that names this route's pieces — rides only a page that has something to hydrate.
 *
 * **Neither entry is preloaded, and the PIECES are** (SDD-45 §4.5). A `<link
 * rel="modulepreload">` for a file whose `<script>` is on the next line buys nothing — the
 * tag already started the fetch — and under the Service Worker the two requests land in
 * different worlds and do not match, which the browser reports as an unused preload. What
 * earns a preload is what the coordinator IMPORTS, because the browser cannot discover those
 * until it has parsed it: that is the chain of §1.5 rule 2, one round trip deep, and it is
 * now removable. This comment used to say those names «are a fact of the bundle and do not
 * reach this side»; they do now, because the same plugin that writes this head decides the
 * URLs of the pieces.
 *
 * With `?inline` there are no preloads and none are needed: the coordinator's own `import`s
 * are read with the HTML, which is the earliest instant there is.
 *
 * `io.runtime` is absent in a standalone render (a golden, `renderToString`), and then the
 * marker produces nothing at all: there is no build, so there are no URLs to write.
 */
export function writeRuntimeTags(
  w: CodeWriter,
  hydrates: boolean,
  form: RuntimeForm,
  alternates = false,
  parted = false,
): void {
  // Every tag carries the response's nonce (SDD-84 §4.7): under `'strict-dynamic'` a script the
  // parser meets without it does not load, and a `modulepreload` without it is not used. Without
  // `'strict-dynamic'` it is one attribute nobody reads; without a nonce at all, `$nonce` is `''`.
  // A page that goes out in parts (SDD-70 §3.5) runs its runtime `async`: a plain module waits
  // for the whole document, and the parts are the point. Any other page keeps its tag.
  const main = parted ? '<script type="module" async' : '<script type="module"';
  w.line('if (io.runtime !== undefined) {');
  w.indent();
  // Subresource Integrity (finding 128): a build hands the hash of each entry it wrote, and the
  // tag carries it; dev and a standalone render hand none, and then there is no attribute.
  w.line("var $integrity = function (v) { return v ? ' integrity=\"' + v + '\"' : ''; };");
  // The `<link rel="alternate" hreflang>` of a page compiled for one of two or more locales
  // (SDD-58 §4.7): the wrapper composes them from the request's URL, and they go where the
  // runtime goes. Written only then, so every other page stays byte for byte what it was.
  if (alternates) w.line("if (io.alternates !== undefined) head += io.alternates;");
  // Empty means this project has no Service Worker, and then there is no tag either
  // (SDD-45 §4.11). The condition is the one that already decided the module's CONTENT,
  // moved one step earlier: a page used to ask for a file whose whole body was `export {};`.
  w.line("if (io.runtime.boot !== '') {");
  w.indent();
  w.line(
    "head += '<script type=\"module\"' + $nonce + ' src=\"' + io.runtime.boot + '\"' + $integrity(io.runtime.bootIntegrity) + '></script>';",
  );
  w.dedent();
  w.line('}');
  if (hydrates && form === 'file') {
    // One `<link>` per file the coordinator imports — what starts the capturer — so the browser
    // opens every connection while it is still reading the head instead of discovering them
    // inside the coordinator. With no priority of their own: a gesture can come at any moment,
    // and these are what catches it.
    w.line(
      "head += io.runtime.pieces.map(function (u) { return '<link rel=\"modulepreload\"' + $nonce + ' href=\"' + u + '\">'; }).join('');",
    );
    // And what the page raises at load, chunk and graph, at low priority: it is needed once the
    // browser is idle, and must not share the first round trips with what the first paint waits for.
    w.line(
      "if (io.runtime.later !== undefined) head += io.runtime.later.map(function (u) { return '<link rel=\"modulepreload\" fetchpriority=\"low\"' + $nonce + ' href=\"' + u + '\">'; }).join('');",
    );
    w.line(`head += '${main}' + $nonce + ' src="' + io.runtime.main + '"' + $integrity(io.runtime.mainIntegrity) + '></script>';`);
  }
  if (hydrates && form === 'inline') {
    // The nonce, because an inline module is exactly what a strict `script-src` refuses
    // without one (`FUD0803` is the build saying so before a browser does).
    //
    // And the file when there is nothing to embed: in dev nothing is built, so there is no
    // coordinator to carry, and the dev server serves it at its own URL. That is §4.15 —
    // development does not change — and not a silent fallback: a build always has the source.
    w.line("if (io.runtime.inline !== '') {");
    w.indent();
    w.line(`head += '${main}' + $nonce + '>' + io.runtime.inline + '</script>';`);
    w.dedent();
    w.line('} else {');
    w.indent();
    w.line(`head += '${main}' + $nonce + ' src="' + io.runtime.main + '"' + $integrity(io.runtime.mainIntegrity) + '></script>';`);
    w.dedent();
    w.line('}');
  }
  w.dedent();
  w.line('}');
}

/**
 * The head contribution every rendered document shares: the style-adoption polyfill (SDD-18
 * §5) with its nonce, then one `<style type="module" specifier>` per component of the graph.
 * The polyfill goes out BEFORE the body streams, so its observer adopts each host sheet as
 * it arrives; the style modules follow it.
 */
export function writeSharedHead(
  w: CodeWriter,
  hasStyles: boolean,
  hasProjectStyles: boolean,
): readonly CspNeed[] {
  // Nothing to adopt, nothing to adopt it WITH (BUG-31 §T3, widened by SDD-42 §4.4).
  // `COMPONENTS` holds the styled components of the graph and only those, and
  // `PROJECT_STYLES` the project's own; with both empty there is no sheet to register, no
  // host wearing `data-fud-adopt`, and a polyfill that would observe the document for the
  // lifetime of the page to do nothing.
  //
  // The premise BUG-31 was written on — *the only CSS is the components'* — is what SDD-42
  // widened. An app whose components bring no rule of their own and that leans entirely on
  // the project's guide used to emit the sheet and have no browser without native support
  // adopt it.
  if (!hasStyles && !hasProjectStyles) return [];
  w.line('// The style-adoption polyfill (SDD-18 §5) goes in <head>, live BEFORE the body streams,');
  w.line('// so its observer adopts each host sheet as it arrives; the style modules follow it.');
  w.line("head += '<script' + $nonce + '>' + STYLE_POLYFILL + '</script>';");
  // The project's guide FIRST, and the order is contract twice over. It is the cascade —
  // the guide defines, the component adjusts (SDD-42 §4.1) — and it is rule 2 of SDD-18
  // §3.2: a module has to be in the module map BEFORE the `<template>` that names it is
  // parsed, and every template that adopts the guide is below this line.
  if (hasProjectStyles) {
    w.line(
      "head += PROJECT_STYLES.map(function (s) { return '<style type=\"module\"' + $nonce + ' specifier=\"' + s.specifier + '\">' + s.css + '</style>'; }).join('');",
    );
  }
  // The style modules carry the nonce too, and the reason is `type="module"`. Under Chrome's
  // experimental web features a `<style type="module">` is no longer only a style: it is
  // checked against `script-src`, and without a nonce a strict policy refuses it — one
  // console error per styled component of the page, and the sheets never register.
  //
  // It costs ~30 bytes per component and is inert everywhere else: a browser that treats the
  // element as a plain `<style>` ignores the attribute, and `style-src` never asked for it.
  w.line(
    "head += COMPONENTS.map(function (c) { return '<style type=\"module\"' + $nonce + ' specifier=\"' + c.tag + '\">' + c.css + '</style>'; }).join('');",
  );
  return [...POLYFILL_NEEDS, ...HEAD_NEEDS.styleModules];
}

/**
 * What the runtime tags of a page need from its CSP (SDD-84 §3.4): nothing when the page does not
 * hydrate, the scripts of the app when it loads the runtime as a file, and the nonce when it
 * carries it inside. The registration of the worker is the host's to record (`HEAD_NEEDS.boot`).
 */
export function runtimeNeeds(hydrates: boolean, form: RuntimeForm | null): readonly CspNeed[] {
  if (!hydrates || form === null) return [];
  return form === 'file' ? HEAD_NEEDS.runtime : HEAD_NEEDS.inlineRuntime;
}

/**
 * Write the `head += …` statements for the elements of a `<head>`: every element the author
 * wrote passes VERBATIM (so a page keeps its favicon, its stylesheet and its `<script src>`),
 * except `<title>`, whose text is interpolated, an element whose attributes carry a `@`, which
 * goes through the attribute machinery (BUG-44), and the framework links, which are the
 * component / layout graph and never output.
 *
 * `onInject` fires when the walk reaches `injectAt` (a layout's `@RenderHead()`), which is how
 * SDD-21 §4.4 puts the route's contributions in the author's chosen place.
 */
export function writeHeadElements(
  source: string,
  head: ElementNode,
  options: {
    readonly skip: ReadonlySet<HtmlContent>;
    readonly linker: AssetLinker;
    readonly injectAt?: HtmlContent;
    readonly onInject?: () => void;
    /**
     * What the `fudic:runtime` marker becomes here (BUG-31 §T1). A whole page writes the tags
     * (`writeRuntimeTags`); a layout writes a call to the route's `runtime()` slot, because
     * whether THIS page hydrates is the route's fact and a layout is shared by many.
     *
     * Absent means no marker is honoured: a head that is only a contribution has nowhere to
     * put a runtime.
     *
     * It receives the FORM the author asked for (SDD-45 §3.6), because that is the one half
     * of this decision that belongs to the layout: where the runtime goes and how it travels
     * are written in the same line. Whether there is any runtime at all remains the route's.
     */
    readonly onRuntime?: (form: RuntimeForm) => void;
    /**
     * What the `fudic:css` marker becomes here (SDD-89 §3.6): a layout writes a call to the
     * route's `css()` slot, because the page's stylesheet is pruned for the page. Absent, the
     * marker is not honoured.
     */
    readonly onCss?: () => void;
    /**
     * What a prunable stylesheet becomes here (SDD-49 §4.6): a JS expression for its element,
     * or `null` for one this head writes as it always did. Absent — no pruning — and every
     * sheet is written as the author wrote it.
     */
    readonly sheet?: (el: ElementNode) => string | null;
    /**
     * Where the style guide goes: called once, before the first stylesheet of this head, or
     * before the route's contributions, or at the end — the guide defines and the sheets
     * after it adjust. Absent when there is no guide.
     */
    readonly onGuide?: () => void;
  },
  w: CodeWriter,
): readonly CspNeed[] {
  // What the elements written here need from the page's CSP (SDD-84 §3.4): the caller adds them
  // to its output. A pruned sheet and the runtime marker are recorded by whoever writes them.
  const needs: CspNeed[] = [];
  let injected = false;
  let guided = options.onGuide === undefined;
  const guide = (): void => {
    if (guided) return;
    guided = true;
    options.onGuide!();
  };
  for (const child of head.children) {
    if (options.injectAt !== undefined && child === options.injectAt) {
      guide();
      options.onInject?.();
      injected = true;
      continue;
    }
    if (child.type !== 'element' || options.skip.has(child)) continue;
    if (isStylesheet(child)) guide();
    // A framework link is the component/layout graph and is never output — in ANY role.
    // The `skip` set says so for the one role that collects them into a field; this says it
    // for the rest, which is what stops a misplaced one (FUD0438) from being published as
    // an asset by a build that recovered from the error and carried on.
    if (isFrameworkLink(child)) continue;
    if (options.onCss !== undefined && cssMarkerForm(child) !== null) {
      options.onCss();
      continue;
    }
    const pruned = options.sheet?.(child) ?? null;
    if (pruned !== null) {
      w.line(`head += ${pruned};`);
      continue;
    }
    const style = headStyleExpr(source, child, options.linker);
    if (style !== null) {
      w.line(`head += ${style};`);
      needs.push(...HEAD_NEEDS.headStyle);
      continue;
    }
    // A `fudic:` reference that is no marker is a typo for one, and a link to nothing (FUD0363).
    const framework = fudicReference(child);
    if (framework !== null && cssMarkerForm(child) === null && runtimeMarkerForm(child) === null) {
      options.linker.unknownMarker(framework);
    }
    const form = options.onRuntime === undefined ? null : runtimeMarkerForm(child);
    if (options.onRuntime !== undefined && form !== null) {
      options.onRuntime(form);
    } else if (child.name === 'title') {
      w.line(`head += '<title>' + (${titleExpr(source, child)}) + '</title>';`);
    } else if (interpolatesAttrs(child)) {
      writeInterpolatedHeadElement(w, source, child, options.linker);
      needs.push(...(headScriptNeeds(child) ?? []));
    } else {
      w.line(`head += ${headElementExpr(source, child, options.linker)};`);
      needs.push(...(inlineStyleExpr(child, options.linker) === null ? (headScriptNeeds(child) ?? []) : HEAD_NEEDS.embeddedSheet));
    }
  }
  // A layout whose `@RenderHead()` sits deeper than a direct child of `<head>` (or none at
  // all, FUD0425): the route's contributions still go out, at the end of the head.
  guide();
  if (!injected && options.onInject !== undefined) options.onInject();
  return needs;
}

/** The literal `href` of a `<link>` or `src` of a `<script>` when it starts with `fudic:`, else `null`. */
function fudicReference(el: ElementNode): string | null {
  const value = el.name === 'link' ? literalAttr(el, 'href') : el.name === 'script' ? literalAttr(el, 'src') : null;
  return value !== null && value.startsWith('fudic:') ? value : null;
}

/** A `<style>`, or a `<link>` whose `rel` names a stylesheet: what the guide goes before. */
function isStylesheet(el: ElementNode): boolean {
  if (el.name === 'style') return true;
  return el.name === 'link' && relTokens(el).includes('stylesheet');
}

/** The tokens of an element's literal `rel`, lower case. */
function relTokens(el: ElementNode): readonly string[] {
  return (literalAttr(el, 'rel') ?? '').toLowerCase().split(/\s+/u);
}

/** Whether a `<head>` links an icon of its own: the author's then wins over the guide's. */
export function hasIcon(head: ElementNode | undefined): boolean {
  return (head?.children ?? []).some(
    (c) => c.type === 'element' && c.name === 'link' && relTokens(c).includes('icon'),
  );
}

/**
 * The author's own `@code`, as the RENDER module of a route or a page carries it
 * (SDD-39 §4.1).
 *
 * Two zones and two shapes, and both are the component's, applied to an entry that until
 * now wrote neither:
 *
 * - the **inert reactive**, a function whose call returns the initial value. The server does
 *   not evaluate the body of `@client`, so `@count()` in the markup of a route used to be a
 *   `ReferenceError` that killed the whole prerender (§1.1). It is the same mechanism SDD-31
 *   §4.6 already gives a component, written here for the entry.
 * - the **neutral zone**, verbatim and in source order, because it is the half that runs on
 *   both sides — it is where a form is imported and where a helper the markup calls lives.
 *
 * `mappedLine` and not `line`: this is the author's own code, and the anchor is what lets a
 * breakpoint in the `.fud` find it. An `import` is not here at all — it is only legal at
 * module scope, so the caller hoists it.
 *
 * A statement that REGISTERS is skipped, and here the reason is not the component's. A
 * component writes its `provide` in full on this side because it OWNS a container to register
 * into (`$own`, SDD-38 §4.5); a route owns none — it opens the root and hands it down, and
 * resolves through the request's ambient container (SDD-56 §3.8). Writing the line here would name a
 * container that does not exist. Providers in a route are not this SDD's, and dropping them
 * is exactly what happened before, when no part of a route's `@code` was emitted at all.
 */
export function writeEntryCode(w: CodeWriter, code: ExtractedCode): void {
  for (const s of code.signals) writeInert(w, s);
  for (const statement of code.neutral) {
    if (statement.hoisted || statement.provides) continue;
    w.mappedLine({ text: statement.text, src: statement.at, anchors: statement.anchors });
  }
}

/**
 * One inert reactive of the server: a function whose call returns the state as it starts.
 *
 * A derived value is its own function: `computed(fn)` renders inert as `fn` itself, so it is
 * evaluated when READ and a derived value the server never paints costs nothing.
 *
 * A `signal(now())` is evaluated ONCE, where it is declared (SDD-61 §3.12). Re-evaluating the
 * initial value on every read is harmless for a constant and wrong for an instant: the text
 * the server paints and the value `fud-state` carries would be two different moments.
 */
export function writeInert(w: CodeWriter, s: Reactive): void {
  const init =
    s.kind === 'computed'
      ? `(${s.init})`
      : s.now !== undefined
        ? `((v) => () => v)(${s.init})`
        : `() => (${s.init})`;
  w.line(`const ${s.name} = ${init}; // inert ${s.kind} (SSR; hydration is client-side)`);
}

/** The `import` lines of a `@code`'s neutral zone, hoisted to module scope (decision 33.c). */
export function writeEntryImports(w: CodeWriter, code: ExtractedCode): void {
  for (const statement of code.neutral) {
    if (!statement.hoisted) continue;
    w.mappedLine({ text: statement.text, src: statement.at, anchors: statement.anchors });
  }
}
