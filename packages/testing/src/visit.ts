/**
 * `visit`: one route, painted as `vite dev` paints it (§3.7, §4.9).
 *
 * The URL is matched with the plugin's routing, the page is drained through the plugin's own
 * wrapper with `load` imported by vitest's graph — or handed `data` in its place — and what
 * `load` or `layout` throws is answered as the dev server answers it: `_error.fud` with the
 * status of the problem. The HTML becomes the whole document, its declarative shadow roots
 * applied, and hydration is installed over it.
 */

import { classifyError, pageModuleOf, renderErrorPage, matchRouteBuild, type RouteBuild } from '@fudic/vite/harness';
import { serverRoot } from './api.js';
import { showPage } from './document.js';
import { graphOf } from './graph.js';
import { chunkMap, hydrate, withRoute } from './hydrate.js';
import { loadWrapper, renderPage, routeFacts } from './page.js';
import { settled } from './pending.js';
import { projectOf } from './project.js';
import type { ProviderOverride } from './providers.js';
import { enterWorld, harnessOf, type Harness, type WorldOptions } from './session.js';
import { enterLocale } from './upgrade.js';
import { applyFixture, type FixtureLines } from './fixture.js';

declare global {
  /**
   * What each route's `load` returns, by its URL pattern: the `.d.ts` fudic generates for a route's
   * `.fudapi` adds its line (finding 103). Empty outside a project.
   */
  interface FudicRouteData {}
}

/** `url` without its query string or fragment. */
type PathOf<U extends string> = U extends `${infer P}?${string}` ? P : U extends `${infer P}#${string}` ? P : U;

/** The segments of a path: `/blog/x/` → `['blog', 'x']`. */
type Segments<P extends string> = P extends `/${infer A}/${infer R}`
  ? [A, ...Segments<`/${R}`>]
  : P extends `/${infer A}`
    ? A extends ''
      ? []
      : [A]
    : [];

/** Whether the segments of a path fit those of a pattern, a `:param` taking any one. */
type Fits<Ps extends string[], Ks extends string[]> = Ps extends [infer P, ...infer PR extends string[]]
  ? Ks extends [infer K, ...infer KR extends string[]]
    ? K extends `:${string}`
      ? Fits<PR, KR>
      : K extends P
        ? Fits<PR, KR>
        : false
    : false
  : Ks extends []
    ? true
    : false;

/** The patterns of `FudicRouteData` that `path` fits, by its segments. */
type PatternsOf<Ps extends string[]> = {
  [K in keyof FudicRouteData & string]: Fits<Ps, Segments<K>> extends true ? K : never;
}[keyof FudicRouteData & string];

/** The patterns a URL fits: as it is, or without its first segment, a locale's prefix. */
type RoutesOf<U extends string> = [PatternsOf<Segments<PathOf<U>>>] extends [never]
  ? Segments<PathOf<U>> extends [string, ...infer Rest extends string[]]
    ? PatternsOf<Rest>
    : never
  : PatternsOf<Segments<PathOf<U>>>;

/** A `later` field as a test may give it: its value, or a promise of it. */
type Given<T> = { readonly [K in keyof T]: T[K] extends Promise<infer V> ? V | Promise<V> : T[K] };

/**
 * What `data` of a visit to `url` may be: what its route's `load` returns, `later` fields as a
 * value or a promise. `unknown` for a URL that is no literal, or that fits no route with `load`.
 */
export type DataOf<U extends string> = string extends U
  ? unknown
  : [RoutesOf<U>] extends [never]
    ? unknown
    : FudicRouteData[RoutesOf<U>] extends infer T
      ? Given<T>
      : never;

/**
 * `data` hands `load`'s place a value of the test; `fixture`, `answers` and `services` name what the
 * route's fixture holds, applied as the workbench applies them (SDD-82 §3.10).
 */
export interface VisitOptions<Data = unknown> extends WorldOptions, FixtureLines {
  /**
   * Takes the place of what `load` returns, typed by it: a `later` field as a value or a promise.
   * `layout(ctx, data)` runs all the same, with it.
   */
  readonly data?: Data;
}

export interface Visited extends Harness {
  /** The whole page: `<html>`, `<head>` and `<body>`. */
  readonly document: Document;
  /** The status the dev server would answer with. */
  readonly status: number;
}

/** The query string of `url`, `?` included; empty when it has none. */
function searchOf(url: string): string {
  const at = url.indexOf('?');
  return at === -1 ? '' : url.slice(at);
}

/** The path of `url` inside the app: its query dropped and `base` stripped, as `vite dev` reads it. */
function pathnameOf(url: string, base: string): string {
  const path = url.split('?')[0]!;
  return path.startsWith(base) ? path.slice(base.length - 1) : path;
}

/** What the last visit's `load` or `layout` threw that was no `HttpError`: a bug, not an answer. */
let unexpected: unknown;

/** What the last visit threw unexpectedly, once; `undefined` when it threw nothing of the kind. */
export function takeUnexpected(): unknown {
  const error = unexpected;
  unexpected = undefined;
  return error;
}

/**
 * What the dev server answers for `url`: the HTML, its status, and the page that painted it —
 * none for the minimal error page of an app without `_error.fud`, which hydrates nothing.
 */
interface Answer {
  readonly html: string;
  readonly status: number;
  readonly page: RouteBuild | undefined;
}

/**
 * Where the dev server sends a page asked without its locale prefix, in an app where every locale
 * carries one (finding 88): the same page in the first locale — a visit has no `Accept-Language`
 * — or `null` when that is no page either. With the first locale at the root, such a URL is
 * already its page.
 */
function localeHome(pathname: string): string | null {
  const { base, routes, locales, prefixFirst } = projectOf();
  const first = locales[0];
  if (!prefixFirst || locales.length < 2 || locales.some((l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`))) return null;
  // A language's home is `/es`, the URL its page is served at (finding 171).
  const prefixed = pathname === '/' ? `/${first!}` : `/${first!}${pathname}`;
  return matchRouteBuild(routes, prefixed) === null ? null : `${base}${prefixed.slice(1)}`;
}

/** `_error.fud` painted with `problem`, as the dev server paints it for `pathname`. */
async function errorAnswer(problem: Parameters<typeof renderErrorPage>[1], pathname: string, fallback: RouteBuild | undefined): Promise<Answer> {
  const { base, errorPage } = projectOf();
  // A visit has no browser behind it, so no `Referer` and no way back; home is the app's `base`.
  const origin = { path: pathname, home: base };
  if (errorPage === undefined) {
    return { html: await renderErrorPage(null, problem, '', origin), status: problem.status, page: fallback };
  }
  const mod = await loadWrapper(pageModuleOf(errorPage), routeFacts(errorPage));
  return { html: await renderErrorPage(mod, problem, '', origin), status: problem.status, page: errorPage };
}

/** The page the dev server answers for `url`, with its status; the route's fixture applied first. */
async function answer(url: string, options: VisitOptions): Promise<Answer> {
  const { base, routes } = projectOf();
  const pathname = pathnameOf(url, base);
  const rb = matchRouteBuild(routes, pathname);
  if (rb === null) {
    const home = localeHome(pathname);
    if (home !== null) throw new Error(`visit('${url}'): redirected with 302 to ${home} — visit that URL instead`);
    // No route: the dev server's `404`, with the app's error page (finding 102).
    return errorAnswer({ status: 404, title: 'Not Found' }, pathname, undefined);
  }
  const cookie = await applyFixture(url, rb, options, options.data);
  // The request a browser would send for it: what carries the criterion of the fixture.
  const request = cookie === undefined ? undefined : new Request(new URL(url, location.origin), { headers: { cookie } });
  try {
    // `data` of a route with `load` went to the bench, which hands it as `load`'s; of one without, it is the page's.
    const data = rb.analysis.hasLoad ? undefined : options.data;
    return { html: await renderPage(pageModuleOf(rb), routeFacts(rb), rb.route.pattern, `${pathname}${searchOf(url)}`, data, undefined, request), status: 200, page: rb };
  } catch (error) {
    const failure = classifyError(error, true);
    if (failure.kind === 'error' && failure.unexpected) unexpected = error;
    if (failure.kind === 'redirect') {
      throw new Error(`visit('${url}'): redirected with ${failure.status} to ${failure.location} — visit that URL instead`);
    }
    return errorAnswer(failure.problem, pathname, rb);
  }
}

/**
 * Make `html` — a whole page — the document, hydration installed over the components of
 * `file` compiled for `locale` (none without a `file`), and hand back the page with `status`.
 */
export async function showDocument(
  html: string,
  file: string | undefined,
  status: number,
  providers: readonly ProviderOverride[],
  locale?: string,
): Promise<Visited> {
  // The minimal error page has no module, and nothing on it to hydrate.
  const chunks = file === undefined ? undefined : chunkMap(graphOf(file).components.values(), locale);
  // Before the page is parsed: its components are its locale's, whatever an earlier page defined.
  enterLocale(locale ?? projectOf().locale, chunks?.keys() ?? []);
  const body = showPage(html);
  if (chunks !== undefined) hydrate(body, withRoute(chunks, document, file!, locale), providers);
  await settled();
  // Onto the harness, not spread from it: `invalidated` is a getter, and a spread would freeze it.
  return Object.assign(harnessOf(document), { document, status });
}

/** Visit `url` and hand back the page a test reads and drives. */
export async function visit<U extends string>(url: U, options: VisitOptions<DataOf<U>> = {}): Promise<Visited> {
  const providers = enterWorld(options, url);
  await serverRoot();
  const { html, status, page } = await answer(url, options);
  return showDocument(html, page?.absPath, status, providers, page?.locale);
}
