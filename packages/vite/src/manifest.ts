/**
 * Manifest assembly (SDD-20 §4.2): turn the ordered `RouteBuild` list into the contract
 * the server and the Service Worker both read. Single source, matched first-hit by
 * specificity (which the route order already encodes).
 *
 * Per route: its mode, its TOPOLOGICAL deps (the SW's `require` is synchronous, so it
 * must know what to load before what), and the policy of its generated data endpoint.
 * The app's headers live here so server and SW cannot diverge (SDD-84 §3.7).
 *
 * What this does NOT emit is a URL — any URL (SDD-27 §5.4). Not the prerendered HTML
 * file, which belongs to the edge and whose naming here made the Service Worker download
 * a document per route instead of rendering it (BUG-02); and not a chunk either, because
 * chunk names derive from the pattern and the tag, and carry the build id rather than a
 * content hash. The record states what cannot be derived: WHICH components, in WHICH
 * order, and whether the route has data.
 */

import {
  type CachePolicy,
  type DataPolicy,
  type ManifestFile,
  type PagePolicy,
  type ManifestHeaders,
  type RouteRecord,
} from '@fudic/transport';
import { type RouteBuild } from './discover.js';
import { isLinkable } from './mode.js';
import { parseTtl } from './swconfig.js';
import { FUD0392, FUD0396, type FileDiagnostic } from '@fudic/diagnostics';

export interface ManifestInputs {
  readonly build: string;
  readonly base: string;
  /** The three `.headers` files, as the manifest carries them (SDD-84 §3.7). */
  readonly headers: ManifestHeaders;
  /**
   * The component chunk NAMES a route needs, topologically ordered, or `null` when the
   * link pass produced no entry chunk for it (FUD0399).
   *
   * Names, not URLs (SDD-27 §5.4): where a chunk lives is derivable from its name and the
   * build id, so the manifest states only what cannot be derived — which components, in
   * which order.
   */
  readonly depsOf: (route: RouteBuild) => readonly string[] | null;
  /** Emit `sw` records at all (no `sw.json` → no Service Worker). */
  readonly serviceWorker: boolean;
  /**
   * Tag → what its hydration chunk statically imports, transitively (SDD-17 §4.7).
   *
   * The one exception to "the manifest states names, never URLs": these chunks are SHARED,
   * so they keep a content hash and nothing about them is derivable. The Service Worker
   * warms them with the tag's own chunk; without them the first interaction pays network
   * for the framework code the component imports.
   */
  readonly hydrateDeps?: Readonly<Record<string, readonly string[]>>;
  /**
   * Tag → the published runtime pieces its chunk and those shared chunks import statically,
   * transitively (BUG-53 §4.1). By their published URL, origin-absolute: they do not live
   * under `assets`, so they are written after the folded chunk names and never folded.
   */
  readonly hydratePieces?: Readonly<Record<string, readonly string[]>>;
  /** The pieces the first hydration of any tag loads, left out of `hydratePieces` (`hydrateRuntime`). */
  readonly hydrateRuntime?: readonly string[];
  /** Tag prefix → the folder of the library that published those tags (`libs`). */
  readonly libs?: Readonly<Record<string, string>>;
  /**
   * The early hints of a route, as `Link` values (SDD-70 §3.10). Absent when the app turned them
   * off (`earlyHints: false`), and then no route carries any.
   */
  readonly hintsOf?: (route: RouteBuild) => readonly string[];
  /**
   * The page a response paints when no route matched or `load` failed (`_error.fud`), whose
   * hints `hintsOf` gives too (SDD-73 §3.3). Absent when the app has none.
   */
  readonly errorPage?: RouteBuild;
}

export interface ManifestResult {
  readonly file: ManifestFile;
  readonly diagnostics: readonly FileDiagnostic[];
}

const DEFAULT_DATA_POLICY: DataPolicy = { policy: 'cache-first', ttl: null };

/** Read the route's data policy from its declared strategy. */
function dataPolicyOf(rb: RouteBuild, out: FileDiagnostic[]): DataPolicy {
  const declared = rb.analysis.strategy.strategy.data;
  if (declared === undefined) {
    return DEFAULT_DATA_POLICY;
  }
  const ttl = parseTtl(declared.ttl);
  if (ttl === undefined) {
    out.push(FUD0392({ file: rb.absPath, where: 'load', ttl: declared.ttl }));
    return DEFAULT_DATA_POLICY;
  }
  return { policy: (declared.policy ?? 'cache-first') as CachePolicy, ttl };
}

/**
 * The page policy. `persist` is the surviving shape of SDD-19's incremental mode, and
 * it carries ONE rule: a route never has two TTLs — the HTML expires with its data.
 */
function pagePolicyOf(rb: RouteBuild, data: DataPolicy, out: FileDiagnostic[]): PagePolicy | undefined {
  const declared = rb.analysis.strategy.strategy.page;
  if (declared?.cache !== 'persist') {
    return undefined; // 'never' is the default; no need to spell it out
  }
  const ttl = parseTtl(declared.ttl);
  if (ttl !== null && ttl !== undefined && ttl !== data.ttl) {
    out.push(FUD0396({ file: rb.absPath }));
  }
  return { cache: 'persist', ttl: data.ttl };
}

/**
 * The directory every one of `paths` lives in, trailing slash included, or `''` when they do
 * not share one (BUG-31 §T5).
 *
 * Cut at the last `/` of the FIRST path and verified against the rest, rather than folding a
 * character-wise common prefix: a character-wise fold on `assets/element-…` and
 * `assets/effect-…` returns `assets/e`, which is not a directory, and slicing names by it
 * would leave the reader joining paths that never existed.
 */
function commonDir(paths: readonly string[]): string {
  const first = paths[0];
  if (first === undefined) return '';
  const dir = first.slice(0, first.lastIndexOf('/') + 1);
  return dir !== '' && paths.every((p) => p.startsWith(dir) && !p.slice(dir.length).includes('/'))
    ? dir
    : '';
}

/** Build the manifest file from the discovered routes. */
export function buildManifest(
  routes: readonly RouteBuild[],
  inputs: ManifestInputs,
): ManifestResult {
  const diagnostics: FileDiagnostic[] = [];
  const records: RouteRecord[] = [];
  // Each list of hints once, named by index from its routes: most routes of an app announce
  // the same runtime, and the file goes to every browser with a worker.
  const hintLists: (readonly string[])[] = [];
  const hintIndex = new Map<string, number>();
  const hintList = (hints: readonly string[]): number => {
    const key = JSON.stringify(hints);
    let index = hintIndex.get(key);
    if (index === undefined) {
      index = hintLists.length;
      hintLists.push(hints);
      hintIndex.set(key, index);
    }
    return index;
  };

  for (const rb of routes) {
    const { decision } = rb;
    if (decision.mode === 'excluded') {
      continue;
    }
    // With no Service Worker a `sw` route still has to be reachable: the server renders
    // it on demand, which is exactly what `ssr` means to the client.
    const mode = decision.mode === 'sw' && !inputs.serviceWorker ? 'ssr' : decision.mode;

    // Everything the SW may render carries the same payload — `ssg` included, which is
    // the whole of BUG-02 §4.6. What it may render is `isLinkable`, the same predicate
    // the link pass uses, so the manifest can never promise a chunk that was not built.
    // Without a Service Worker nothing links at all.
    const deps = !inputs.serviceWorker || !isLinkable(decision) ? null : inputs.depsOf(rb);
    // What a backend needs to stream the page as the Node render does: its buffer and what it
    // announces before the page (SDD-70 §3.9, §3.10).
    const hints = inputs.hintsOf?.(rb) ?? [];
    const stream = {
      ...(rb.analysis.buffer === undefined ? {} : { buffer: rb.analysis.buffer }),
      ...(hints.length === 0 ? {} : { hints: hintList(hints) }),
    };
    if (deps === null) {
      // No `deps` key at all: its ABSENCE is what tells the router this route is the
      // server's, whatever its mode says (SDD-27 §5.4). An empty list would mean the
      // opposite — renderable, with no components.
      records.push({ pattern: rb.route.pattern, mode, ...stream });
      continue;
    }

    const dataPolicy = dataPolicyOf(rb, diagnostics);
    const page = pagePolicyOf(rb, dataPolicy, diagnostics);
    records.push({
      pattern: rb.route.pattern,
      mode,
      deps,
      // The data endpoint is GENERATED from the route's `@server`, never hand-written: one
      // source, two callers — the edge in process, the SW over HTTP (§4.5). The URL is
      // derived from the pattern, so its POLICY is what states the route has one. Since
      // SDD-40 one response carries two things, so `layout(ctx, data)` alone is reason
      // enough for the route to have an endpoint.
      ...(rb.analysis.hasLoad || rb.analysis.hasLayout ? { dataPolicy } : {}),
      ...(page === undefined ? {} : { page }),
      ...stream,
    });
  }
  const errorHints = inputs.errorPage === undefined ? [] : (inputs.hintsOf?.(inputs.errorPage) ?? []);

  // The dependency names, factored (BUG-31 §T5): the directory they share is stated once at
  // the top of the file instead of on every one of them.
  const hydrate = inputs.hydrateDeps ?? {};
  const pieces = inputs.hydratePieces ?? {};
  const assets = commonDir(Object.values(hydrate).flat());
  const suffix = `-${inputs.build}.js`;
  const tags = [...new Set([...Object.keys(hydrate), ...Object.keys(pieces)])];
  const folded = Object.fromEntries(
    tags.map((tag) => [
      tag,
      [
        // `element-<build>.js` → `element`. Now that a shared chunk carries the build id like
        // every other derived name, the tail is arithmetic and the manifest stops writing it
        // out per dependency (BUG-31 §T5). A chunk that kept its hash — a name collision, which
        // `planRename` degrades rather than breaks — keeps its whole name, and the `.js` it
        // ends in is what tells the reader which of the two it is holding.
        ...(hydrate[tag] ?? []).map((d) => {
          const name = d.slice(assets.length);
          return name.endsWith(suffix) ? name.slice(0, -suffix.length) : name;
        }),
        // The pieces as they are: a leading `/` is what tells the reader a URL from a name.
        ...(pieces[tag] ?? []),
      ],
    ]),
  );
  return {
    file: {
      build: inputs.build,
      base: inputs.base,
      headers: inputs.headers,
      routes: records,
      ...(hintLists.length === 0 ? {} : { hints: hintLists }),
      // Absent when nothing hydrates, or when every chunk is self-contained: an empty
      // object in the file would say "asked and answered nothing", which is not the case.
      ...(tags.length === 0 ? {} : { hydrate: folded }),
      ...(inputs.hydrateRuntime === undefined || inputs.hydrateRuntime.length === 0
        ? {}
        : { hydrateRuntime: inputs.hydrateRuntime }),
      ...(inputs.libs === undefined || Object.keys(inputs.libs).length === 0 ? {} : { libs: inputs.libs }),
      ...(assets === '' ? {} : { assets }),
      ...(errorHints.length === 0 ? {} : { errorHints }),
    },
    diagnostics,
  };
}
