/**
 * The EDGE PASS (BUG-09 §3.1): the route wrappers that run on the SERVER — prerender at
 * build time, `vite preview`, and one day a real edge deployment.
 *
 * It exists because of where its output must NOT go. These wrappers call `@server load(ctx)`
 * in process, so their module graph pulls in the `@server` region and everything it
 * imports: database clients, tokens, internal URLs. They used to be emitted with
 * `this.emitFile({ type: 'chunk' })`, which made them chunks of the CLIENT build — published
 * under `/assets/`, announced by the manifest and served by any static host.
 *
 * So this is a third nested build, like the Service Worker's and the link pass's, and for
 * a reason of the same family: its output is consumed by someone who is not the browser.
 * The plugin writes it OUTSIDE `outDir`, because `outDir` is what gets published.
 *
 * `withLoad: true` is what separates it from the link pass, which emits the same routes
 * with `withLoad: false` precisely so the Service Worker never receives server code. That
 * difference is also why this pass needs the host's `resolve.alias`: its wrappers BUNDLE
 * `@fudic/ssr` instead of leaving it external, so they have to be able to resolve it.
 */

import { build, type Plugin } from 'vite';
import { builtinModules } from 'node:module';
import { type ResolveIo } from '@fudic/compiler';
import { type RouteBuild } from './discover.js';
import { emitRenderChunk, routeApi } from './wrapper.js';
import { runtimeUrls, type RuntimeEntries } from './constants.js';
import { loadWithSourceMap } from './inputmaps.js';
import { routeNameLookup, routeUsesDi } from './client.js';
import { NO_STYLES, type ProjectStyles } from './transform.js';
import { compileFud } from './compile.js';
import type { BuildReporter } from './report.js';
import { safeName } from './link.js';
import { EDGE_PREFIX, FUNCTIONS_FILE, FUNCTIONS_ID } from './constants.js';
import { SERVER_ROOT_ID } from './api-root.js';
import { nestedTarget, serializeMap, type NestedArtifact, type NestedOutputOptions } from './nested.js';
import { LinkedAssets } from './linked-assets.js';
import { snippetPlugin } from './snippet-modules.js';
import { alternatesOf, idWithoutLocale, localePlugin, localeTarget, pageModuleOf, withLocale, type LocaleContext } from './i18n.js';

/** The input name of `functions.mjs`. */
const FUNCTIONS_ENTRY = 'functions';
/** The input name of the server root (SDD-60 §4.6). */
const ROOT_ENTRY = 'fudic-root';

export interface EdgeResult {
  /** Every emitted file, in no particular order. Written outside `outDir` by the caller. */
  readonly chunks: readonly NestedArtifact[];
  /** Route pattern → its entry file name, relative to the edge directory. */
  readonly entries: ReadonlyMap<string, string>;
  /** The file name of the server root, when the pass built one (SDD-60 §4.6). */
  readonly root?: string;
}

const EMPTY: EdgeResult = { chunks: [], entries: new Map() };

/** What the edge pass builds besides the routes (SDD-56). */
export interface EdgeExtras {
  /** Modules the deploy target's platform gives (SDD-92 §4.7): left as imports, like Node's builtins. */
  readonly external?: (id: string) => boolean;
  /**
   * `_error.fud`, rendered under `/_fudic/error/:status` and in no route table: once per
   * locale, each under its own pattern, when the app has two or more (SDD-58 §4.5).
   */
  readonly errorPages?: readonly RouteBuild[];
  /** The app's locales, when it has them (SDD-58 §4.6): each route compiled for its own. */
  readonly locale?: LocaleContext;
  /** The text of the `functions.mjs` module, when the app has server functions. */
  readonly functions?: string;
  /**
   * The server variant of the generated modules (SDD-60 §3.11, §4.4): `fudic:<id>` and the
   * server root, by id; `undefined` for an id that is not one of them.
   */
  readonly api?: (id: string) => string | undefined;
  /**
   * The id of the server root, built as an entry of its own (`fudic-root.js`): the build loads
   * it once to find a duplicate or a wrong folder, prerender or not (SDD-60 §4.6).
   */
  readonly root?: string;
  /**
   * The workbench's own build (SDD-82 §4.7): each route's wrapper reads the bench, as dev's does,
   * for the requests of its criteria.
   */
  readonly bench?: boolean;
  /**
   * The folder the output is written to. Each map names its sources relative to it, so a map
   * read from any other depth sends a stack frame to a file that does not exist.
   */
  readonly outDir?: string;
}

const BUILTINS = new Set(builtinModules);

/** `node:async_hooks`, and `fs` written without its prefix. */
export function isNodeBuiltin(id: string): boolean {
  return id.startsWith('node:') || BUILTINS.has(id);
}

/** Structural view of a bundler output; see the same note in the link pass. */
interface OutputChunkLike {
  readonly type: string;
  readonly fileName: string;
  readonly code?: string;
  readonly map?: unknown;
  readonly isEntry?: boolean;
  readonly facadeModuleId?: string | null;
}
interface BundleOutputLike {
  readonly output: readonly OutputChunkLike[];
}

/**
 * The plugin of the nested build. It serves the wrappers, the generated modules of the
 * `.fudapi` and `functions.mjs`, and compiles `.fud`.
 */
/** `__vitePreload(() => import("…"), [])`, with or without its `import.meta.url`. */
const VITE_PRELOAD = /__vitePreload\(\s*\(\)\s*=>\s*(import\((?:"[^"]*"|'[^']*')\))\s*,\s*\[\]\s*(?:,\s*import\.meta\.url\s*)?\)/gu;

/** A chunk's code with Vite's preload helper taken off every dynamic `import()`. */
export function unwrapPreload(code: string): string {
  return code.replace(VITE_PRELOAD, '$1');
}

export function edgePlugin(
  builds: readonly RouteBuild[],
  io: ResolveIo,
  base: string,
  styles: ProjectStyles = NO_STYLES,
  assets?: LinkedAssets,
  runtimeFor: (pattern: string) => RuntimeEntries = () => runtimeUrls(base, ''),
  /** The host's reporter: what this pass compiles again is not said twice (SDD-35 §4.4). */
  reporter?: BuildReporter,
  extras: EdgeExtras = {},
): Plugin {
  // Resolved once for the pass: the render module of a route publishes its name (SDD-39
  // §4.7), and this pass renders the very pages the prerender writes.
  const routeNameOf = routeNameLookup(builds, io);
  const renderable = [...builds, ...(extras.errorPages ?? [])];
  // Modules whose text the pass already has: `functions.mjs`, only when there are functions.
  const fixed = new Map<string, string>();
  if (extras.functions !== undefined) fixed.set(FUNCTIONS_ID, extras.functions);
  return {
    name: 'fudic:edge',
    // Vite wraps every dynamic `import()` of a client build in its preload helper, even with
    // `modulePreload: false`, and that helper answers a failed import with `window.dispatchEvent`:
    // under Node, a handler module that does not load said «window is not defined» and nothing
    // else (finding 52). Node needs the `import()` alone. Last, after Vite has written it, and on
    // the same lines, so the map still holds.
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        for (const item of Object.values(bundle)) {
          if (item.type === 'chunk') item.code = unwrapPreload(item.code);
        }
      },
    },
    resolveId(id) {
      return id.startsWith(EDGE_PREFIX) || fixed.has(idWithoutLocale(id)) || extras.api?.(id) !== undefined ? id : null;
    },
    load(id) {
      const text = fixed.get(idWithoutLocale(id)) ?? extras.api?.(id);
      if (text !== undefined) return text;
      if (!id.startsWith(EDGE_PREFIX)) {
        return loadWithSourceMap(id);
      }
      const pattern = id.slice(EDGE_PREFIX.length);
      const rb = renderable.find((b) => b.route.pattern === pattern);
      if (rb === undefined) {
        return null;
      }
      return emitRenderChunk({
        pageModule: pageModuleOf(rb),
        hasDi: routeUsesDi(rb.absPath, io),
        ...routeApi(rb, SERVER_ROOT_ID, false),
        ...(rb.analysis.buffer !== undefined ? { buffer: rb.analysis.buffer } : {}),
        withLoad: true, // the edge resolves data in process
        ...(extras.bench === true ? { bench: true } : {}),
        runtime: runtimeFor(pattern),
        ...alternatesOf(rb, extras.locale?.locales, base, extras.locale?.site, extras.locale?.prefixFirst),
      });
    },
    async transform(_code, id) {
      const target = localeTarget(extras.locale, io, id);
      const { path } = target;
      if (!path.endsWith('.fud')) {
        return null;
      }
      // The same module the host bundle compiled, from the build's memory (`compileFud`).
      const compiled = await compileFud(path, target.io, routeNameOf(path, target.locale), styles, assets, target.i18n);
      /* v8 ignore next -- `compileFud` returns null only for a non-`.fud` id, and that was checked above. */
      if (compiled === null) return null;
      // What the emit had to say about the file, which this pass used to drop (SDD-35 §1.1).
      reporter?.report(this, compiled.result.diagnostics, path);
      // With its map: the edge chunks are what a stack trace of a render comes from.
      return compiled.module;
    },
  };
}

/**
 * Run the edge pass for every route that is not excluded.
 *
 * Entry file names are stable and unhashed — `<safeName>.js` — because nothing caches
 * them: they are read from disk by Node, by name, and never fetched over HTTP. That is
 * also what lets `vite preview` find a route's wrapper by convention instead of through a
 * URL published in the manifest.
 */
export async function runEdgePass(
  root: string,
  base: string,
  builds: readonly RouteBuild[],
  io: ResolveIo,
  alias: unknown,
  nested: NestedOutputOptions,
  styles: ProjectStyles = NO_STYLES,
  assets: LinkedAssets = new LinkedAssets(base),
  /**
   * What a route's head is handed about the runtime (SDD-45 §4.4, §4.5). See `runLinkPass`
   * for why it is passed in rather than computed.
   */
  runtimeFor: (pattern: string) => RuntimeEntries = () => runtimeUrls(base, ''),
  /** Where this pass reports what it compiles; the host's, so nothing is said twice. */
  reporter?: BuildReporter,
  extras: EdgeExtras = {},
): Promise<EdgeResult> {
  const routes = builds.filter((rb) => rb.decision.mode !== 'excluded');
  if (routes.length === 0 && extras.functions === undefined) {
    return EMPTY;
  }

  const input: Record<string, string> = {};
  for (const rb of routes) {
    input[safeName(rb.route.pattern)] = EDGE_PREFIX + rb.route.pattern;
  }
  for (const page of extras.errorPages ?? []) {
    input[safeName(page.route.pattern)] = EDGE_PREFIX + page.route.pattern;
  }
  // In an app with languages, what no route brings in — `functions.mjs` and the root — enters
  // as the first locale's: the pages of that locale and the functions share ONE graph, so a
  // module that keeps data is one instance for both, and the graph is compiled once.
  // One locale tags nothing (SDD-71): its untagged graph is already compiled for it.
  const home = (extras.locale?.locales.length ?? 0) < 2 ? undefined : extras.locale!.locales[0];
  const atHome = (id: string): string => (home === undefined ? id : withLocale(id, home));
  if (extras.functions !== undefined) input[FUNCTIONS_ENTRY] = atHome(FUNCTIONS_ID);
  if (extras.root !== undefined) input[ROOT_ENTRY] = atHome(extras.root);

  const output = (await build({
    configFile: false,
    root,
    base,
    logLevel: 'error',
    plugins: [
      snippetPlugin(),
      ...(extras.locale === undefined ? [] : [localePlugin(extras.locale)]),
      edgePlugin(routes, io, base, styles, assets, runtimeFor, reporter, extras),
    ],
    // Forwarded verbatim, for the same reason as the Service Worker's build: this one runs
    // with `configFile: false`, so a project that resolves `@fudic/*` through aliases —
    // every project the CLI scaffolds — would not resolve them here.
    ...(alias === undefined ? {} : { resolve: { alias: alias as never } }),
    build: {
      write: false,
      ...(extras.outDir === undefined ? {} : { outDir: extras.outDir }),
      emptyOutDir: false,
      // The host's, as every nested build (BUG-06 §5): this output is what every connector
      // deploys to the edge, where each byte is uploaded, counted against a limit and parsed
      // when the server starts. Minified in one place, the build, so no connector has to do it.
      // A `@server load` that throws still names the line someone wrote: the map below goes
      // with every chunk, and whoever runs it in Node turns source maps on.
      minify: nested.minify,
      // The host's target, as the other nested builds (SDD-83 §3.9): the same `@code` is lowered
      // the same way for the page that renders it and for the browser that hydrates it.
      ...nestedTarget(nested),
      // Always, whatever the host asked for its client (SDD-60 §4.6): this output never reaches a
      // browser, and an error in a handler has to name the `.ts` of `src/server` and its line.
      sourcemap: true,
      // Node runs this output, and Vite's preload helper wraps every dynamic `import()` in
      // code that touches `document`: `functions.mjs` would answer 500 to every call.
      modulePreload: false,
      rollupOptions: {
        input,
        // Node reads this output, so its builtins stay imports: bundled, each one would be
        // the browser stub Vite leaves in their place — `AsyncLocalStorage` behind every
        // `inject()` of a request (SDD-56 §4.6), or a `node:crypto` of a `@server`.
        external: extras.external === undefined ? isNodeBuiltin : (id: string) => isNodeBuiltin(id) || extras.external!(id),
        // `render`, `data` and `paths` are reached through the manifest and by the
        // prerender, never through a static import the bundler can see.
        preserveEntrySignatures: 'strict',
        output: {
          format: 'es',
          // `functions.mjs` by name: an adapter mounts it, and the extension says it is ESM to
          // a Node that has no `package.json` to ask in `.fudic/edge`.
          entryFileNames: (chunk: { readonly name: string }) =>
            chunk.name === FUNCTIONS_ENTRY ? FUNCTIONS_FILE : '[name].js',
          chunkFileNames: 'c/[name]-[hash].js',
        },
      },
    },
  })) as unknown as BundleOutputLike;

  const chunks: NestedArtifact[] = [];
  const entries = new Map<string, string>();
  const byModuleId = new Map<string, string>();

  for (const item of output.output) {
    if (item.type !== 'chunk') {
      continue;
    }
    /* v8 ignore next -- a bundler item of type `chunk` always carries its code. */
    const code = item.code ?? '';
    const map = serializeMap(item.map);
    chunks.push(
      map === undefined
        ? { fileName: item.fileName, code }
        : { fileName: item.fileName, code, map },
    );
    if (item.isEntry === true && item.facadeModuleId != null) {
      byModuleId.set(item.facadeModuleId, item.fileName);
    }
  }

  for (const rb of routes) {
    const fileName = byModuleId.get(EDGE_PREFIX + rb.route.pattern);
    /* v8 ignore next -- every listed route is an input of this build, so it has an entry chunk. */
    if (fileName !== undefined) {
      entries.set(rb.route.pattern, fileName);
    }
  }

  const rootFile = extras.root === undefined ? undefined : byModuleId.get(extras.root);
  return rootFile === undefined ? { chunks, entries } : { chunks, entries, root: rootFile };
}
