/**
 * The sheets of ONE page, pruned and turned into what its `<head>` writes (SDD-49 §4.6).
 *
 * A layout is compiled once and shared by every route that links it, so it cannot know which
 * page it paints. The route can: its graph reaches the whole page — its markup, its sections,
 * the layout's body and every component of either. So the route prunes every sheet the page
 * receives — the ones its layout links, its own, and the project's — and hands the layout the
 * finished element for each of the layout's under a key the two agree on (`sheetKey`), the
 * same way it already answers `route.runtime(inline)`.
 *
 * Everything here happens at compile time. The module carries constants, and nothing is
 * decided when a page is painted.
 */

import type { ElementNode } from '../html/index.js';
import type { Span } from '../types/index.js';
import { cssFormOf, isComponentLink, isLayoutLink, isSnippetLink, type CssForm } from '../document/index.js';
import type { AssetLinker } from './assets.js';
import { flattenImports, originOf, plainSheet, type FileDiagnostic, type FlatSheet } from '../css/index.js';
import type { EmitOptions } from './module.js';
import {
  asksInline,
  deliveredSheet,
  fixedSheetHref,
  HEAD_NEEDS,
  hasIcon,
  linkWithHref,
  mergeableSheet,
  mergedMedia,
  prunableHref,
  sheetKey,
} from './parts.js';
import { compactStyleCss } from './css-compact.js';
import type { CspNeed } from '@fudic/config';
import type { StyleNode } from '../css/index.js';
import { iconsMarkerOf, pageIcons, planIcons, sheetIconDiagnostics, spritePreload } from './icons.js';
import { compactProjectCss, projectAdoptOf, projectCss, type ProjectStyle } from './project-styles.js';
import { prunePage, sheetDiagnostics, type PageSheet } from './prune.js';
import { allComponents, type DocumentGraph } from './resolve.js';
import { documentSurface, pageTokenConsumers, shadowSurface, unionSurfaces } from './surface.js';

/**
 * What a page kept of one sheet, for the host: the file behind it — `spec`, relative to the
 * compiled entry — or the project sheet's `specifier`, and the pruned CSS (`''` when nothing
 * was left). It is how the build learns, page by page, which sheets nobody uses (`FUD0852`).
 *
 * A linked sheet also says which files its `@import`s flattened in (`files`, every one relative
 * to the entry: what the host watches), which of them kept a rule on this page
 * (`contributing`), what the sheet says about itself (`diagnostics`, each over its own
 * file) — reported by the host once per file, not once per page — and where each file was
 * brought in (`sites`).
 */
export type SheetUse =
  | {
      readonly spec: string;
      readonly css: string;
      readonly files: readonly string[];
      readonly contributing: readonly string[];
      readonly diagnostics: readonly FileDiagnostic[];
      readonly sites: readonly SheetSite[];
    }
  | { readonly specifier: string; readonly css: string };

/**
 * Where one file of a linked sheet was brought into the page: the `<link>` of the root, in the
 * `.fud` that writes it, or the `@import` that first named an imported file. The line an
 * author goes to when the file turns out to be dead CSS (`FUD0852`).
 */
export interface SheetSite {
  /** The file brought in, as in `files`. */
  readonly file: string;
  /** Where: the `.fud`'s path for a `<link>`, the importing file's specifier for an `@import`. */
  readonly at: string;
  /** Over the `<link>` or the `@import`, in the text of `at`. */
  readonly span: Span;
}

/**
 * A sheet of a `<head>` the page delivers pruned: a `<link>` to a file of the project, or —
 * with `css: "link"` — a `<style>` the page moves to a file (SDD-73 §3.5).
 */
interface LinkedSheet {
  readonly key: string;
  readonly el: ElementNode;
  /** The `.fud` whose text `el` is written in. */
  readonly source: string;
  /** Its path, as the graph holds it. */
  readonly path: string;
  /** The `href` as the author wrote it; `''` for a `<style>`. */
  readonly href: string;
  /** The same file, relative to the entry being compiled; the `.fud`'s own for a `<style>`. */
  readonly spec: string;
  /** Its text with every relative `@import` flattened in (§4.2). */
  readonly flat: FlatSheet;
}

/** The `.fud`'s file name without its extension: what a `<style>` moved to a file is named. */
function fudName(path: string): string {
  const file = path.replace(/\\/gu, '/').split('/').pop()!;
  return file.replace(/\.fud$/u, '');
}

/** The icons of a page as its `<head>` and its writer need them. */
export interface PageIconSet {
  /** The CSS that declares the ones the page carries. */
  readonly css: string;
  /** Its sprite: the preload that asks for it, who writes it, and its URL for a `<use>`. */
  readonly sprite?: { readonly preload: string; readonly own: boolean; readonly url: string };
  /** The ones only a sprite can draw, in a page with none. */
  readonly unfit: readonly string[];
}

/** The icons of the page of `graph`: `kept` and `delivered` as `pageIcons` takes them. */
function iconSetOf(graph: DocumentGraph, options: EmitOptions, kept: readonly string[], delivered: ReadonlySet<ElementNode>): PageIconSet {
  const marker = iconsMarkerOf(graph);
  const publish = options.iconSprite;
  const used = pageIcons(graph, kept, delivered);
  const use = options.anyIcon === true && used.unread ? { ...used, given: new Set(options.icons?.keys()) } : used;
  const { css, sprite, unfit } = planIcons(use, options.icons, publish === undefined ? 'inline' : (marker?.form ?? 'inline'));
  if (sprite === undefined) return { css, unfit };
  const { href, url } = publish!(sprite);
  return { css, unfit, sprite: { preload: spritePreload(marker!, href), own: marker!.own, url } };
}

export interface PageSheets {
  readonly icons: PageIconSet;
  /** The element for each of the layout's keys: what `route.sheet(key)` returns. */
  readonly layout: ReadonlyMap<string, string>;
  /** What an element of the entry's own `<head>` becomes, or `null` to write it as ever. */
  readonly own: (el: ElementNode) => string | null;
  /** What these elements put in the page that a CSP has to let in (SDD-84 §3.4). */
  readonly needs: readonly CspNeed[];
  /** The project's sheets, pruned; one no component of this page adopts is not here. */
  readonly projectStyles: readonly ProjectStyle[] | undefined;
  readonly uses: readonly SheetUse[];
  /** The copies its head links, to hint before the page (SDD-70 §3.10), in document order. */
  readonly hints: readonly EarlyHint[];
  /** The fonts its heads preload (SDD-89 §3.4): hinted after every sheet. */
  readonly fonts: readonly EarlyHint[];
  /** The guides' elements and the guide's icon, as one JS expression; `null` with neither. */
  readonly guide: string | null;
  /**
   * With `fudic:css` in the layout (SDD-89 §3.6): the page's one stylesheet and the guide's
   * icon, as one JS expression — what `route.css()` returns. `null` without the marker.
   */
  readonly css: string | null;
}

/**
 * The guide expression of a page — the pruned one when it prunes, the whole guides when not —
 * and what it needs from the page's CSP.
 */
export function guideOf(
  graph: DocumentGraph,
  options: EmitOptions,
  linker: AssetLinker,
  sheets: PageSheets | null,
): { readonly expr: string | null; readonly needs: readonly CspNeed[]; readonly icons: PageIconSet } {
  if (sheets !== null) return { expr: sheets.guide, needs: sheets.needs, icons: sheets.icons };
  const cssOf = (i: number): string => compactProjectCss(options.guides![i]!.sheet.css);
  // Whole sheets: the page reads whatever they read.
  const kept = [...(options.guides ?? []).map((_, i) => cssOf(i)), ...(options.projectStyles ?? []).map(projectCss)];
  const icons = iconSetOf(graph, options, kept, new Set());
  const guide = pageGuide(graph, options, linker, cssOf, icons.css);
  return { expr: guide.expr, needs: guide.needs, icons };
}

/** The guide's icon, when no `<head>` of the page links one: a JS expression, or `null`. */
function pageIcon(graph: DocumentGraph, options: EmitOptions, linker: AssetLinker): string | null {
  const heads = [...graph.layouts.map((l) => l.doc.head), 'head' in graph.entry ? graph.entry.head : undefined];
  if (options.icon === undefined || heads.some(hasIcon)) return null;
  const href = linker.maybeRef(options.icon, 'head') ?? JSON.stringify(options.icon);
  return `'<link rel="icon" href="' + ${href} + '">'`;
}

/** The page's one stylesheet as an element: a `<link>` to its copy, or a `<style>` in the page. */
function pageSheetElement(
  graph: DocumentGraph,
  css: string,
  form: CssForm,
  linker: AssetLinker,
): { readonly expr: string; readonly hint?: EarlyHint; readonly embeds?: true } {
  if (css === '') return { expr: "''" };
  // Named after the route that receives it: two routes that join the same CSS share the file.
  const url = form === 'file' ? linker.sheetRef(`./${fudName(graph.entryPath)}.css`, linker.cssLinked(css)) : null;
  if (url === null) return { expr: `'<style' + $nonce + '>' + ${linker.sheetText(css)} + '</style>'`, embeds: true };
  return { expr: JSON.stringify(`<link rel="stylesheet" href="${url}">`), hint: { href: url, rel: 'preload', as: 'style' } };
}

/**
 * The style guides and the icon a page writes into its head, as one JS expression, or `null`
 * when it has neither. `cssOf` is what the page kept of each guide; whole when it prunes
 * nothing. Each guide goes as a `<link>` to its copy when the host publishes copies, inside a
 * `<style>` when it does not; one the page kept nothing of goes not at all. `icons` declares the
 * icons the page uses: it goes at the start of the first guide, or in a sheet of its own.
 */
export function pageGuide(
  graph: DocumentGraph,
  options: EmitOptions,
  linker: AssetLinker,
  cssOf: (index: number) => string,
  icons = '',
): { readonly expr: string | null; readonly hints: readonly EarlyHint[]; readonly needs: readonly CspNeed[] } {
  const parts: string[] = [];
  const hints: EarlyHint[] = [];
  let embeds = false;
  const sheets = (options.guides ?? []).map((guide, i) => ({ spec: guide.spec, css: cssOf(i) })).filter((s) => s.css !== '');
  if (icons !== '') {
    const [first, ...rest] = sheets;
    sheets.splice(0, sheets.length, first === undefined ? { spec: './icons.css', css: icons } : { ...first, css: `${icons}\n${first.css}` }, ...rest);
  }
  sheets.forEach(({ spec, css }) => {
    const url = linker.sheetRef(spec, linker.cssLinked(css));
    if (url === null) {
      embeds = true;
      parts.push(`'<style' + $nonce + '>' + ${linker.sheetText(css)} + '</style>'`);
      return;
    }
    parts.push(JSON.stringify(`<link rel="stylesheet" href="${url}">`));
    hints.push({ href: url, rel: 'preload', as: 'style' });
  });
  const heads = [...graph.layouts.map((l) => l.doc.head), 'head' in graph.entry ? graph.entry.head : undefined];
  if (options.icon !== undefined && !heads.some(hasIcon)) {
    const href = linker.maybeRef(options.icon, 'head') ?? JSON.stringify(options.icon);
    parts.push(`'<link rel="icon" href="' + ${href} + '">'`);
  }
  const needs = [...(embeds ? HEAD_NEEDS.embeddedSheet : []), ...(icons === '' ? [] : HEAD_NEEDS.icons)];
  return { expr: parts.length === 0 ? null : parts.join(' + '), hints, needs };
}

const isFrameworkLink = (el: ElementNode): boolean =>
  isComponentLink(el) || isLayoutLink(el) || isSnippetLink(el);

/** The directory segments of a file path, whatever its separators. */
function dirSegments(file: string): string[] {
  const parts = file.replace(/\\/gu, '/').split('/');
  parts.pop();
  return parts;
}

/**
 * `spec`, written in `from`, as the same file seen from `to`.
 *
 * The route reads its layout's sheets through its OWN linker, which resolves against the
 * route's directory — and the author wrote them against the layout's. Plain segment arithmetic
 * over the two absolute paths the graph already holds: the compiler has no `node:path`.
 *
 * A file named by its package (`@acme/brand/fonts.css`, written `@@acme/…`) is the same
 * specifier from anywhere: it resolves through the package's `exports`, not through a folder.
 */
export function rebaseSpec(spec: string, from: string, to: string): string {
  if (spec.startsWith('@')) return spec;
  const q = spec.indexOf('?');
  const path = q === -1 ? spec : spec.slice(0, q);
  const query = q === -1 ? '' : spec.slice(q);
  const target = dirSegments(from);
  for (const seg of path.split('/')) {
    if (seg === '..') target.pop();
    else if (seg !== '.' && seg !== '') target.push(seg);
  }
  const base = dirSegments(to);
  let common = 0;
  while (common < base.length && common < target.length - 1 && base[common] === target[common]) {
    common += 1;
  }
  const rel = [...base.slice(common).map(() => '..'), ...target.slice(common)].join('/');
  return (rel.startsWith('..') ? rel : `./${rel}`) + query;
}

/**
 * The sheets one `<head>` delivers, in order, each resolved as the entry sees it: the prunable
 * `<link>`s, and with `linkCss` the `<style>`s too (`deliveredSheet` decides, for both sides).
 */
function linkedSheets(
  head: ElementNode,
  source: string,
  path: string,
  linker: AssetLinker,
  linkCss: boolean,
  key: (ordinal: number) => string,
  resolve: (href: string) => string,
): LinkedSheet[] {
  const out: LinkedSheet[] = [];
  for (const child of head.children) {
    if (child.type !== 'element' || isFrameworkLink(child)) continue;
    if (!deliveredSheet(child, linker, linkCss, resolve)) continue;
    if (child.name === 'style') {
      // A parsed `<style>` always holds exactly one `StyleNode` (see `headStyleExpr`).
      const css = compactStyleCss(child.children[0] as StyleNode);
      const name = fudName(path);
      out.push({ key: key(out.length), el: child, source, path, href: '', spec: name, flat: plainSheet(name, css) });
      continue;
    }
    const href = prunableHref(child, linker, resolve)!;
    const spec = resolve(href);
    const flat = flattenImports(spec, linker.textOf(spec)!, (s) => linker.textOf(s));
    out.push({ key: key(out.length), el: child, source, path, href, spec, flat });
  }
  return out;
}

/** Where each file of a linked sheet came in: the root at its `<link>`, the rest at an `@import`. */
function sitesOf(sheet: LinkedSheet): SheetSite[] {
  const [root, ...imported] = sheet.flat.files;
  return [
    { file: root!, at: sheet.path, span: sheet.el.span },
    // Every file past the root was read because an `@import` named it: `flattenImports` saw it.
    ...imported.map((file) => {
      const site = sheet.flat.importedAt!.get(file)!;
      return { file, at: site.file, span: site.span };
    }),
  ];
}

/**
 * A resource the page needs before its body, to announce as early as it can (SDD-70 §3.10): a
 * `Link` of a `103 Early Hints` and of the response. `href` is the URL the document carries.
 */
export interface EarlyHint {
  readonly href: string;
  readonly rel: 'preload' | 'modulepreload';
  /** `style` for a stylesheet, `font` for a font (SDD-89 §3.4); a module needs none. */
  readonly as?: 'style' | 'font';
  /** The MIME type a font preload declares: `font/woff2`. */
  readonly type?: string;
  /** A font preload is CORS: `''` for a bare `crossorigin`, or the value it was given. */
  readonly crossorigin?: string;
}

/**
 * The fonts the heads of the page preload (SDD-89 §3.4): each `<link rel="preload" as="font">`
 * of the layout and the route, in document order, under the URL the page asks for — the
 * published copy of a file of the project, or the URL as written for `public/` and another
 * origin. An interpolated `href`, and one no host names, cannot be hinted before the page.
 */
export function fontHintsOf(graph: DocumentGraph, linker: AssetLinker): readonly EarlyHint[] {
  const entryHead = 'head' in graph.entry ? graph.entry.head : undefined;
  const heads = [
    ...graph.layouts.map((l) => ({ head: l.doc.head, path: l.path })),
    ...(entryHead === undefined ? [] : [{ head: entryHead, path: graph.entryPath }]),
  ];
  return heads.flatMap(({ head, path }) =>
    head.children.flatMap((child): EarlyHint[] => {
      if (child.type !== 'element' || child.name !== 'link') return [];
      const attr = (name: string): string | null | undefined => {
        const found = child.attributes.find((a) => typeof a.name === 'string' && a.name.toLowerCase() === name);
        if (found === undefined) return undefined;
        return found.value.every((v) => v.type === 'attribute-text')
          ? found.value.map((v) => (v as { value: string }).value).join('')
          : null;
      };
      const href = attr('href');
      if (attr('rel')?.toLowerCase() !== 'preload' || attr('as')?.toLowerCase() !== 'font') return [];
      if (href === undefined || href === null) return [];
      const fixed = href.startsWith('/') || /^https?:\/\//iu.test(href);
      const url = fixed ? href : linker.urlOf(rebaseSpec(href, path, graph.entryPath));
      if (url === null) return [];
      const type = attr('type');
      const crossorigin = attr('crossorigin');
      return [
        {
          href: url,
          rel: 'preload',
          as: 'font',
          ...(typeof type === 'string' ? { type } : {}),
          ...(typeof crossorigin === 'string' ? { crossorigin } : {}),
        },
      ];
    }),
  );
}

/**
 * The element a pruned `<link>` becomes — a `<link>` to the copy, a `<style>`, or nothing — and
 * the URL to hint when it is a `<link>` to a copy the host published.
 */
function sheetElement(
  sheet: LinkedSheet,
  css: string,
  linker: AssetLinker,
  componentSheet: EmitOptions['componentSheet'],
): { readonly expr: string; readonly url?: string; readonly embeds?: true } {
  if (css === '') return { expr: "''" };
  // `css: "link"` (SDD-73 §3.5): a `<style>` leaves the page as a file of its own, with the
  // author's attributes (`media`) on the `<link>` that names it, and an `?inline` sheet stays
  // a file. Both are hinted like any other.
  if (componentSheet !== undefined && sheet.el.name === 'style') {
    const url = componentSheet(sheet.spec, linker.cssLinked(css));
    const attrs = sheet.source.slice(sheet.el.openSpan.start + '<style'.length, sheet.el.openSpan.end - 1);
    return { expr: JSON.stringify(`<link rel="stylesheet" href="${url}"${attrs}>`), url };
  }
  if (componentSheet === undefined && asksInline(sheet.href)) {
    return { expr: `'<style' + $nonce + '>' + ${linker.sheetText(css)} + '</style>'`, embeds: true };
  }
  // A static file has no import bindings: every `url()` in it is written as its final URL.
  const url = linker.sheetRef(sheet.spec, linker.cssLinked(css));
  if (url !== null) return { expr: linkWithHref(sheet.source, sheet.el, JSON.stringify(url)), url };
  // No host publishes copies: the file as it is, under the URL it always had.
  const whole = linker.maybeRef(sheet.spec, 'head') ?? JSON.stringify(sheet.href);
  return { expr: linkWithHref(sheet.source, sheet.el, whole) };
}

/**
 * Prune every sheet of the page the graph describes, or `null` when the build did not ask
 * for it (`pruneStyles` absent) — and then the emit is what it was before SDD-49.
 */
export function planPageSheets(
  graph: DocumentGraph,
  options: EmitOptions,
  linker: AssetLinker,
): PageSheets | null {
  if (options.pruneStyles !== true) return null;
  const entryHead = 'head' in graph.entry ? graph.entry.head : undefined;
  const linkCss = options.componentSheet !== undefined;
  // With the marker every sheet of the page joins one (SDD-89 §4.3), a `<style>` too.
  const form = cssFormOf(graph.layouts.map((l) => l.doc.head));
  const delivers = linkCss || form !== null;

  // The layouts' sheets. A layout names no layout (FUD0439), so the chain is at most one
  // deep and its only layout has no ancestor: depth 0.
  const layoutSheets = graph.layouts.flatMap((layout, i) =>
    linkedSheets(
      layout.doc.head,
      layout.source,
      layout.path,
      linker,
      delivers,
      (ordinal) => sheetKey(graph.layouts.length - 1 - i, ordinal),
      (href) => rebaseSpec(href, layout.path, graph.entryPath),
    ),
  );
  const ownSheets =
    entryHead === undefined
      ? []
      : linkedSheets(entryHead, graph.entrySource, graph.entryPath, linker, delivers, (ordinal) => `head:${ordinal}`, (h) => h);

  const document = documentSurface(graph);
  const linked = [...layoutSheets, ...ownSheets];
  // The guides first: the page receives them before anything its heads link.
  const guides = options.guides ?? [];
  const sheets: PageSheet[] = [
    ...guides.map((g, i): PageSheet => ({ key: `guide:${i}`, sheet: g.sheet, scope: 'document', surface: document })),
    ...linked.map((s): PageSheet => ({ key: s.key, sheet: s.flat, scope: 'document', surface: document })),
  ];

  const adopt = projectAdoptOf(options.projectStyles, options.styleChains);
  const components = allComponents(graph);
  const adopted = new Map<string, boolean>();
  for (const style of options.projectStyles ?? []) {
    const adopters = components.filter((c) => adopt(c.tag).split(' ').includes(style.specifier));
    adopted.set(style.specifier, adopters.length > 0);
    sheets.push({
      key: `project:${style.specifier}`,
      sheet: plainSheet(style.specifier, projectCss(style)),
      scope: 'shadow',
      surface: unionSurfaces(adopters.map((c) => shadowSurface(graph, c.tag))),
    });
  }
  const pruned = prunePage(sheets, pageTokenConsumers(graph));
  const cssOf = new Map(pruned.value.map((s) => [s.key, s.css]));
  const contributingOf = new Map(pruned.value.map((s) => [s.key, s.contributing]));

  // The sheets that join the page's one, in cascade order: the layout's, then the route's.
  const merged = new Set(
    form === null
      ? []
      : linked.filter((s) => mergeableSheet(s.el, linker, (href) => rebaseSpec(href, s.path, graph.entryPath))),
  );
  // In document order: the layout's head goes out first, and its sheets with it.
  const elements = linked.map((s) => ({
    sheet: s,
    ...(merged.has(s) ? { expr: "''" } : sheetElement(s, cssOf.get(s.key)!, linker, options.componentSheet)),
  }));
  const layout = new Map(elements.filter((e) => layoutSheets.includes(e.sheet)).map((e) => [e.sheet.key, e.expr]));
  const own = new Map(elements.filter((e) => ownSheets.includes(e.sheet)).map((e) => [e.sheet.el, e.expr]));
  // Every sheet the heads link, in document order (SDD-73 §3.4): a pruned one under its copy's
  // URL, one of `public/` or of another origin under the URL the author wrote.
  const copyOf = new Map(elements.flatMap((e) => (e.url === undefined ? [] : [[e.sheet.el, e.url] as const])));
  const heads = [...graph.layouts.map((l) => l.doc.head), ...(entryHead === undefined ? [] : [entryHead])];
  const hints = heads.flatMap((head) =>
    head.children.flatMap((child): EarlyHint[] => {
      if (child.type !== 'element') return [];
      const href = copyOf.get(child) ?? fixedSheetHref(child);
      return href === null ? [] : [{ href, rel: 'preload', as: 'style' }];
    }),
  );
  // An adopted sheet that came out empty is still registered, empty: the adopted lists that
  // name it are written in the modules of components, shared by every page, and a list that
  // names a sheet the document never registered keeps its host waiting for it.
  const projectStyles = options.projectStyles
    ?.filter((s) => adopted.get(s.specifier))
    .map((s) => ({ specifier: s.specifier, css: cssOf.get(`project:${s.specifier}`)! }));
  const uses: SheetUse[] = [
    // A `<style>` is the page's own text and no file of the project: nothing to report on.
    ...linked.filter((s) => s.el.name !== 'style').map((s) => ({
      spec: s.spec,
      css: cssOf.get(s.key)!,
      files: s.flat.files,
      contributing: contributingOf.get(s.key)!,
      diagnostics: [...sheetDiagnostics(s.flat), ...unknownIcons(s.flat, options.icons)],
      sites: sitesOf(s),
    })),
    ...(options.projectStyles ?? []).map((s) => ({
      specifier: s.specifier,
      css: adopted.get(s.specifier) ? cssOf.get(`project:${s.specifier}`)! : '',
    })),
  ];
  const embeds = elements.some((e) => e.embeds === true);
  // Read off what the page kept: a rule that left takes its icon with it.
  const iconSet = iconSetOf(graph, options, pruned.value.map((s) => s.css), new Set(linked.map((s) => s.el)));
  const icons = iconSet.css;
  if (form !== null) {
    // The icons, that the author's CSS may declare again; the guide, then each joined sheet as the page had it: the cascade it always had.
    const css = [
      icons,
      ...guides.map((_, i) => cssOf.get(`guide:${i}`)!),
      ...[...merged].map((s) => withMedia(cssOf.get(s.key)!, mergedMedia(s.el))),
    ]
      .filter((part) => part !== '')
      .join('\n');
    const sheet = pageSheetElement(graph, css, form, linker);
    const icon = pageIcon(graph, options, linker);
    return {
      icons: iconSet,
      layout,
      own: (el) => own.get(el) ?? null,
      projectStyles,
      uses,
      hints: [...(sheet.hint === undefined ? [] : [sheet.hint]), ...hints],
      fonts: fontHintsOf(graph, linker),
      guide: null,
      css: icon === null ? sheet.expr : `${sheet.expr} + ${icon}`,
      needs: [...(sheet.embeds === true ? HEAD_NEEDS.pageSheet : []), ...(embeds ? HEAD_NEEDS.embeddedSheet : []), ...(icons === '' ? [] : HEAD_NEEDS.icons)],
    };
  }
  const guide = pageGuide(graph, options, linker, (i) => cssOf.get(`guide:${i}`)!, icons);
  return {
    icons: iconSet,
    layout,
    own: (el) => own.get(el) ?? null,
    projectStyles,
    uses,
    hints: [...guide.hints, ...hints],
    fonts: fontHintsOf(graph, linker),
    guide: guide.expr,
    css: null,
    needs: [...(embeds ? HEAD_NEEDS.embeddedSheet : []), ...guide.needs],
  };
}

/** `FUD1642` over each icon a linked sheet reads that there is not, in the file that reads it. */
function unknownIcons(sheet: FlatSheet, icons: EmitOptions['icons']): readonly FileDiagnostic[] {
  if (icons === undefined) return [];
  return sheetIconDiagnostics(sheet.css, [...icons.keys()]).map((diagnostic) => {
    const { file, offset } = originOf(sheet, diagnostic.span.start);
    const length = diagnostic.span.end - diagnostic.span.start;
    return { file, diagnostic: { ...diagnostic, span: { start: offset, end: offset + length } } };
  });
}

/** A joined sheet's CSS under the `media` its `<link>` had: `@media print { … }`. */
function withMedia(css: string, media: string | null): string {
  return media === null || css === '' ? css : `@media ${media} {\n${css}\n}`;
}
