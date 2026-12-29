/**
 * A fudic library, compiled once per version and published like the framework: under
 * `/_fudic/<version>-<print>/<short>/`, the same bytes for every app of the origin that builds it
 * with the same inputs.
 *
 * Its own pass, and that is what makes the bytes the library's and not the app's. The inputs do
 * not depend on which components an app uses: EVERY component of the library gets its hydration
 * chunk (`h/`) and its render chunk for the Service Worker (`r/`), and every browser module its
 * `exports` names gets its own file (`m/`). What the chunks share goes to `c/`. The framework's
 * pieces are external by URL, as in the app; an earlier library of the chain, by the URL of its
 * own publication. The print is taken over every file, so a change of anything that changes a
 * byte — the framework, the app's languages, the library itself — is another folder, and no URL
 * ever holds two contents.
 *
 * The server half is not here: it is still bundled into each app's server, from the source.
 */

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { build, transformWithOxc, type Plugin } from 'vite';
import { entryComponent, ownsContainer, type ResolveIo } from '@fudic/compiler';
import { findLibraries, type LibraryFs } from '@fudic/resolve';
import { compileFud } from './compile.js';
import { graphOf } from './build-memory.js';
import { localePlugin, localeTarget, withLocale, type LocaleContext } from './i18n.js';
import { loadWithSourceMap } from './inputmaps.js';
import type { LinkedAssets } from './linked-assets.js';
import { nestedTarget, type NestedOutputOptions } from './nested.js';
import type { BuildReporter } from './report.js';
import {
  RUNTIME_SHIM,
  insidePublisher,
  publisherOf,
  runtimeShim,
  shimIdFor,
  shimSpecifier,
  type RuntimeLinkage,
} from './runtime-link.js';
import { transformFudClient, transformFudIoc, type ProjectStyles } from './transform.js';
import { IOC_SUFFIX } from '@fudic/compiler';
import { snippetPlugin } from './snippet-modules.js';

/** A component of a library, by its tag. */
export interface LibraryComponent {
  readonly tag: string;
  /** Absolute path to its `.fud`, forward slashes. */
  readonly path: string;
  /** Whether it declares a provider, and so has an IoC module too. */
  readonly owns: boolean;
}

/** A browser module a library's `exports` names: `@web/ui/pipes/format` → `m/pipes/format.js`. */
export interface LibraryModule {
  /** Absolute path, forward slashes. */
  readonly path: string;
  /** Its file in the publication, without `.js`: `m/pipes/format`. */
  readonly name: string;
}

/** A library of the chain, as found before compiling it. */
export interface LibrarySource {
  readonly name: string;
  /** The name without its scope: `@web/ui` → `ui`. */
  readonly short: string;
  readonly version: string;
  readonly root: string;
  readonly components: readonly LibraryComponent[];
  readonly modules: readonly LibraryModule[];
}

/** One library, published: its folder, its files and what each of its chunks loads. */
export interface PublishedLibrary {
  readonly source: LibrarySource;
  /** `/_fudic/<version>-<print>/<short>/`. */
  readonly dir: string;
  /** Path inside `dir` → bytes. */
  readonly files: ReadonlyMap<string, string>;
  /** The tags it publishes, and their prefixes: what the resolver's table is keyed by. */
  readonly prefixes: readonly string[];
  /** Hydration name (`ui-theme`, `en/ui-theme`) → the URLs its chunk imports, its own folder's and other libraries'. */
  readonly hydrateDeps: ReadonlyMap<string, readonly string[]>;
  /** Render name → the URLs its render chunk requires, in the order the linker loads them, itself last. */
  readonly renderDeps: ReadonlyMap<string, readonly string[]>;
  /** Absolute path of a browser module → its URL. */
  readonly moduleUrls: ReadonlyMap<string, string>;
  /** `renderKey` of a component, with its locale → its render name (`en/ui-theme`), for the app's link pass. */
  readonly renderNames: ReadonlyMap<string, string>;
}

/** What compiling a library needs of the app that builds it. */
export interface LibraryContext {
  readonly io: ResolveIo;
  readonly styles: ProjectStyles;
  readonly assets?: LinkedAssets;
  /** The app's languages: with two or more, one chunk per language under `h/<locale>/`. */
  readonly locale: LocaleContext;
  readonly nested: NestedOutputOptions;
  readonly runtime: RuntimeLinkage;
  readonly reporter?: BuildReporter;
  /**
   * The app's `resolve.alias`, forwarded verbatim: the pass runs with `configFile: false`, so an
   * app that resolves `@fudic/*` through aliases rather than `node_modules` would not resolve
   * them here.
   */
  readonly alias: unknown;
  /**
   * The browser variant of a generated module (`fudic:<id>`, the contract of a `.fudapi`) as the
   * library at `root` sees it, or `undefined` for any other id: a library's pipe imports its own
   * contract, and only the app's plugin knows how to write it.
   */
  readonly api: (id: string, root: string) => string | undefined;
}

const posix = (path: string): string => path.replace(/\\/gu, '/');

/** What a browser can import of what an `exports` target names. */
const SCRIPT = /\.(?:[cm]?[jt]s)$/u;
/** Files an `exports` pattern may reach that no browser loads: types, tests, fixtures, server code. */
const NOT_BROWSER = /(?:\.d\.[cm]?ts$|\.(?:test|spec|fixture)\.|\/server\/)/u;

/** Every file under `dir`, recursively, forward slashes; none of a dependency's or a build's. */
function filesUnder(dir: string): readonly string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry === '.fudic') continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...filesUnder(path));
    else out.push(posix(path));
  }
  return out;
}

/** The string targets of an `exports` value, the browser's condition first. */
function targetOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (value === null || typeof value !== 'object') return undefined;
  const conditions = value as Record<string, unknown>;
  for (const key of ['browser', 'import', 'default']) {
    const target = targetOf(conditions[key]);
    if (target !== undefined) return target;
  }
  return undefined;
}

/**
 * The browser modules of a package's `exports`: each entry whose target is a script, a pattern
 * expanded to the files it reaches. Keyed by subpath, so `./pipes/*` gives `m/pipes/<x>`.
 */
export function browserModules(root: string, exports: unknown): readonly LibraryModule[] {
  if (exports === null || typeof exports !== 'object') return [];
  const out = new Map<string, LibraryModule>();
  for (const [key, value] of Object.entries(exports as Record<string, unknown>)) {
    const target = targetOf(value);
    if (target === undefined || !key.startsWith('./') || key.includes('fixture')) continue;
    const star = target.indexOf('*');
    const candidates =
      star === -1
        ? [{ path: posix(join(root, target)), subpath: key }]
        : filesUnder(join(root, target.slice(0, target.slice(0, star).lastIndexOf('/') + 1))).flatMap((path) => {
            const head = posix(join(root, target.slice(0, star)));
            const tail = target.slice(star + 1);
            if (!path.startsWith(head) || !path.endsWith(tail)) return [];
            const middle = path.slice(head.length, path.length - tail.length);
            return [{ path, subpath: key.replace('*', middle) }];
          });
    for (const { path, subpath } of candidates) {
      if (!SCRIPT.test(path) || NOT_BROWSER.test(path) || !existsSync(path)) continue;
      const name = `m/${subpath.slice(2).replace(SCRIPT, '')}`;
      if (!out.has(path)) out.set(path, { path, name });
    }
  }
  return [...out.values()].toSorted((a, b) => a.name.localeCompare(b.name));
}

/** `@web/ui` → `ui`: the rule of the framework's pieces. */
export const shortName = (name: string): string => name.slice(name.lastIndexOf('/') + 1);

/**
 * The libraries of `projectRoot`'s chain, dependencies first, with what each one publishes. A
 * library with no component and no browser module publishes nothing and is left out.
 */
export function librarySources(projectRoot: string, fs: LibraryFs, io: ResolveIo): readonly LibrarySource[] {
  const out: LibrarySource[] = [];
  for (const lib of findLibraries(projectRoot, fs)) {
    // A library is found by its manifest, so it has one.
    const manifest = JSON.parse(fs.readFile(`${lib.root}/package.json`)!) as {
      readonly version?: unknown;
      readonly exports?: unknown;
    };
    const components = lib.files
      .flatMap((file): LibraryComponent[] => {
        const comp = entryComponent(graphOf(file, io));
        return comp === undefined ? [] : [{ tag: comp.tag, path: posix(file), owns: ownsContainer(comp) }];
      })
      .toSorted((a, b) => a.tag.localeCompare(b.tag));
    const modules = browserModules(lib.root, manifest.exports);
    if (components.length === 0 && modules.length === 0) continue;
    out.push({
      name: lib.name,
      short: shortName(lib.name),
      version: typeof manifest.version === 'string' ? manifest.version : '0.0.0',
      root: lib.root,
      components,
      modules,
    });
  }
  return out;
}

/** The structural part of a bundler output this pass reads. */
interface OutputItem {
  readonly type: string;
  readonly fileName: string;
  readonly code?: string;
  readonly imports?: readonly string[];
  readonly isEntry?: boolean;
  readonly name?: string;
}

/** The ids the plugin of a library pass claims: published pieces, shims, and earlier libraries. */
function runtimeAndLibraries(
  lib: LibrarySource,
  ctx: LibraryContext,
  earlier: (path: string) => string | undefined,
): Pick<Plugin, 'resolveId' | 'load'> {
  return {
    async resolveId(id, importer) {
      if (ctx.runtime.byUrl.has(id)) return { id, external: 'absolute', moduleSideEffects: false };
      if (ctx.api(id, lib.root) !== undefined) return id;
      const fromShim = importer?.startsWith(RUNTIME_SHIM) ?? false;
      if (!fromShim && !insidePublisher(importer, ctx.runtime, id) && publisherOf(id, ctx.runtime.packages) !== null) {
        return shimIdFor(id, importer);
      }
      if (importer === undefined || id.startsWith('\0')) return null;
      const resolved = await this.resolve(id, importer, { skipSelf: true });
      if (resolved === null || resolved.external !== false) return null;
      const url = earlier(posix(resolved.id).replace(/\?.*$/u, ''));
      return url === undefined ? null : { id: url, external: 'absolute' };
    },
    load(id) {
      if (id.startsWith(RUNTIME_SHIM)) {
        // A shim is only made for a publisher's specifier.
        const specifier = shimSpecifier(id);
        return runtimeShim(publisherOf(specifier, ctx.runtime.packages)!, ctx.runtime, specifier);
      }
      return ctx.api(id, lib.root) ?? loadWithSourceMap(id);
    },
  };
}

/** `x.fud?client&locale=en` → its path, its query without the locale, and the locale. */
function splitClientId(id: string): { readonly path: string; readonly query: string } {
  const q = id.indexOf('?');
  if (q === -1) return { path: id, query: '' };
  const params = new URLSearchParams(id.slice(q + 1));
  params.delete('locale');
  return { path: id.slice(0, q), query: [...params.keys()].join('&') };
}

/** The locales a library compiles for: one chunk per language when the app has two or more. */
function localesOf(ctx: LibraryContext): readonly (string | undefined)[] {
  const { locales } = ctx.locale;
  return locales.length < 2 ? [undefined] : locales;
}

const localized = (id: string, locale: string | undefined): string => (locale === undefined ? id : withLocale(id, locale));

/** A component's render chunk is one per language: keyed by its path and the locale it is for. */
export const renderKey = (id: string): string => {
  const q = id.indexOf('?');
  return q === -1 ? `${id}#` : `${id.slice(0, q)}#${new URLSearchParams(id.slice(q + 1)).get('locale') ?? ''}`;
};
const dirOf = (locale: string | undefined): string => (locale === undefined ? '' : `${locale}/`);

/** The browser half: `h/`, `m/` and their shared `c/`. */
async function clientPass(
  lib: LibrarySource,
  ctx: LibraryContext,
  earlier: (path: string) => string | undefined,
): Promise<readonly OutputItem[]> {
  const input: Record<string, string> = {};
  for (const locale of localesOf(ctx)) {
    for (const comp of lib.components) {
      input[`h/${dirOf(locale)}${comp.tag}`] = localized(`${comp.path}?client`, locale);
      if (comp.owns) input[`h/${dirOf(locale)}${comp.tag}${IOC_SUFFIX}`] = localized(`${comp.path}?ioc`, locale);
    }
  }
  for (const mod of lib.modules) input[mod.name] = mod.path;
  const plugin: Plugin = {
    name: 'fudic:library-client',
    enforce: 'pre',
    ...runtimeAndLibraries(lib, ctx, earlier),
    async transform(_code, id) {
      // A generated module (a runtime shim) carries its importer in its id, and is no `.fud`.
      if (id.startsWith('\0')) return null;
      const { path, query } = splitClientId(id);
      if (!path.endsWith('.fud')) return null;
      const target = localeTarget(ctx.locale, ctx.io, id);
      // Only `?ioc` of a component that owns a container, and `?client`: the pass's own inputs.
      if (query === 'ioc') {
        const ioc = transformFudIoc(path, target.io)!;
        ctx.reporter?.report(this, ioc.diagnostics, path);
        return (await transformWithOxc(ioc.code, `${path}.ts`, { lang: 'ts' })).code;
      }
      const chunk = transformFudClient(path, target.io, ctx.styles, ctx.assets)!;
      ctx.reporter?.report(this, chunk.diagnostics, path);
      return (await transformWithOxc(chunk.code, `${path}.ts`, { lang: 'ts' }, chunk.map)).code;
    },
  };
  return run(lib, ctx, input, plugin, 'es', 'c/[name]-[hash].js');
}

/** The Service Worker's half: `r/`, each component's render module, in the linker's shape. */
async function renderPass(
  lib: LibrarySource,
  ctx: LibraryContext,
  earlier: (path: string) => string | undefined,
): Promise<readonly OutputItem[]> {
  const input: Record<string, string> = {};
  for (const locale of localesOf(ctx)) {
    for (const comp of lib.components) input[`r/${dirOf(locale)}${comp.tag}`] = localized(comp.path, locale);
  }
  const plugin: Plugin = {
    name: 'fudic:library-render',
    enforce: 'pre',
    async resolveId(id, importer) {
      if (ctx.api(id, lib.root) !== undefined) return id;
      if (importer === undefined || id.startsWith('\0') || id === '@fudic/ssr') return null;
      const resolved = await this.resolve(id, importer, { skipSelf: true });
      if (resolved === null || resolved.external !== false) return null;
      const url = earlier(renderKey(posix(resolved.id)));
      return url === undefined ? null : { id: url, external: 'absolute' };
    },
    load: (id) => ctx.api(id, lib.root) ?? loadWithSourceMap(id),
    async transform(_code, id) {
      if (id.startsWith('\0')) return null;
      const target = localeTarget(ctx.locale, ctx.io, id);
      if (!target.path.endsWith('.fud')) return null;
      const compiled = (await compileFud(target.path, target.io, undefined, ctx.styles, ctx.assets, target.i18n))!;
      ctx.reporter?.report(this, compiled.result.diagnostics, target.path);
      return compiled.module;
    },
  };
  return run(lib, ctx, input, plugin, 'cjs', 'r/c/[name]-[hash].js');
}

/**
 * Vite wraps every dynamic `import()` in a helper that preloads what the module imports, at the
 * address it has under `base`. A library is published somewhere else, under a name taken from its
 * own content, so each of those was a 404 before the import, which is relative, went right. In its
 * place, the import alone.
 */
function plainImports(): Plugin {
  return {
    name: 'fudic:plain-imports',
    enforce: 'pre',
    load: (id) => (id.endsWith('vite/preload-helper.js') ? 'export const __vitePreload = (load) => load();' : null),
  };
}

/** One nested build of a library, written nowhere: its output is published by the app's. */
async function run(
  lib: LibrarySource,
  ctx: LibraryContext,
  input: Record<string, string>,
  plugin: Plugin,
  format: 'es' | 'cjs',
  chunkFileNames: string,
): Promise<readonly OutputItem[]> {
  if (Object.keys(input).length === 0) return [];
  const output = (await build({
    configFile: false,
    root: lib.root,
    base: '/',
    logLevel: 'error',
    publicDir: false,
    resolve: { alias: ctx.alias as never },
    // Ours first: it sees an import before the language does, and resolves through it.
    plugins: [plainImports(), snippetPlugin(), plugin, localePlugin(ctx.locale)],
    build: {
      write: false,
      modulePreload: false,
      emptyOutDir: false,
      minify: ctx.nested.minify,
      ...nestedTarget(ctx.nested),
      // No maps: a map names the files it came from, and those paths are the machine's.
      sourcemap: false,
      rollupOptions: {
        input,
        // Loaded by URL, or linked by hand: nothing may be dropped for looking unused.
        preserveEntrySignatures: 'strict',
        external: format === 'cjs' ? ['@fudic/ssr'] : [],
        output: {
          format,
          ...(format === 'cjs' ? { exports: 'named' as const } : {}),
          entryFileNames: '[name].js',
          chunkFileNames,
        },
      },
    },
  })) as unknown as { readonly output: readonly OutputItem[] };
  return output.output.filter((item) => item.type === 'chunk');
}

/** 8 hex of the SHA-256 of every file, in path order: the library's content address. */
export function printOf(files: ReadonlyMap<string, string>): string {
  const hash = createHash('sha256');
  for (const name of [...files.keys()].toSorted()) hash.update(`${name}\n${files.get(name)!}\n`);
  return hash.digest('hex').slice(0, 8);
}

/**
 * The imports of `fileName` in `items`, transitively, depth first: what it loads, in order. Its
 * own files and other libraries', never the framework's pieces: the bundler lists every piece a
 * shim could offer, and which ones the code really imports is read off the code by whoever asks.
 */
function closureOf(
  fileName: string,
  items: ReadonlyMap<string, OutputItem>,
  isPiece: (url: string) => boolean,
): readonly string[] {
  const out: string[] = [];
  const seen = new Set<string>([fileName]);
  const visit = (name: string): void => {
    for (const imported of items.get(name)?.imports ?? []) {
      // A bare specifier (`@fudic/ssr`, the worker's builtin) is nobody's file to load.
      if (seen.has(imported) || isPiece(imported) || (!items.has(imported) && !imported.startsWith('/'))) continue;
      seen.add(imported);
      visit(imported);
      out.push(imported);
    }
  };
  visit(fileName);
  return out;
}

/**
 * Compile and place every library of the chain, in dependency order: each one is compiled with
 * the earlier ones external, at the URLs of their publications.
 */
export async function publishLibraries(
  sources: readonly LibrarySource[],
  ctx: LibraryContext,
): Promise<readonly PublishedLibrary[]> {
  const isPiece = (url: string): boolean => ctx.runtime.byUrl.has(url);
  const published: PublishedLibrary[] = [];
  /** Absolute path of a module or a component of an earlier library → its URL, per half. */
  const modules = new Map<string, string>();
  const renders = new Map<string, string>();
  /** URL of an earlier library's render chunk → what it requires first. */
  const renderChains = new Map<string, readonly string[]>();
  for (const lib of sources) {
    const [client, render] = await Promise.all([
      clientPass(lib, ctx, (path) => modules.get(path)),
      renderPass(lib, ctx, (key) => renders.get(key)),
    ]);
    const files = new Map<string, string>([...client, ...render].map((item) => [item.fileName, item.code!]));
    const dir = `/_fudic/${lib.version}-${printOf(files)}/${lib.short}/`;
    const url = (fileName: string): string => (fileName.startsWith('/') ? fileName : `${dir}${fileName}`);

    const clientItems = new Map(client.map((item) => [item.fileName, item]));
    const hydrateDeps = new Map<string, readonly string[]>();
    for (const item of client) {
      if (item.isEntry !== true || !item.fileName.startsWith('h/')) continue;
      const name = item.fileName.slice(2, -3);
      hydrateDeps.set(name, closureOf(item.fileName, clientItems, isPiece).map(url));
    }

    const renderItems = new Map(render.map((item) => [item.fileName, item]));
    const renderDeps = new Map<string, readonly string[]>();
    for (const item of render) {
      if (item.isEntry !== true || !item.fileName.startsWith('r/') || item.fileName.startsWith('r/c/')) continue;
      // An earlier library's chunk brings what it requires itself, ahead of it.
      const chain = closureOf(item.fileName, renderItems, isPiece).flatMap((name) => {
        const full = url(name);
        return [...(renderChains.get(full) ?? []), full];
      });
      const own = url(item.fileName);
      renderDeps.set(item.fileName.slice(2, -3), [...new Set([...chain, own])]);
      renderChains.set(own, [...new Set(chain)]);
    }

    for (const mod of lib.modules) modules.set(mod.path, url(`${mod.name}.js`));
    const renderNames = new Map<string, string>();
    for (const locale of localesOf(ctx)) {
      for (const comp of lib.components) {
        const name = `${dirOf(locale)}${comp.tag}`;
        renders.set(renderKey(localized(comp.path, locale)), url(`r/${name}.js`));
        renderNames.set(renderKey(localized(comp.path, locale)), name);
      }
    }
    const prefixes = [...new Set(lib.components.map((c) => c.tag.slice(0, c.tag.indexOf('-'))))].toSorted();
    published.push({
      source: lib,
      dir,
      files,
      prefixes,
      hydrateDeps,
      renderDeps,
      moduleUrls: new Map(lib.modules.map((mod) => [mod.path, url(`${mod.name}.js`)])),
      renderNames,
    });
  }
  return published;
}

/** Tag prefix → library folder, for the tags `tags` names: the table a coordinator carries. */
export function libraryTable(libraries: readonly PublishedLibrary[], tags?: readonly string[]): Readonly<Record<string, string>> {
  const used = tags === undefined ? undefined : new Set(tags.map((tag) => {
    const bare = tag.slice(tag.lastIndexOf('/') + 1);
    return bare.slice(0, bare.indexOf('-'));
  }));
  const out: Record<string, string> = {};
  for (const lib of libraries) {
    for (const prefix of lib.prefixes) if (used === undefined || used.has(prefix)) out[prefix] = lib.dir;
  }
  return out;
}

/** Read for the library walk, from the real filesystem. */
export function nodeLibraryFs(): LibraryFs {
  return {
    readFile: (path) => (existsSync(path) ? readFileSync(path, 'utf8') : undefined),
    // A workspace library is installed as a link: one spelling, its real one.
    realPath: (path) => (existsSync(path) ? posix(realpathSync.native(path)) : posix(path)),
    fudFiles: (root) => filesUnder(root).filter((file) => file.endsWith('.fud')),
  };
}
