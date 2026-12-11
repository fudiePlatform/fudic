/**
 * URL derivation (SDD-27 §5.4) — the one place that turns a manifest record into the
 * URLs of the files it needs.
 *
 * The manifest used to carry those URLs written out, hash included. It does not any more,
 * for one reason: they are DERIVABLE. A route's render chunk is named after its pattern
 * (`safeName`), a component's chunk is named after its tag, and every chunk of the `link`
 * and `client` passes carries the build id instead of a content hash. So a record only has
 * to say WHICH components it needs; WHERE each file lives is arithmetic.
 *
 * The rule that makes this safe is that there is exactly ONE implementation of that
 * arithmetic, and it lives here, in the package both callers already depend on. The build
 * names the files with the same `safeName` this module derives from; the Service Worker
 * and the main thread ask this module. Two implementations would drift silently — the
 * files would be there and nobody would find them.
 */

import { DATA_PREFIX } from '@fudic/conventions';
import { safeName, type RouteRecord } from './manifest.js';

/** Where the generated `@server load` endpoints live (SDD-20 §4.5): `/_fudic/data`. */
export { DATA_PREFIX };

/** Output directory of the `link` pass: the chunks the Service Worker links by hand. */
export const LINK_DIR = 'sw/c';

/** Output directory of the `client` pass: one hydration chunk per component. */
export const CLIENT_DIR = 'assets/h';

export interface UrlResolver {
  /** Tag prefix → the folder of the library that published it: what the resolver was given. */
  readonly libs: Readonly<Record<string, string>>;
  /**
   * The route's own render chunk, or `null` when the Service Worker cannot render this
   * route at all — see `RouteRecord.deps`. A record with no `deps` is not a record with
   * an empty dependency list; it is a route only the server can serve.
   */
  renderUrl(record: RouteRecord): string | null;
  /** A component's render chunk, for the `link` pass. */
  depUrl(name: string): string;
  /** A component's hydration chunk, for the `client` pass. */
  hydrateUrl(name: string): string;
  /**
   * The generated data endpoint of a pattern, `:param` placeholders NOT filled — the
   * caller fills them with `fillParams`, because it is the one holding the match.
   *
   * TOTAL on purpose: whether a route HAS data is `dataPolicy`, and asking two different
   * questions in one call would leave the caller with a branch it can never take.
   */
  dataUrl(pattern: string): string;
  /**
   * A path the caller already assembled, with `base` applied — the placement half alone.
   *
   * It used to be the exception that proved the rule: a chunk a hydration chunk imported
   * kept a content hash, so the manifest had to write its name out. Since BUG-31 §T5 those
   * chunks carry the build id like everything else, so the manifest states WHICH chunk and
   * `hydrateDeps` does the arithmetic; this only places the result.
   */
  assetUrl(path: string): string;
}

/**
 * Join `base` with a path, collapsing the double slash a trailing `base` leaves. `base`
 * always ends in `/` — Vite normalizes it — so this only has to fix that one seam.
 */
function join(base: string, path: string): string {
  return `${base}${path}`.replace(/\/{2,}/gu, '/');
}

/**
 * The name of the hydration chunk a URL points at — `/assets/h/en/app-cart-<build>.js` →
 * `en/app-cart` — or `undefined` for any other URL. `url` and the resolver's own URLs are read
 * against `location`, so an absolute and a root-relative spelling of one file name the same.
 *
 * The inverse of `hydrateUrl`, and here for the reason that one is: the worker and a page with
 * no worker both name a chunk by its URL and look its graph up by name (BUG-53 §4.3), and two
 * copies of this arithmetic would drift.
 */
export function hydrateNameOf(
  urls: UrlResolver,
  url: string,
  location: string,
): string | undefined {
  const href = new URL(url, location).href;
  // The app's own chunks, then each library's: a name is found under the one that published it.
  for (const pattern of [urls.hydrateUrl('*'), ...Object.values(urls.libs).map((dir) => `${dir}${LIBRARY_CLIENT}*.js`)]) {
    const [head, tail] = new URL(pattern, location).href.split('*') as [string, string];
    if (href.length > head.length + tail.length && href.startsWith(head) && href.endsWith(tail)) {
      return href.slice(head.length, -tail.length);
    }
  }
  return undefined;
}

/** Where a published library keeps its hydration chunks and its render chunks, under its folder. */
const LIBRARY_CLIENT = 'h/';
const LIBRARY_RENDER = 'r/';

/**
 * A library's folder for `name`, or `undefined` when no library published it: the prefix of its
 * tag (`ui-theme` → `ui`), past the locale's directory (`en/ui-theme`), looked up in `libs`.
 */
function libraryOf(libs: Readonly<Record<string, string>>, name: string): { readonly dir: string; readonly rest: string } | undefined {
  const tag = name.slice(name.lastIndexOf('/') + 1);
  const dash = tag.indexOf('-');
  const dir = dash === -1 ? undefined : libs[tag.slice(0, dash)];
  return dir === undefined ? undefined : { dir, rest: name };
}

export function createUrlResolver(
  base: string,
  build: string,
  /**
   * Tag prefix → the folder of the library that published those tags, once per version of it
   * (`{ "ui": "/_fudic/0.0.0-3f2a91c0/ui/" }`). A tag of a library is found there and not
   * under the app; absent, the app has no library.
   */
  libs: Readonly<Record<string, string>> = {},
): UrlResolver {
  const chunk = (dir: string, name: string): string => join(base, `${dir}/${name}-${build}.js`);
  return {
    libs,
    renderUrl(record: RouteRecord): string | null {
      return record.deps === undefined ? null : chunk(LINK_DIR, safeName(record.pattern));
    },
    depUrl(name: string): string {
      // A dependency a library published is named by its URL, which is already whole.
      if (name.startsWith('/')) return name;
      const lib = libraryOf(libs, name);
      return lib === undefined ? chunk(LINK_DIR, name) : `${lib.dir}${LIBRARY_RENDER}${lib.rest}.js`;
    },
    hydrateUrl(name: string): string {
      const lib = libraryOf(libs, name);
      return lib === undefined ? chunk(CLIENT_DIR, name) : `${lib.dir}${LIBRARY_CLIENT}${lib.rest}.js`;
    },
    dataUrl(pattern: string): string {
      return join(base, `${DATA_PREFIX}${pattern}`);
    },
    assetUrl(path: string): string {
      return join(base, path);
    },
  };
}
