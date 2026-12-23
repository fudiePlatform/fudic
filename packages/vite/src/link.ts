/**
 * The LINK PASS (SDD-20 §4.3): a second Rollup output whose chunks the Service Worker
 * can link by hand, because it may not `import()`.
 *
 * Same sources, different format: `format: 'cjs'` with named exports gives exactly the
 * `exports`/`require` shape the linker's `new Function` evaluates, and `@fudic/ssr`
 * stays external — it is bundled INTO the Service Worker and handed to chunks as a
 * builtin, so it is never downloaded twice.
 *
 * It runs with `write: false` inside `generateBundle`, so the resulting chunks are
 * emitted as assets of the main build: one write phase, and their final hashed names
 * are known in time for the manifest.
 */

import { build, type Plugin } from 'vite';
import { type ResolveIo } from '@fudic/compiler';
import { safeName } from '@fudic/transport';
import { type RouteBuild } from './discover.js';
import { isLinkable } from './mode.js';
import { emitRenderChunk } from './wrapper.js';
import { runtimeUrls, type RuntimeEntries } from './constants.js';
import { routeNameLookup, routeUsesDi } from './client.js';
import { NO_STYLES, type ProjectStyles } from './transform.js';
import { compileFud } from './compile.js';
import type { BuildReporter } from './report.js';
import { LINK_DIR, LINK_PREFIX } from './constants.js';
import { loadWithSourceMap } from './inputmaps.js';
import { nestedTarget, serializeMap, type NestedOutputOptions } from './nested.js';
import { LinkedAssets } from './linked-assets.js';
import { alternatesOf, localeChunkFileNames, localePlugin, localeTarget, pageModuleOf, type LocaleContext } from './i18n.js';
import { renderKey, type PublishedLibrary } from './library.js';
import { snippetPlugin } from './snippet-modules.js';

export interface LinkChunk {
  readonly fileName: string;
  readonly code: string;
  /** Its Source Map v3, when the host asked for one. Omitted otherwise (BUG-05 §3.2). */
  readonly map?: string;
}

export interface LinkResult {
  /** Every emitted chunk, in no particular order. */
  readonly chunks: readonly LinkChunk[];
  /** Route pattern → its entry chunk file name. */
  readonly entries: ReadonlyMap<string, string>;
  /** Route pattern → its dependencies, TOPOLOGICALLY ordered (deps first). */
  readonly deps: ReadonlyMap<string, readonly string[]>;
}

const EMPTY: LinkResult = { chunks: [], entries: new Map(), deps: new Map() };

/**
 * Structural view of a bundler output. Declared here rather than imported because the
 * exact type name moves between Vite's Rollup and Rolldown surfaces; what this pass
 * needs from a chunk has been stable for a decade.
 */
interface OutputChunkLike {
  readonly type: string;
  readonly fileName: string;
  readonly code?: string;
  readonly map?: unknown;
  readonly imports?: readonly string[];
  readonly isEntry?: boolean;
  readonly facadeModuleId?: string | null;
}
interface BundleOutputLike {
  readonly output: readonly OutputChunkLike[];
}

/**
 * A filesystem-safe chunk base name from a route pattern — re-exported, never redefined.
 *
 * It lived here as a second copy of the one in `@fudic/transport`, byte for byte. The
 * comment beside that one says why there must not be two: the build names the chunk with it
 * and the runtime derives the name back, so a drift between the copies is a set of files
 * nobody asks for, with no test failing.
 */
export { safeName } from '@fudic/transport';

/**
 * The plugin of the nested build. Deliberately NOT `fudic()` itself: re-entering the
 * whole plugin would mean guarding every hook against recursion. This one only knows
 * how to serve the linked wrappers and compile `.fud`.
 */
function linkPlugin(
  builds: readonly RouteBuild[],
  io: ResolveIo,
  base: string,
  styles: ProjectStyles = NO_STYLES,
  assets: LinkedAssets | undefined,
  /** Always given: `runLinkPass` has the default, and this is its one caller. */
  runtimeFor: (pattern: string) => RuntimeEntries,
  /** The host's reporter: what this pass compiles again is not said twice (SDD-35 §4.4). */
  reporter: BuildReporter | undefined,
  /** The locales, when the app has them (SDD-58 §4.6): each route compiled for its own. */
  locale: LocaleContext | undefined,
  /** The browser variant of the generated modules, `fudic:<id>` and its root (SDD-60 §3.11). */
  api: ((id: string) => string | undefined) | undefined,
): Plugin {
  // The Service Worker renders the same pages the edge does, so it publishes the same route
  // names (SDD-39 §4.7): one map, resolved once for the pass.
  const routeNameOf = routeNameLookup(builds, io);
  return {
    name: 'fudic:link',
    resolveId(id) {
      return id.startsWith(LINK_PREFIX) || api?.(id) !== undefined ? id : null;
    },
    load(id) {
      const generated = api?.(id);
      if (generated !== undefined) return generated;
      if (!id.startsWith(LINK_PREFIX)) {
        // A workspace package arrives as its built `dist/*.js`; its own map is the link back
        // to the `.ts`, and nothing else in this nested build goes looking for it.
        return loadWithSourceMap(id);
      }
      const pattern = id.slice(LINK_PREFIX.length);
      const rb = builds.find((b) => b.route.pattern === pattern);
      if (rb === undefined) {
        return null;
      }
      return emitRenderChunk({
        pageModule: pageModuleOf(rb),
        // No `api`, on purpose: with `withLoad: false` it would change nothing, and the omission is
        // the statement — the SW imports neither `load`, `paths` nor `layout` (§4.5). What it
        // takes of the `.fudapi` is the types of `load`, as JSON (SDD-70 §3.7).
        ...(rb.analysis.hasLoad || rb.analysis.hasLayout ? { frames: rb.analysis.frames ?? null } : {}),
        hasDi: routeUsesDi(rb.absPath, io),
        withLoad: false, // server code never ships to the client (§4.5)
        ...(rb.analysis.buffer !== undefined ? { buffer: rb.analysis.buffer } : {}),
        runtime: runtimeFor(pattern),
        ...alternatesOf(rb, locale?.locales, base, locale?.site, locale?.prefixFirst),
      });
    },
    async transform(_code, id) {
      const target = localeTarget(locale, io, id);
      const path = target.path;
      if (!path.endsWith('.fud')) return null;
      // The same module the host bundle compiled, from the build's memory (`compileFud`).
      const compiled = await compileFud(path, target.io, routeNameOf(path, target.locale), styles, assets, target.i18n);
      if (compiled === null) return null;
      // What the emit had to say about the file, which this pass used to drop (SDD-35 §1.1).
      reporter?.report(this, compiled.result.diagnostics, path);
      // With its map (BUG-05 §4.2). Dropping it was not a missing feature but a silent one:
      // the nested build would chain its own map onto the GENERATED module and produce a map
      // that is valid, resolves, and never mentions the `.fud`.
      return compiled.module;
    },
  };
}

/**
 * A library's component, in the link pass: required by the URL of its published render chunk
 * instead of bundled into the app's. First of all the plugins, so the id it resolves is already
 * the one for its language when there are several.
 */
function libraryRenderPlugin(libraries: readonly PublishedLibrary[]): Plugin {
  const published = new Map(
    libraries.flatMap((lib) =>
      [...lib.renderNames].map(([key, name]) => [key, lib.renderDeps.get(name)!.at(-1)!] as const),
    ),
  );
  return {
    name: 'fudic:link-library',
    enforce: 'pre',
    async resolveId(id, importer) {
      if (importer === undefined || id.startsWith('\0') || !id.includes('.fud')) return null;
      const resolved = await this.resolve(id, importer, { skipSelf: true });
      const url =
        resolved === null || resolved.external !== false
          ? undefined
          : published.get(renderKey(resolved.id.replace(/\\/gu, '/')));
      return url === undefined ? null : { id: url, external: 'absolute' };
    },
  };
}

/**
 * Depth-first post-order over the chunk graph: a chunk's imports come before it. A library's
 * render chunk, required by its URL, brings what it requires itself ahead of it (`chains`).
 */
function topologicalDeps(
  entry: string,
  importsOf: ReadonlyMap<string, readonly string[]>,
  chains: ReadonlyMap<string, readonly string[]> = new Map(),
): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>([entry]);
  const visit = (fileName: string): void => {
    for (const imported of importsOf.get(fileName) ?? []) {
      if (seen.has(imported)) {
        continue;
      }
      seen.add(imported);
      visit(imported);
      for (const url of chains.get(imported) ?? []) {
        if (seen.has(url)) continue;
        seen.add(url);
        ordered.push(url);
      }
      ordered.push(imported);
    }
  };
  visit(entry);
  return ordered;
}

/**
 * Run the link pass for every LINKABLE route (`isLinkable`, not `mode === 'sw'`).
 * Returns nothing when there are none.
 *
 * A prerendered route needs a chunk too: once the Service Worker is in control it
 * renders every navigation, and without a chunk it had to fall back to downloading the
 * HTML file, which is BUG-02. The cost is bytes in `sw/c/` at build time; nothing extra
 * is downloaded, because `warm` still only brings the template being visited (§4.7).
 */
export async function runLinkPass(
  root: string,
  base: string,
  builds: readonly RouteBuild[],
  io: ResolveIo,
  nested: NestedOutputOptions,
  styles: ProjectStyles = NO_STYLES,
  assets: LinkedAssets = new LinkedAssets(base),
  /**
   * What a route's head is handed about the runtime (SDD-45 §4.4, §4.5), by pattern: the
   * coordinator's URL, the pieces it loads — which the head preloads — and its source, for
   * the layout that asked to carry it inline. All empty for a route with nothing to hydrate:
   * no file and no tag.
   *
   * Passed in rather than computed: the host plugin, this pass and the edge pass each render
   * the same route, and a route whose head named a different module in each would be a page
   * that disagrees with itself depending on who rendered it.
   */
  runtimeFor: (pattern: string) => RuntimeEntries = () => runtimeUrls(base, ''),
  /** Where this pass reports what it compiles; the host's, so nothing is said twice. */
  reporter?: BuildReporter,
  /** The app's locales, when it has them (SDD-58 §4.6). */
  locale?: LocaleContext,
  /**
   * The browser variant of `fudic:<id>` and the browser root, when the app declares `.fudapi`
   * (SDD-60 §3.11): a page the Service Worker renders reads its forms from them.
   */
  api?: (id: string) => string | undefined,
  /** The libraries of the chain, published (`publishLibraries`): their components are required by URL. */
  libraries: readonly PublishedLibrary[] = [],
): Promise<LinkResult> {
  const linkable = builds.filter((rb) => isLinkable(rb.decision));
  if (linkable.length === 0) {
    return EMPTY;
  }

  const input: Record<string, string> = {};
  for (const rb of linkable) {
    input[safeName(rb.route.pattern)] = LINK_PREFIX + rb.route.pattern;
  }

  const output = (await build({
    configFile: false,
    root,
    base,
    logLevel: 'error',
    plugins: [
      snippetPlugin(),
      ...(libraries.length === 0 ? [] : [libraryRenderPlugin(libraries)]),
      ...(locale === undefined ? [] : [localePlugin(locale)]),
      linkPlugin(linkable, io, base, styles, assets, runtimeFor, reporter, locale, api),
    ],
    build: {
      write: false,
      emptyOutDir: false,
      // As in the SW build: the host's (BUG-06 §4.1). Safe for a chunk the linker
      // evaluates by hand, because a minifier renames LOCALS: the names it must not
      // touch are properties of `exports`, and `preserveEntrySignatures: 'strict'` below
      // is what keeps the entry's own exports from being tree-shaken away.
      minify: nested.minify,
      // The host's target, which the plugin derives from the Baseline (SDD-83 §3.9).
      ...nestedTarget(nested),
      // As in the SW build: the plain map, and the caller composes the host's mode (§4.3).
      sourcemap: nested.sourcemap !== false,
      rollupOptions: {
        input,
        // The linker calls `render` through the manifest, not through a static import
        // the bundler can see: without this the entry's exports are tree-shaken away.
        preserveEntrySignatures: 'strict',
        // Bundled into the Service Worker and injected as a linker builtin.
        external: ['@fudic/ssr'],
        output: {
          format: 'cjs',
          exports: 'named',
          entryFileNames: `${LINK_DIR}/[name]-[hash].js`,
          // One build links every locale's routes: each locale's chunks carry its prefix.
          chunkFileNames: localeChunkFileNames(LINK_DIR),
        },
      },
    },
  })) as unknown as BundleOutputLike;

  const chunks: LinkChunk[] = [];
  const importsOf = new Map<string, readonly string[]>();
  const byModuleId = new Map<string, string>();

  for (const item of output.output) {
    if (item.type !== 'chunk') {
      continue;
    }
    const map = serializeMap(item.map);
    chunks.push(
      map === undefined
        ? { fileName: item.fileName, code: item.code ?? '' }
        : { fileName: item.fileName, code: item.code ?? '', map },
    );
    importsOf.set(
      item.fileName,
      (item.imports ?? []).filter((i: string) => !i.startsWith('@fudic/')),
    );
    if (item.isEntry === true && item.facadeModuleId != null) {
      byModuleId.set(item.facadeModuleId, item.fileName);
    }
  }

  // A library's render chunk → what it requires first, in the publication.
  const chains = new Map(
    libraries.flatMap((lib) => [...lib.renderDeps.values()].map((list) => [list.at(-1)!, list.slice(0, -1)] as const)),
  );
  const entries = new Map<string, string>();
  const deps = new Map<string, readonly string[]>();
  for (const rb of linkable) {
    const fileName = byModuleId.get(LINK_PREFIX + rb.route.pattern);
    if (fileName === undefined) {
      continue;
    }
    entries.set(rb.route.pattern, fileName);
    deps.set(rb.route.pattern, topologicalDeps(fileName, importsOf, chains));
  }

  return { chunks, entries, deps };
}
