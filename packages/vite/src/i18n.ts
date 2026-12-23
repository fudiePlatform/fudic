/**
 * Translations in the build (SDD-58 §3.4, §4.5–§4.10): one module graph per locale inside one
 * build, the route table expanded to one literal pattern per locale, and the catalogs READ.
 *
 * The pipeline never writes a catalog, never extracts and never reports about one: a message
 * that is missing, a translation that is invalid and a catalog that cannot be read all compile
 * with the original text, silently (§4.10). `fudic translate` is the one that speaks.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { groupBases, normalizeBase, type I18nMeta, type WorkspaceIo } from '@fudic/config';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';
import { localizedIo, translateScript, type LocaleCompile, type ResolveIo } from '@fudic/compiler';
import { catalogPathOf, compileMessage, joinCatalogs, parseCatalog, type Catalog } from '@fudic/i18n';
import { buildIo } from './build-memory.js';
import { ERROR_FILE, LOCALES_DIR } from '@fudic/conventions';
import type { RouteBuild } from './discover.js';
import { errorLocaleOf, localeOfPath, localeRedirect, negotiate, prefixPattern, rootLocale, withoutLocalePrefix } from '@fudic/server';

/** The language of a URL as the server answers it: `@fudic/server`'s since SDD-81, read from here too. */
export { errorLocaleOf, localeOfPath, localeRedirect, negotiate, prefixPattern, rootLocale, withoutLocalePrefix };

/** The query parameter that names the locale a module is compiled for: `x.fud?locale=en`. */
export const LOCALE_PARAM = 'locale';

/** The folder of `locale`'s catalog: `src/locales/<locale>/`, one file per source file. */
export function catalogDir(root: string, locale: string): string {
  return join(root, LOCALES_DIR, locale);
}

/**
 * The catalog file the messages of the source at `path` live in, in `locale`:
 * `src/components/app-card.fud` → `src/locales/en/components/app-card.json`.
 */
export function catalogFileOf(root: string, locale: string, path: string): string {
  return join(catalogDir(root, locale), catalogPathOf(relative(root, path).replace(/\\/gu, '/')));
}

/** The locale a module id is tagged with, or `undefined` for one that names none. */
export function localeOf(id: string): string | undefined {
  const q = id.indexOf('?');
  return q === -1 ? undefined : (new URLSearchParams(id.slice(q + 1)).get(LOCALE_PARAM) ?? undefined);
}

/**
 * Whether an untagged script of a one-locale app may have something to rewrite: an import of
 * `@fudic/i18n` (`t`) or `@fudic/core` (`format`, `locale`). Read off the text, so a module
 * that has none — every handler of `src/server`, most of the app — is never parsed, and leaves
 * the transform byte for byte as it arrived, its source map included.
 */
export function mayLocalize(code: string): boolean {
  return /['"]@fudic\/(?:i18n|core)['"]/u.test(code);
}

/**
 * What an id with no tag is compiled for: the app's one locale, or none when it has two or more
 * — then every module of a page names its own (SDD-71 §3.1).
 */
export function soleLocale(locales: readonly string[] | undefined): string | undefined {
  return locales?.length === 1 ? locales[0] : undefined;
}

/**
 * The file names of the chunks of a pass that compiles every locale in ONE build (§4.6): a
 * chunk of a locale's graph carries its prefix, `en-_layout-[hash].js`. Without it the layout
 * of `es` and that of `en` are two chunks of one name, the build id cannot replace the hash
 * of either (FUD0501), and the URL the manifest derives for them points at no file.
 *
 * The chunk of a generated contract says so, `api-rules-[hash].js`: `fudic:@fudic/forms/rules`
 * and the `impl/browser/rules.ts` that implements it are both `rules`, and the two are one name
 * once the build id replaces the hash (SDD-71). The locale's tag used to tell them apart, and a
 * one-locale app no longer tags anything.
 */
export function localeChunkFileNames(
  dir: string,
): (chunk: { readonly moduleIds: readonly string[]; readonly name?: string }) => string {
  return (chunk) => {
    const locale = chunk.moduleIds.map(localeOf).find((l) => l !== undefined);
    // Named after a generated contract: one of its modules is `fudic:…/<name>`.
    // `fudic:rules` at the root of the project as much as `fudic:@fudic/forms/rules`.
    const api = chunk.moduleIds.some((id) => {
      const bare = id.replace(/^\0/u, '').split('?')[0]!;
      if (!bare.startsWith('fudic:')) return false;
      const path = bare.slice('fudic:'.length);
      return path.slice(path.lastIndexOf('/') + 1) === chunk.name;
    });
    return `${dir}/${locale === undefined ? '' : `${locale}-`}${api ? 'api-' : ''}[name]-[hash].js`;
  };
}

/** `id` compiled for `locale`: the parameter added to whatever query it already has. */
export function withLocale(id: string, locale: string): string {
  return `${id}${id.includes('?') ? '&' : '?'}${LOCALE_PARAM}=${locale}`;
}

/** `id` without its locale: `x.fud?client&locale=en` → `x.fud?client`. */
export function idWithoutLocale(id: string): string {
  const q = id.indexOf('?');
  if (q === -1) return id;
  const rest = withoutLocale(id.slice(q + 1));
  return rest === '' ? id.slice(0, q) : `${id.slice(0, q)}?${rest}`;
}

/** A query without its locale: what the rest of the plugin dispatches on (`client`, `server`). */
export function withoutLocale(query: string): string {
  const params = new URLSearchParams(query);
  params.delete(LOCALE_PARAM);
  // `client`, `server`, `ioc` are bare flags: `URLSearchParams` would write them as `client=`.
  return [...params.keys()].join('&');
}

/**
 * Whether `id` is `<path>?<flag>`, compiled for a locale or not: `x.fud?client&locale=en` is a
 * client chunk as much as `x.fud?client` is.
 */
export function hasQuery(id: string, flag: string): boolean {
  const q = id.indexOf('?');
  return q !== -1 && withoutLocale(id.slice(q + 1)) === flag;
}


/**
 * Every route once per locale (§4.5). Literal patterns, not a `:locale` parameter, so they never
 * collide with the author's own. Route-major, so a route's locales stay together in the table.
 *
 * One locale tags nothing (SDD-71 §3.1): every app has one now, and its routes, module ids and
 * chunks stay the ones an app without `locales` always had. What a module without a tag is
 * compiled for is that one locale (`soleLocale`).
 */
export function localizeRoutes(
  builds: readonly RouteBuild[],
  locales: readonly string[] | undefined,
  prefixFirst = false,
): RouteBuild[] {
  if (locales === undefined || locales.length < 2) return [...builds];
  return builds.flatMap((rb) =>
    locales.map((locale) => ({
      ...rb,
      locale,
      route: { ...rb.route, pattern: prefixPattern(rb.route.pattern, locale, locales, prefixFirst) },
    })),
  );
}

/** The id the render wrapper of a route imports its page under: compiled for its locale. */
export function pageModuleOf(rb: RouteBuild): string {
  const path = rb.absPath.replace(/\\/gu, '/');
  return rb.locale === undefined ? path : withLocale(path, rb.locale);
}


/**
 * The `_error.fud` a failure in `locale` is painted with (§4.5): that locale's, and the first
 * one's for a request in none — `/_fudic/error/404` with no page behind it.
 */
export function errorPageFor(pages: readonly RouteBuild[], locale: string | undefined): RouteBuild | undefined {
  return pages.find((p) => p.locale === locale) ?? pages[0];
}

/** What a route's wrapper is told to write about the other locales (§4.7). */
export interface Alternates {
  readonly locale: string;
  readonly locales: readonly string[];
  readonly base: string;
  /**
   * The origin of every URL written, from `fudic.json`'s `site`. Absent in dev, where each
   * request's own origin is the right one.
   */
  readonly site?: string;
  /**
   * The locale served without a prefix, the first one, and the `x-default` of every page. Absent
   * when every locale carries one (`prefixFirstLocale`): then `x-default` is the URL without a
   * prefix, which sends the browser to its language.
   */
  readonly root?: string;
}

/**
 * The alternates of a route with two or more locales (§4.7). Not `_error.fud`'s: it answers at
 * every URL, and none of them is the same page in another language.
 */
export function alternatesOf(
  rb: RouteBuild,
  locales: readonly string[] | undefined,
  base: string,
  site?: string,
  prefixFirst = false,
): { readonly alternates?: Alternates } {
  if (rb.locale === undefined || locales === undefined || locales.length < 2 || rb.route.file === ERROR_FILE) return {};
  const root = rootLocale(locales, prefixFirst);
  return {
    alternates: {
      locale: rb.locale,
      locales,
      base,
      ...(site === undefined ? {} : { site }),
      ...(root === undefined ? {} : { root }),
    },
  };
}

/**
 * Where the client chunks of a locale live under `assets/h/`: `en/` with two or more locales,
 * nothing with one — a single-locale app keeps the `dist` it had (§4.5).
 */
export function chunkDir(locale: string | undefined, locales: readonly string[] | undefined): string {
  return locale === undefined || locales === undefined || locales.length < 2 ? '' : `${locale}/`;
}

/**
 * The catalogs, each read once and kept until `forget`: what dev calls when a file of
 * `src/locales` moves, so a save is seen without a restart (§4.10). Dev used to read every
 * catalog again on every compile, several times a page — hundreds of files in a site of many
 * (finding 172).
 */
export class Catalogs {
  readonly #read = new Map<string, Catalog>();

  constructor(
    private readonly root: string,
    readonly locales: readonly string[],
    /** The bases of the apps on the app's origin, longest first: where a link takes its language. */
    private readonly bases: readonly string[] = ['/'],
    /** The origin the app is published at: an absolute URL of it takes its language too. */
    private readonly site?: string,
    /** The `<meta>` the project translates, or whose URL takes the language (`i18nMeta`). */
    private readonly meta?: I18nMeta,
    /** Whether the first locale carries its prefix too (`prefixFirstLocale`). */
    private readonly prefixFirst = false,
  ) {}

  /** The catalog of `locale`; empty when it is not there or cannot be read. */
  of(locale: string): Catalog {
    const known = this.#read.get(locale);
    if (known !== undefined) return known;
    // Every file of the locale's folder, joined. One that cannot be read is empty: its
    // messages go out in the original text, and the others still translate.
    const dir = catalogDir(this.root, locale);
    const files = existsSync(dir)
      ? readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.json')).sort()
      : [];
    const catalog = joinCatalogs(files.map((f) => parseCatalog(readFileSync(join(dir, f), 'utf8'), f).value));
    this.#read.set(locale, catalog);
    return catalog;
  }

  /** Forget every catalog read: the next compile reads them again. */
  forget(): void {
    this.#read.clear();
  }

  /** How a module is compiled for `locale`: its catalog's translations, or the original text. */
  compileFor(locale: string): LocaleCompile {
    const catalog = this.of(locale);
    return {
      locale,
      locales: this.locales,
      bases: this.bases,
      ...(this.site === undefined ? {} : { site: this.site }),
      ...(this.meta === undefined ? {} : { meta: this.meta }),
      ...(this.prefixFirst ? { prefixFirst: true } : {}),
      relative: (path) => relative(this.root, path).replace(/\\/gu, '/'),
      translate: (message) => {
        const entry = Object.hasOwn(catalog, message.context) ? catalog[message.context]![message.key] : undefined;
        // An empty translation is one nobody wrote yet (criterion 31): the original text.
        if (entry?.translation === undefined || entry.translation === '') return undefined;
        const compiled = compileMessage(entry.translation, locale);
        return compiled.diagnostics.length === 0 ? compiled.value : undefined;
      },
    };
  }
}

/**
 * The io a locale's graph reads through: every `.fud` rewritten for it. One per locale and base:
 * in a build with a memory of its own — the base memory is keyed by path, and `es` and `en`
 * compile the same path into two modules. In dev (`fresh`) without one, since files change
 * between two requests: it translates a file again when its text changed, and the compiler keeps
 * what it parsed of each through it, so a page does not parse again the layout and the
 * components the last one parsed (finding 172). `forget` when a catalog changes.
 */
export class LocaleIos {
  readonly #ios = new Map<string, ResolveIo>();
  #base: ResolveIo | undefined;

  constructor(private readonly catalogs: Catalogs, private readonly fresh: boolean) {}

  for(base: ResolveIo, locale: string): ResolveIo {
    if (this.#base !== base) {
      this.#ios.clear();
      this.#base = base;
    }
    let io = this.#ios.get(locale);
    if (io === undefined) {
      const localized = localizedIo(base, this.catalogs.compileFor(locale), { changing: this.fresh });
      io = this.fresh ? localized : buildIo(localized);
      this.#ios.set(locale, io);
    }
    return io;
  }

  /** Forget every locale's io: the next compile translates with the catalogs as they are now. */
  forget(): void {
    this.#ios.clear();
  }
}

/**
 * Whether an import resolved to a file this project compiles per locale (§4.6). `implementations`
 * are the `server/` and `browser/` folders of the libraries (posix, with their final `/`): a half
 * there fills the contracts of the locale that loads it, which are that locale's own.
 */
export function compilesPerLocale(path: string, root: string, implementations: readonly string[] = []): boolean {
  const posix = path.replace(/\\/gu, '/');
  if (posix.endsWith('.fud')) return true;
  if (implementations.some((dir) => posix.startsWith(dir))) return true;
  if (!/\.[cm]?[jt]sx?$/u.test(posix) || posix.includes('/node_modules/')) return false;
  return posix.startsWith(`${root.replace(/\\/gu, '/').replace(/\/$/u, '')}/`);
}

/** A page of a static build, once per path without its prefix, and the locales it exists in. */
export interface UnprefixedPage {
  /** `blog/hola/index.html`; `index.html` for `/`. */
  readonly fileName: string;
  /** The path without the prefix and without slashes around it: `blog/hola`, `''` for `/`. */
  readonly rest: string;
  /** The locales it was prerendered in, in configured order. */
  readonly locales: readonly string[];
}

/**
 * The pages of a static build without their prefix (§4.5), when every locale carries one
 * (`prefixFirstLocale`): the `x-default` of each one. `/` is always one, even in an app with no
 * page of its own there: it is where a browser lands with no language in the URL. With the first
 * locale at the root there are none: its pages are already there.
 */
export function unprefixedPages(files: Iterable<string>, locales: readonly string[]): UnprefixedPage[] {
  const byRest = new Map<string, Set<string>>();
  const prefixed = [...files];
  if (!prefixed.some((file) => locales.some((l) => file === `${l}/index.html`))) byRest.set('', new Set(locales));
  for (const file of prefixed) {
    const match = /^([^/]+)\/(.*)index\.html$/u.exec(file);
    if (match === null || !locales.includes(match[1]!) || match[2]!.startsWith('_fudic/')) continue;
    const rest = match[2]!.replace(/\/$/u, '');
    byRest.set(rest, (byRest.get(rest) ?? new Set()).add(match[1]!));
  }
  return [...byRest].map(([rest, found]) => ({
    fileName: rest === '' ? 'index.html' : `${rest}/index.html`,
    rest,
    locales: locales.filter((l) => found.has(l)),
  }));
}

/**
 * The page a static host serves at a path without a prefix (§4.5): it cannot negotiate, so it
 * sends the browser to the first locale the page exists in, and tells a search engine about
 * every version — with absolute URLs on `site`, itself as `x-default`.
 */
export function redirectHtml(page: UnprefixedPage, base: string, site: string | undefined): string {
  const at = `${site ?? ''}${base}`;
  // A language's home is `/en`, the URL its page is served at: `/en/` would be one more redirect.
  const path = (l: string): string => (page.rest === '' ? l : `${l}/${page.rest}`);
  const first = `${base}${path(page.locales[0]!)}`;
  const alternates = page.locales
    .map((l) => `<link rel="alternate" hreflang="${l}" href="${at}${path(l)}">`)
    .join('');
  return (
    `<!DOCTYPE html><html><head><meta charset="utf-8">` +
    `<meta http-equiv="refresh" content="0; url=${first}">` +
    `${alternates}<link rel="alternate" hreflang="x-default" href="${at}${page.rest}">` +
    `</head><body><a href="${first}">${first}</a></body></html>\n`
  );
}

/**
 * The bases of the apps served on the origin of the app at `root`, whose own base is `base`:
 * the apps of its `deploy.group` in its workspace, read from disk. Without `base`, its own is read
 * from its `vite.config.ts` too.
 */
export function originBases(root: string, base?: string): readonly string[] {
  const io: WorkspaceIo = {
    exists: existsSync,
    read: (path) => readFileSync(path, 'utf8'),
    // Only the folders of the workspace are listed, and only what a listing named is asked about.
    list: (dir) => readdirSync(dir),
    isDirectory: (path) => statSync(path).isDirectory(),
  };
  return groupBases(root.replace(/\\/gu, '/'), io, base === undefined ? undefined : normalizeBase(base));
}

/** What a nested pass needs to compile one locale's graph like the host does. */
export interface LocaleContext {
  readonly root: string;
  readonly locales: readonly string[];
  /** `fudic.json`'s `site`: the origin of the absolute URLs of the head (§4.7). */
  readonly site?: string;
  /** Whether the first locale carries its prefix too (`prefixFirstLocale`). */
  readonly prefixFirst?: boolean;
  /** The folders of the libraries' implementations, compiled per locale (`compilesPerLocale`). */
  readonly implementations: readonly string[];
  ioFor(base: ResolveIo, locale: string): ResolveIo;
  compileFor(locale: string): LocaleCompile;
}

/** A module id of a nested pass, taken apart the way its compile needs it. */
export interface LocaleTarget {
  readonly path: string;
  /** The query without the locale: what the pass dispatches on (`server`). */
  readonly query: string;
  readonly locale?: string;
  /** The io its `.fud` are read through: already translated for its locale. */
  readonly io: ResolveIo;
  /** What the emit adds on its own for the locale (`lang`, `dir`), when it has one. */
  readonly i18n?: LocaleCompile;
}

/**
 * `id` as a nested pass compiles it: for its locale when it names one and the build has
 * locales, else exactly as before this SDD.
 */
export function localeTarget(ctx: LocaleContext | undefined, io: ResolveIo, id: string): LocaleTarget {
  const q = id.indexOf('?');
  const path = q === -1 ? id : id.slice(0, q);
  const query = q === -1 ? '' : id.slice(q + 1);
  const tagged = localeOf(id);
  const locale = tagged ?? soleLocale(ctx?.locales);
  if (ctx === undefined || locale === undefined) return { path, query, io };
  // An untagged `.fud` of a one-locale app is compiled for it, under the id it always had.
  if (tagged === undefined) return { path, query, io: ctx.ioFor(io, locale), i18n: ctx.compileFor(locale) };
  return { path, query: withoutLocale(query), locale, io: ctx.ioFor(io, locale), i18n: ctx.compileFor(locale) };
}

/** The host's `this.resolve`, as much of it as the propagation needs. */
type Resolve = (
  id: string,
  importer: string,
  options: { readonly skipSelf: boolean },
) => Promise<{ readonly id: string; readonly external?: boolean | 'absolute' | 'relative' } | null>;

/** An import that hands a locale on: its importer, and the locale it is compiled for. */
export interface HandedOn {
  readonly importer: string;
  readonly locale: string;
}

/**
 * Whether `id` imported by `importer` is resolved for a locale (§4.6): the importer is compiled
 * for one and the id names none yet. Synchronous, so a hook that has nothing to hand on answers
 * the way it always did.
 */
export function handedOn(id: string, importer: string | undefined): HandedOn | undefined {
  if (importer === undefined || localeOf(id) !== undefined) return undefined;
  const locale = localeOf(importer);
  return locale === undefined ? undefined : { importer, locale };
}

/**
 * Resolve `id` for the locale its importer hands on (§4.6): with the suffix when it is a module
 * this project compiles per locale, as resolved otherwise.
 */
export async function resolveForLocale(
  resolve: Resolve,
  id: string,
  { importer, locale }: HandedOn,
  root: string,
  implementations: readonly string[] = [],
): Promise<string | { readonly id: string } | null> {
  const resolved = await resolve(id, importer, { skipSelf: true });
  if (resolved === null || resolved.external === true || resolved.external === 'absolute') return resolved;
  const q = resolved.id.indexOf('?');
  const path = q === -1 ? resolved.id : resolved.id.slice(0, q);
  // A generated module of the project too: each locale has its own contracts (SDD-60 §4.4).
  return compilesPerLocale(path, root, implementations) || path.startsWith('fudic:') ? withLocale(resolved.id, locale) : resolved;
}

/**
 * The plugin a nested build (the Service Worker's link pass, the edge pass) runs first: the
 * locale handed on through imports, and a `.ts`/`.js` of the app compiled for it.
 */
export function localePlugin(ctx: LocaleContext): Plugin {
  return {
    name: 'fudic:locale',
    enforce: 'pre',
    resolveId(id, importer) {
      const handed = handedOn(id, importer);
      return handed === undefined ? null : resolveForLocale((i, from, o) => this.resolve(i, from, o), id, handed, ctx.root, ctx.implementations);
    },
    transform(code, id) {
      const q = id.indexOf('?');
      const path = q === -1 ? id : id.slice(0, q);
      const tagged = localeOf(id);
      // Untagged, a module of the project is the one locale's in an app with one (SDD-71).
      const locale =
        tagged ??
        (mayLocalize(code) && compilesPerLocale(path, ctx.root, ctx.implementations) ? soleLocale(ctx.locales) : undefined);
      if (locale === undefined) return null;
      // A `.fud` is the host plugin's to compile; here only an app's `.ts`/`.js`.
      if (!/\.[cm]?[jt]sx?$/u.test(path)) return null;
      const out = translateScript(code, path, ctx.compileFor(locale)).value;
      // Nothing replaced: the module as it arrived, map and all.
      return out.code === code ? null : { code: out.code, map: JSON.stringify(out.map) };
    },
  };
}
