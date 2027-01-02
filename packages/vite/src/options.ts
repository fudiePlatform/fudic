/**
 * Plugin options and their resolution (SDD-19 §3.2). The user declares a small,
 * declarative config (the "JSON"); the mode of each route is inferred, not declared
 * here. `outDir`/`base` are NOT options — they come from Vite's config (single
 * source). Defaults are filled and `manifestUrl` is validated absolute (FUD0365):
 * SW and WW must load the SAME url, so a relative one would drift.
 */

import { ROUTES_DIR } from '@fudic/conventions';

import { FUD0365, type FileDiagnostic } from '@fudic/diagnostics';
import { EDGE_DIR } from './constants.js';
import { type ModeDefault, type ParamFallback } from './mode.js';

/**
 * A per-route DEFAULT keyed by route pattern. Not an override: a route that declares a mode
 * on its `load` line is the single authority for it (SDD-20 §4.8.2), and this only
 * fills in for routes that declare nothing.
 */
export interface RouteDefault {
  readonly mode: ModeDefault;
}

export interface FudicOptions {
  /** Directory of page `.fud` files, relative to project root. Default: `ROUTES_DIR`. */
  readonly routesDir?: string;
  /** Absolute URL where the route manifest is published. Default: `${base}fudic-routes.json`. */
  readonly manifestUrl?: string;
  /** Global default for eager prerender of static routes. Default: `true`. */
  readonly prerender?: boolean;
  /** A dynamic segment absent from `paths()`: render lazily or 404. Default: `'lazy'`. */
  readonly paramFallback?: ParamFallback;
  /** Per-route defaults keyed by route pattern (e.g. `'/admin'`). The page wins. */
  readonly defaults?: Readonly<Record<string, RouteDefault>>;
  /**
   * Whether the dev server checks the project's types live (SDD-35 §4.5). Default: `true`.
   * `@fudic/testing` turns it off: a vitest run has nobody watching an overlay, and checking
   * the whole project there is time every run pays for nothing.
   */
  readonly liveCheck?: boolean;
  /**
   * Whether an edit in a page's SERVER graph — a route with no `@client`, a layout, the `.ts` a
   * `load` imports — reloads the browser (BUG-51). Default: `true`. `@fudic/workbench` turns it
   * off: it reruns its criteria on save by itself, and a reload took its page from under them.
   */
  readonly serverReload?: boolean;
  /**
   * Stamps every element a `.fud` writes with `data-fud-src="<file>:<line>:<column>"`, the place
   * of its opening tag. Default: `false`. Dev only — a build never carries it. `@fudic/workbench`
   * turns it on, so a criterion that fails names the line of the element.
   */
  readonly sourceLocations?: boolean;
  /**
   * Whether the build reads `sw.json` and emits a Service Worker. Default: `true`. `false` builds
   * the same project without one, as if it had no `sw.json`: a second build of one app to compare
   * the two shapes, without a second project root that cannot see the app's `.fudapi`.
   */
  readonly sw?: boolean;
  /**
   * Where the edge pass writes the server bundle and the preview reads it, relative to the
   * project root. Default: `EDGE_DIR`. A second build of the same root names its own, or it
   * overwrites the bundle the first one's preview serves.
   */
  readonly edgeDir?: string;
  /**
   * The pages whose root registry the host that mounts them fills, by path: `@fudic/testing`'s
   * host pages, whose services the test gives as `providers` (finding 86). `FUD0680` — an
   * `inject` nothing registers — is not asked of them: what registers is not in the page. Neither
   * is `FUD1640`: the icon a test gives is a value, so the page carries them all.
   */
  readonly providedByHost?: RegExp;
  /**
   * Where a link takes its language (SDD-58 §4.8), read the app's base from its `vite.config.ts`
   * instead of the bundler's: `@fudic/testing`'s, since Vitest serves every project at `/`, and a
   * link to `/sub/x` of an app under `/sub/` came out as `/es/sub/x` (finding 169).
   */
  readonly baseFromViteConfig?: boolean;
}

export interface ResolvedOptions {
  readonly routesDir: string;
  readonly base: string;
  readonly manifestUrl: string;
  readonly prerender: boolean;
  readonly paramFallback: ParamFallback;
  readonly defaults: Readonly<Record<string, RouteDefault>>;
  readonly sw: boolean;
  readonly edgeDir: string;
}

export interface ResolveOptionsResult {
  readonly options: ResolvedOptions;
  readonly diagnostics: readonly FileDiagnostic[];
}

const DEFAULT_MANIFEST_NAME = 'fudic-routes.json';

/** Absolute = a root-absolute path (`/…`) or a full URL with a scheme (`https:…`). */
function isAbsoluteUrl(url: string): boolean {
  return url.startsWith('/') || /^[a-z][a-z0-9+.-]*:/iu.test(url);
}

/** Fill defaults from user options and Vite's `base`; validate `manifestUrl`. */
export function resolveOptions(user: FudicOptions = {}, base = '/'): ResolveOptionsResult {
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const manifestUrl = user.manifestUrl ?? `${normalizedBase}${DEFAULT_MANIFEST_NAME}`;

  const diagnostics: FileDiagnostic[] = [];
  if (!isAbsoluteUrl(manifestUrl)) {
    diagnostics.push(FUD0365({ file: manifestUrl }));
  }

  return {
    options: {
      routesDir: user.routesDir ?? ROUTES_DIR,
      base: normalizedBase,
      manifestUrl,
      prerender: user.prerender ?? true,
      paramFallback: user.paramFallback ?? 'lazy',
      defaults: user.defaults ?? {},
      sw: user.sw ?? true,
      edgeDir: user.edgeDir ?? EDGE_DIR,
    },
    diagnostics,
  };
}
