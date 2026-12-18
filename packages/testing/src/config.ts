import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fudic, type FudicOptions } from '@fudic/vite';
import { API_SCHEME, idWithoutLocale, nodeConfigIo, readProject, resolveForLocale } from '@fudic/vite/harness';
import type { Plugin } from 'vite';
import type {} from 'vitest/config';
import { BASE_URL, FILE_EXPORT, OPTIONS_KEY, ROOT_KEY, TEST_TIMEOUT } from './constants.js';

/**
 * A module next to this one, by path: vitest loads a custom environment and a setup file
 * from a file. The extension is this module's own, so the path holds both from `dist` and
 * from source.
 */
function sibling(name: string): string {
  return fileURLToPath(new URL(`./${name}${extname(fileURLToPath(import.meta.url))}`, import.meta.url));
}

/** What a generated module `fudic:<id>` imports in place of `@fudic/http/contract` (SDD-60 §4.4). */
export const CONTRACT = sibling('contract');

/** The `fudic` environment (§4.1). */
export const ENVIRONMENT = sibling('environment');

/** What every test file runs first, inside the environment (§4.4, §4.8). */
export const SETUP = sibling('setup');

/**
 * What vitest would otherwise hand to Node untransformed because it sits under `node_modules`:
 * the generated wrappers — a `.fud` they import means nothing to Node — and this package itself
 * once installed. Its `visit` and `renderLayout` import those wrappers by path, "through vitest's
 * graph"; handed to Node, that import is Node's, which refuses `C:/…` and never compiles a `.fud`
 * (BUG-50: a project installed from a registry failed its first test; the workspace never saw
 * it, because a linked package is not under `node_modules`).
 *
 * `@fudic/http` and `@fudic/forms` too (SDD-66): the server root and every `fudic:<id>` register
 * into them, and they load what they were handed through `import()`. Handed to Node, that import
 * is Node's, which knows no `fudic:` scheme — so an app with a `.fudapi` or a form, installed from
 * a registry, failed every test that visits a page. `@fudic/di` for the same reason: `installPage`
 * imports the IoC module of each owner of a page, so a page with one never hydrated.
 */
export const INLINE = /node_modules[\\/](?:\.fudic-test|@fudic[\\/](?:testing|http|forms|di))[\\/]/u;

/** The pages the harness writes to its cache to mount, lay out or render a snippet in. */
export const HOST_PAGES = /node_modules[\\/]\.fudic-test[\\/]/u;

/**
 * What only the harness runs — the plugin and the compiler, which `mount` asks for a graph
 * and a wrapper — goes to Node as it is: loaded once per worker instead of once per test
 * file, and nothing of it has to share an instance with the test's graph. Installed, they
 * live under `node_modules` and Node gets them anyway; this covers a workspace too.
 */
export const EXTERNAL = /[\\/](?:@fudic|packages)[\\/](?:vite|compiler)[\\/]dist[\\/]/u;

/** A `.fud` imported plain: no query, so its compiled module is the one with `render`. */
function isPlainFud(id: string): boolean {
  return id.endsWith('.fud') && !id.startsWith('\0');
}

/** A test file, whatever its extension: what imports the app as a page of its locale would. */
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;

/**
 * In an app with `locales`, a test is a module of its first locale (SDD-58 §4.6), as the pages
 * it mounts are: what it imports — a `.fud`, a `fudic:<id>`, a module it mocks — is the module of
 * that locale's graph, and not a second copy with contracts of its own that nobody fills.
 */
function testLocale(): Plugin {
  let root = '';
  let locale: string | undefined;
  return {
    name: 'fudic:test-locale',
    enforce: 'pre',
    configResolved(config) {
      root = config.root;
      // One locale tags nothing (SDD-71): the untagged graph is already compiled for it.
      const locales = readProject(root, false, nodeConfigIo()).config?.locales ?? [];
      locale = locales.length < 2 ? undefined : locales[0];
    },
    resolveId(id, importer) {
      if (locale === undefined || importer === undefined || !TEST_FILE.test(importer)) return null;
      return resolveForLocale((i, from, o) => this.resolve(i, from, o), id, { importer, locale }, root);
    },
  };
}

/**
 * The plugins a project's `vitest.config.ts` needs: its `fudic()` — which reads `fudic.json`
 * and the `.fudapi` of the app as `vite dev` does — and the one that puts vitest in the `fudic`
 * environment at `http://localhost/`, and the one that hands a `.fudapi` its contract (SDD-60 §4.4).
 */
export function fudicTest(options: FudicOptions = {}): Plugin[] {
  return [
    // First: what a test imports is resolved for the app's locale before the plugin claims it.
    testLocale(),
    // No live type check: nobody watches an overlay in a test run (decision 8.1.13). And the host
    // pages of `mount` and the rest live in the cache: their root registry is the test's, filled
    // with its `providers`, so an `inject` none of them registers is no error there (finding 86).
    // Vitest serves every project at `/`: a link takes its language after the app's own base,
    // the one its `vite.config.ts` names (finding 169).
    fudic({ liveCheck: false, providedByHost: HOST_PAGES, baseFromViteConfig: true, ...options }),
    {
      name: 'fudic:test',
      config: (user) => ({
        test: {
          // One process per worker that runs many files, not one per file (BUG-51): loading the
          // compiler, Oxc's addon and the plugin is most of what a test file cost, ~1 s each.
          // The setup drops the app's modules between files, so no state crosses from one to
          // the next. Processes and not threads: Oxc's native addon on a `worker_thread` is what
          // crashed Node with an access violation. A project that chose its own keeps it.
          pool: user.test?.pool ?? 'forks',
          isolate: user.test?.isolate ?? false,
          // The first `mount` or `visit` of a file compiles its pieces cold inside the test: on a
          // CI or a busy machine that alone passes Vitest's 5 s. A project that chose its own keeps it.
          testTimeout: user.test?.testTimeout ?? TEST_TIMEOUT,
          environment: ENVIRONMENT,
          environmentOptions: {
            happyDOM: {
              url: BASE_URL,
              // happy-dom would fetch a page's `<link>` and `<script src>` from the real network,
              // where nothing listens: the harness imports every module itself, and a sheet is
              // the browser's to load (§1.1). Disabled, and taken as loaded.
              settings: {
                disableCSSFileLoading: true,
                disableJavaScriptFileLoading: true,
                handleDisabledFileLoadingAsSuccess: true,
              },
            },
          },
          setupFiles: [SETUP],
          provide: {
            [ROOT_KEY]: resolve(user.root ?? process.cwd()),
            [OPTIONS_KEY]: { ...options, base: user.base ?? '/' },
          },
          server: { deps: { inline: [INLINE], external: [EXTERNAL] } },
        },
      }),
      transform(code, id) {
        // The file, without the locale a test imported it in: `mount` compiles it for its own.
        const file = idWithoutLocale(id);
        if (!isPlainFud(file)) return null;
        return { code: `${code}\nexport const ${FILE_EXPORT} = ${JSON.stringify(file)};\n`, map: null };
      },
    },
    {
      // A function of a `.fudapi` is the page's call and the server's contract in one graph.
      name: 'fudic:test-contract',
      enforce: 'pre',
      resolveId: (id, importer) => (id === '@fudic/http/contract' && importer?.startsWith(API_SCHEME) === true ? CONTRACT : null),
    },
  ];
}
