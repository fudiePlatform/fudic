/**
 * What every route module did on its own and is the same for all of them: the request's `io`,
 * the links to the page in the other locales, the runtime's tags in the `<head>`, and the stream
 * a render answers with (SDD-95 §4.8). A route module hands over its page and its constants.
 */

import { escapeAttr, GESTURE_LISTENER } from '@fudic/dom';
import { htmlStream, type HtmlWriter } from './writer.js';

/** The URLs of the main-thread entries a page loads (BUG-31 §T1), as the build assembled them. */
export interface RuntimeInfo {
  /** The entry that registers the Service Worker; `''` when there is none. */
  readonly boot: string;
  /** The hydration runtime. */
  readonly main: string;
  /** The pieces the runtime imports first, preloaded beside it. */
  readonly pieces: readonly string[];
  /** The runtime written inline, when it is; `''` otherwise. */
  readonly inline: string;
  /** Pieces preloaded with low priority. */
  readonly later?: readonly string[];
}

/** The locales of a page compiled for one of two or more (SDD-58 §4.7). */
export interface AlternatesInfo {
  readonly locale: string;
  readonly locales: readonly string[];
  readonly base: string;
  readonly site?: string;
  readonly root?: string;
}

/** What a render needs of the request: the subset of the transport's context it reads. */
export interface RenderContext {
  readonly url: URL;
  /** The nonce of this response; `''` when the page asks for none. */
  readonly nonce: string;
  /** Data already resolved: the Service Worker was handed it. */
  readonly data?: unknown;
  /** Layout props already resolved. */
  readonly layout?: unknown;
  /** Where a `later` field that rejects with no `@catch` is reported. */
  readonly onError?: (error: unknown) => void;
}

/** What a page receives of its request. */
export interface PageIo {
  readonly nonce: string;
  readonly onError: ((error: unknown) => void) | undefined;
  readonly runtime: RuntimeInfo | undefined;
  /** The `<link rel="canonical">` and `alternate` links of this URL, when the page has locales. */
  readonly alternates: string | undefined;
  /**
   * The runtime's tags for the `<head>`: inline, or by URL with their preloads. A page that does
   * not hydrate gets only the boot entry; one that goes out in parts runs the runtime `async`.
   */
  head(inline: boolean, hydrates: boolean, parted: boolean): string;
}

/** A compiled page: it paints into `w`, flushing at the end of its `<head>` and at each `@await`. */
export type PageRender = (
  w: HtmlWriter,
  data: unknown,
  io: PageIo,
  ioc: unknown,
  props: unknown,
) => void | Promise<void>;

/** What a route module hands over. */
export interface RouteModule {
  readonly page: PageRender;
  readonly runtime: RuntimeInfo | undefined;
  readonly alternates: AlternatesInfo | undefined;
  /** The bytes each chunk holds (SDD-70 §3.9); `STREAM_BUFFER` when absent. */
  readonly buffer?: number;
  /** The request's container, opened before anything resolves, when the route needs one. */
  readonly root?: (ctx: RenderContext) => unknown;
  /** Whether the page is handed that container. */
  readonly ioc?: boolean;
  /** The route's own resolution of `data` and the layout props, on the edge. */
  readonly resolve?: (ctx: RenderContext, root: unknown) => Promise<readonly [data: unknown, layout: unknown]>;
}

/** The `render(ctx)` of a route module. */
export function renderRoute(route: RouteModule, ctx: RenderContext): ReadableStream<Uint8Array> {
  return htmlStream(
    async (w) => {
      const root = route.root?.(ctx);
      const [data, layout] =
        route.resolve === undefined
          ? [ctx.data !== undefined ? ctx.data : {}, ctx.layout]
          : await route.resolve(ctx, root);
      await route.page(w, data, pageIo(route, ctx), route.ioc === true ? root : undefined, layout);
    },
    route.buffer === undefined ? {} : { highWaterMark: route.buffer },
  );
}

/** The `io` of one request. */
function pageIo(route: RouteModule, ctx: RenderContext): PageIo {
  const runtime = route.runtime;
  const alternates = route.alternates === undefined ? undefined : alternatesHtml(route.alternates, ctx.url);
  const nonce = ctx.nonce ? ` nonce="${ctx.nonce}"` : '';
  return {
    nonce: ctx.nonce,
    onError: ctx.onError,
    runtime,
    alternates,
    head: (inline, hydrates, parted) =>
      runtime === undefined ? '' : (alternates ?? '') + runtimeHead(runtime, inline, hydrates, parted, nonce),
  };
}

/**
 * The runtime's tags: the boot entry, then — for a page that hydrates — the runtime inline or by
 * URL with its preloads. A page in parts runs it `async`: a plain module waits for the whole
 * document, and the parts are the point.
 *
 * A page that hydrates also carries the listener that keeps the gestures of the user until the
 * runtime arrives: inside, so that nothing can be pressed before it. One that does not hydrate has
 * neither: not one byte of script.
 *
 * `boot` rides every page (fudic is offline-first, so the Service Worker is registered whether or
 * not the page has JavaScript of its own); empty means the project has no worker, and then there
 * is no tag. Neither entry is preloaded and its PIECES are: a preload of a file whose `<script>`
 * follows buys nothing, while what the coordinator imports the browser cannot discover until it
 * has parsed it. No pieces is an app with a worker, which preloads nothing. What the page raises
 * at load goes at low priority, after what the first paint waits for. Inline, there are no
 * preloads; and with nothing to embed (dev builds nothing) the entry goes by URL. Every tag
 * carries the response's nonce: under `'strict-dynamic'` one without it does not load.
 */
function runtimeHead(runtime: RuntimeInfo, inline: boolean, hydrates: boolean, parted: boolean, nonce: string): string {
  const main = `<script type="module"${parted ? ' async' : ''}${nonce}`;
  let head = runtime.boot === '' ? '' : `<script type="module"${nonce} src="${runtime.boot}"></script>`;
  if (!hydrates) return head;
  head += `<script${nonce}>${GESTURE_LISTENER}</script>`;
  if (inline) return head + (runtime.inline === '' ? `${main} src="${runtime.main}"></script>` : `${main}>${runtime.inline}</script>`);
  const preload = runtime.pieces.length === 0 ? [] : [runtime.main, ...runtime.pieces];
  for (const url of preload) head += `<link rel="modulepreload"${nonce} href="${url}">`;
  for (const url of runtime.later ?? []) head += `<link rel="modulepreload" fetchpriority="low"${nonce} href="${url}">`;
  return head + `${main} src="${runtime.main}"></script>`;
}

/**
 * The `<link rel="canonical">`, a `<link rel="alternate" hreflang>` per locale and `x-default`.
 * Each is the URL of THIS request with the prefix changed — so a route with parameters points at
 * the same page — and absolute, on `site` or, without it, on the request's origin. The `root`
 * locale has no prefix and is the `x-default`; without one, `x-default` is the URL without prefix.
 */
export function alternatesHtml(a: AlternatesInfo, url: URL): string {
  let path = url.pathname;
  if (path.startsWith(a.base)) path = path.slice(a.base.length - 1);
  // The path without the page's own prefix, `/` for its home: `/es/about` and `/about` are `/about`.
  const rest = path.slice(a.locale === a.root ? 0 : a.locale.length + 1) || '/';
  const at = (a.site ?? url.origin) + a.base;
  // A language's home is `/es`, the URL its page is served at, and the root one's is the base.
  const href = (l: string): string => (l === a.root ? at + rest.slice(1) : at + l + (rest === '/' ? '' : rest));
  const link = (rel: string, lang: string, to: string): string =>
    `<link rel="${rel}"${lang === '' ? '' : ` hreflang="${lang}"`} href="${escapeAttr(to)}">`;
  return (
    link('canonical', '', href(a.locale)) +
    a.locales.map((l) => link('alternate', l, href(l))).join('') +
    link('alternate', 'x-default', at + rest.slice(1))
  );
}
