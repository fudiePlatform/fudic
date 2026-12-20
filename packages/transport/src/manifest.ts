/**
 * The manifest — the contract between compiler, server and Service Worker
 * (SDD-20 §4.2). The plugin emits it; the server and the SW read it. NOBODY else
 * writes routes.
 *
 * Two properties drive the shape:
 *  - `match` must be SYNCHRONOUS, because `respondWith()` can only be called during
 *    the fetch dispatch (§4.4.1). So the file is compiled once into a `RouteTable`
 *    that lives in the SW's memory, and re-hydrated from its own cache — never the
 *    network — after a recycle.
 *  - `deps` is TOPOLOGICAL, because the linker's `require()` is synchronous: the SW
 *    has to know what to load before what without parsing the source (§4.3).
 */

import type { ManifestHeaders } from './headers.js';
import { createUrlResolver, type UrlResolver } from './urls.js';

/**
 * What the BUILD decided. Only one of the three is a runtime decision for the SW:
 *
 *  - `ssr` the server, always. The SW does not intercept and does not download its chunk.
 *  - `ssg` the build wrote HTML for a cold start. In the SW it behaves exactly like `sw`.
 *  - `sw`  no prerendered HTML. Nothing else changes.
 *
 * So for the fetch handler the partition is `ssr` against EVERYTHING ELSE (BUG-02 §3.2).
 * `ssg` keeps its meaning in the build (prerender) and loses it in the client.
 */
export type RouteMode = 'ssr' | 'ssg' | 'sw';

export type CachePolicy =
  | 'cache-first'
  | 'network-first'
  | 'stale-while-revalidate'
  | 'network-only';

/** Policy for a route's DATA. Only data has a TTL: it is the only thing that ages. */
export interface DataPolicy {
  readonly policy: CachePolicy;
  readonly ttl: number | null; // ms; null = no expiry
}

/** Persistence of a `sw` route's HTML. Default is NOT to persist (§4.4.4). */
export interface PagePolicy {
  readonly cache: 'never' | 'persist';
  /** ms. With `persist` it is the DATA's ttl: a route never has two TTLs. */
  readonly ttl: number | null;
}

/**
 * A filesystem-safe chunk base name from a route pattern: `/blog/:slug` → `blog-slug`,
 * `/` → `index`.
 *
 * It lives HERE, not in the build, because both sides need it and they must agree. The
 * build names the route's chunk with it; the runtime derives that name back from the
 * pattern (SDD-27 §5.4). Two copies of this function would drift without a single test
 * failing — the files would exist and nobody would ask for them.
 */
export function safeName(pattern: string): string {
  const s = pattern.replace(/[^a-z0-9]+/giu, '-').replace(/^-+|-+$/gu, '');
  return s.length > 0 ? s : 'index';
}

/**
 * One route. Note what is NOT here: URLs.
 *
 * Not the URL of a prerendered HTML file — that is a file of the EDGE, whose whole job is
 * the first visit (TTFB, SEO, no-JS); whoever serves it locates it by convention, never
 * through this contract. Naming it here turned the router into a per-route document cache
 * and switched the render off (BUG-02 §3.1).
 *
 * And not the URL of any chunk either (SDD-27 §5.4). Chunk names are derivable from the
 * pattern and the tag, and they carry the build id rather than a content hash, so the only
 * thing a record has to state is WHICH components the route needs. `UrlResolver` does the
 * rest, in one place.
 */
export interface RouteRecord {
  readonly pattern: string;
  readonly mode: RouteMode;
  /**
   * Component chunk NAMES — no directory, no hash, no extension — in TOPOLOGICAL order,
   * because the linker's `require` is synchronous and must load what comes first, first.
   *
   * Its PRESENCE is the capability signal: a record with `deps` is one the Service Worker
   * can render, whatever its `mode` says; a record without it is a route only the server
   * can serve. An enumerated `ssg` route is exactly that case — it is prerendered, so its
   * mode is not `ssr`, but the SW does not carry the enumeration and must not render an
   * id that `paths()` never listed. An empty list is a renderable route with no
   * components, which is a different thing from an absent one.
   */
  readonly deps?: readonly string[];
  /** Present exactly when the route declares `@server load`, and thus has a data endpoint. */
  readonly dataPolicy?: DataPolicy;
  readonly page?: PagePolicy;
  /**
   * The bytes the page stream holds before it sends, when the route's `load` line says
   * `buffer` (SDD-70 §3.9). Absent: `STREAM_BUFFER`. For a backend that renders the route
   * itself; the Node render has it compiled in.
   */
  readonly buffer?: number;
  /**
   * The `Link` values to send before the page (SDD-70 §3.10): as a `103 Early Hints` while
   * `load` runs, and on the final response. The index of its list in the file's `hints`, which
   * holds each list once — most routes of an app announce the same runtime. Absent when there
   * are none or the app turned them off (`earlyHints: false`). `routeHints` reads it.
   */
  readonly hints?: number;
}

/** The `Link` values a route announces, ready to use and in order. */
export function routeHints(file: Pick<ManifestFile, 'hints'>, route: Pick<RouteRecord, 'hints'>): readonly string[] {
  return route.hints === undefined ? [] : (file.hints?.[route.hints] ?? []);
}

export interface ManifestFile {
  readonly build: string;
  /**
   * The app's public base path (Vite's `base`). It used to be baked into every URL of
   * every record; now that the records carry names instead, it is stated once and the
   * resolver applies it.
   */
  readonly base: string;
  /** The app's headers (SDD-84 §3.7): `page.headers`, `sw.headers` and `assets.headers`. */
  readonly headers: ManifestHeaders;
  /** Ordered by DESCENDING specificity: `match` returns the FIRST hit. */
  readonly routes: readonly RouteRecord[];
  /** Each list of `Link` values the routes announce, once; a route names its list by index. */
  readonly hints?: readonly (readonly string[])[];
  /**
   * Component tag → the chunks its hydration chunk statically imports, transitively
   * (SDD-17 §4.7), and after them the published runtime pieces under all of those, by their
   * origin-absolute URL (BUG-53 §4.1). Paths as the build named them, `base` excluded like
   * everywhere here; `hydrateGraphOf` is the one reader.
   *
   * WHICH chunks a tag needs is the one thing about it that is not derivable — where each
   * one lives has been arithmetic since BUG-31 §T5, so the names here are bare. Without this
   * list a warm deposits the tag's chunk and leaves its imports to the network — inside the
   * gesture, which is the one place warm exists to keep clear. It lives in the MANIFEST and
   * not in the page (§4.6): both are purged by the same build id, while a prerendered HTML
   * outlives its build.
   */
  readonly hydrate?: Readonly<Record<string, readonly string[]>>;
  /**
   * The published runtime pieces the first hydration of ANY tag loads, by their origin-absolute
   * URL: named once here and left out of every `hydrate` entry, and added back to the graph of
   * each tag by `hydrateGraphOf`. Absent when there are none.
   */
  readonly hydrateRuntime?: readonly string[];
  /**
   * Tag prefix → the folder of the library that published those tags (`/_fudic/<version>-<print>/
   * <short>/`): its hydration chunks under `h/` and its render chunks under `r/`, shared by every
   * app of the origin. Absent when the app uses no library.
   */
  readonly libs?: Readonly<Record<string, string>>;
  /**
   * The directory every `hydrate` name is relative to, trailing slash included — stated ONCE
   * instead of on each of the hundreds of entries below it (BUG-31 §T5).
   *
   * The build writes those chunks into one directory (`assetsDir`, the host's to configure),
   * so repeating it per dependency was the same string over and over. Absent when the deps
   * share no directory, and then the names are whole paths again: the reader joins with `''`
   * and nothing special happens.
   */
  readonly assets?: string;
  /**
   * The `Link` values of `_error.fud` (SDD-73 §3.3), for a response that paints it: no route
   * matched, or `load` failed. Built like a route's `hints`; absent when there are none — no
   * `_error.fud`, or `earlyHints: false`.
   */
  readonly errorHints?: readonly string[];
}

export interface RouteMatch {
  readonly record: RouteRecord;
  readonly params: Readonly<Record<string, string>>;
}

/** The compiled, synchronous view of the manifest. Lives in the SW's memory. */
export interface RouteTable {
  readonly build: string;
  readonly headers: ManifestHeaders;
  /** Record → URLs. The only implementation of that arithmetic (SDD-27 §5.4). */
  readonly urls: UrlResolver;
  /**
   * Match a pathname OF THE ORIGIN — `base` included, as `url.pathname` gives it.
   *
   * The records keep the patterns the build named, base excluded; the prefix lives on the
   * compiled segments (BUG-39). So a table answers about the origin it is served from,
   * which is the only thing the fetch handler has in front of it — and an app published
   * under `/admin/` stops declining every navigation of its own.
   */
  match(pathname: string): RouteMatch | null;
  /** The `sw` template that owns `pathname` — the unit of warming is the TEMPLATE. */
  templateOf(pathname: string): RouteRecord | null;
  /**
   * The URLs a tag's hydration chunk imports — shared chunks with `base` applied, runtime
   * pieces as published — the `HydrateGraph` of this file. Empty for a tag that imports
   * nothing, and empty for a tag this build does not know — a warm asks for what a page says
   * it has, and an unknown tag is a stale page, not an error.
   */
  readonly hydrateDeps: HydrateGraph;
  /**
   * Every record of the manifest, in file order (BUG-31 §T7).
   *
   * `match` and `templateOf` answer about ONE pathname, which is the hot path; this answers
   * about the table, which is what a restart needs: the router rebuilds its index of what is
   * already in the cache by asking each record where its chunk would live.
   */
  records(): readonly RouteRecord[];
}

interface CompiledRoute {
  readonly segments: readonly string[];
  readonly record: RouteRecord;
}

/** Path segments, query stripped, empty ones dropped. `/` → `[]`. */
export function segmentsOf(path: string): string[] {
  // `indexOf` rather than `split(...)[0]`: an index access under
  // `noUncheckedIndexedAccess` needs a fallback for a case `split` cannot produce, and an
  // unreachable fallback is a branch no test can ever cover.
  const query = path.indexOf('?');
  const pathname = query === -1 ? path : path.slice(0, query);
  return pathname.split('/').filter((s) => s.length > 0);
}

/** Fill `:param` placeholders of a URL template. Values are percent-encoded. */
export function fillParams(template: string, params: Readonly<Record<string, string>>): string {
  return template
    .split('/')
    .map((seg) => {
      if (!seg.startsWith(':')) {
        return seg;
      }
      const value = params[seg.slice(1)];
      return value === undefined ? seg : encodeURIComponent(value);
    })
    .join('/');
}

/** Match one compiled pattern against concrete parts, collecting params. */
function matchSegments(
  pattern: readonly string[],
  parts: readonly string[],
): Record<string, string> | null {
  if (pattern.length !== parts.length) {
    return null;
  }
  const params: Record<string, string> = {};
  for (let i = 0; i < pattern.length; i += 1) {
    const seg = pattern[i]!;
    const part = parts[i]!;
    if (seg.startsWith(':')) {
      params[seg.slice(1)] = decodeURIComponent(part);
      continue;
    }
    if (seg !== part) {
      return null;
    }
  }
  return params;
}

/** Pure and synchronous: the file becomes a table the fetch handler can query. */
export function compileManifest(file: ManifestFile): RouteTable {
  // `base` goes on the COMPILED segments and never on the record (BUG-39).
  //
  // What the fetch handler has in front of it is `url.pathname` — the whole path of the
  // origin, base included — while a record stores the pattern the build named, base
  // excluded like every other name in this file. Matching one against the other made an
  // app published under `/admin/` decline every navigation of its own: no render, no warm,
  // and an empty `routes-` cache, so it did not open offline. Invisible while `base` was
  // `/`, which is every app until there are two on one origin.
  //
  // The record is left alone because it is what derives the chunk URL, and `renderUrl`
  // applies `base` itself: prefixing it here would apply it twice.
  const prefix = segmentsOf(file.base);
  const compiled: CompiledRoute[] = file.routes.map((record) => ({
    segments: [...prefix, ...segmentsOf(record.pattern)],
    record,
  }));
  const match = (pathname: string): RouteMatch | null => {
    const parts = segmentsOf(pathname);
    for (const route of compiled) {
      const params = matchSegments(route.segments, parts);
      if (params !== null) {
        return { record: route.record, params };
      }
    }
    return null;
  };
  const urls = createUrlResolver(file.base, file.build, file.libs);
  return {
    build: file.build,
    headers: file.headers,
    urls,
    match,
    templateOf(pathname: string): RouteRecord | null {
      const hit = match(pathname);
      return hit !== null && hit.record.mode === 'sw' ? hit.record : null;
    },
    records(): readonly RouteRecord[] {
      return compiled.map((route) => route.record);
    },
    hydrateDeps: hydrateGraphOf(file),
  };
}

/**
 * Every file a hydration chunk needs, in no particular order: the shared chunks and the
 * published runtime pieces it imports statically, transitively. The chunk itself is not in it.
 * Read off the manifest; empty for a name the manifest does not know.
 */
export type HydrateGraph = (name: string) => readonly string[];

/**
 * The graph of every hydration chunk, read off `hydrate` (BUG-53 §3).
 *
 * The one reader of that field: the worker warms with it. A page with no worker does not read
 * the manifest at all; its coordinator carries the graph of its own route, written in by the
 * build. Two readers would drift exactly like two `hydrateUrl`s.
 */
export function hydrateGraphOf(file: ManifestFile): HydrateGraph {
  const urls = createUrlResolver(file.base, file.build, file.libs);
  // The names are relative to `file.assets` and carry the build id implicitly, both
  // stated once for all of them (BUG-31 §T5). A name that already ends in `.js` kept a
  // content hash — a collision `planRename` declined to resolve — and is used as it is.
  // A leading `/` is a published runtime piece (BUG-53 §4.1): origin-absolute and outside
  // `base`, so it is written as it will be asked for.
  const dir = file.assets ?? '';
  // The pieces every hydration loads, stated once in the file, belong to the graph of each tag.
  const runtime = file.hydrateRuntime ?? [];
  return (name) => [
    ...(file.hydrate?.[name] ?? []).map((dep) =>
      dep.startsWith('/')
        ? dep
        : urls.assetUrl(dir + (dep.endsWith('.js') ? dep : `${dep}-${file.build}.js`)),
    ),
    ...runtime,
  ];
}

/**
 * Read the manifest from the SHELL CACHE — no network. It entered there with the
 * `install` precache, and a recycled SW rehydrates from it before the first
 * navigation it can serve (§4.4.1). Rejects when it is not cached: the caller then
 * simply does not intercept.
 */
export async function loadManifest(url: string, cache: Cache): Promise<RouteTable> {
  // `ignoreVary` for the reason of BUG-04 §2.4.1, and it is not a degraded failure: the
  // manifest is a SERVABLE shell entry, so a document can rewrite its key by asking for
  // it. A miss here throws, `boot()` gives up, the router never becomes ready and the
  // Service Worker stops intercepting altogether — silently, until the next build.
  const response = await cache.match(url, { ignoreVary: true });
  if (response === undefined) {
    throw new Error(`fudic: manifest not in cache (${url})`);
  }
  return compileManifest((await response.json()) as ManifestFile);
}
