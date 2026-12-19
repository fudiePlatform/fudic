/**
 * `fudic.json` — what a project declares about ITSELF (SDD-41 §3.1): its identity, the
 * prefix it proposes for new components, and whether it is an app or a library.
 *
 * **A directory is a fudic project if it has one.** That is the whole discovery rule.
 *
 * This reader is the twin of `readSwConfig`: I/O is injected so it is testable without a
 * filesystem, and it **never throws** — an unreadable file is a diagnostic and a project
 * with no configuration, never an exception. A project without the file behaves exactly
 * as it did before this SDD, which is what lets the file arrive without a migration.
 *
 * The two files do not merge, and §4.6 says why: this one talks about the PROJECT, and
 * `sw.json` talks about a DEPLOYMENT. They coincide one to one only while there is a
 * single app on an origin.
 */

import { CONFIG_FILE, ID_PATTERN, PREFIX_PATTERN, STYLE_NAME_PATTERN } from './constants.js';
import { API_DIR, BROWSER_DIR, DEFAULT_LOCALE, PIPES_DIR, SERVER_DIR } from '@fudic/conventions';
import { FUD0725, type FUD0725Problem, type FileDiagnostic, type Policy, type Span } from '@fudic/diagnostics';
import { floorWarning, readBaseline, type BaselineConfig } from './baseline.js';
import { readPolicy } from './policy.js';
import { readServe, type ServeConfig } from './serve.js';
import { readDeploy, type DeployConfig } from './deploy.js';

/** What the file declares, with every default already filled. */
export interface ProjectConfig {
  /** `''` when the file declares none — legal unless the project has a Service Worker. */
  readonly id: string;
  readonly kind: 'app' | 'lib';
  /**
   * What the CLI and the editor PROPOSE when creating a component. `''` when the file
   * declares none, and then both fall back to what they do today.
   *
   * It constrains nothing: a project with `prefix: "app"` can define `signal-counter`,
   * and that is a choice, not a mistake (§4.4).
   */
  readonly prefix: string;
  /**
   * The stylesheets this project adopts into the shadow root of EVERY one of its own
   * components, by name. In adoption order; `[]` when the file declares none.
   *
   * The order is contract, not a detail: it is the cascade. These go in front of everything
   * a component adopts, so the guide defines and the component adjusts.
   */
  readonly globalStyles: readonly NamedStyle[];
  /**
   * The stylesheets a component of this project MAY adopt: it names them in the
   * `shadowrootadoptedstylesheets` of its root `<template>`, in the order it wants them,
   * after the global ones and before its own `<style>`.
   */
  readonly styles: readonly NamedStyle[];
  /**
   * The languages of the app (SDD-58), canonical BCP 47, the first one the default: the language
   * of a page asked without a prefix by a browser that prefers none of them. `[DEFAULT_LOCALE]`
   * when the file declares none (SDD-71 §3.1): every app has a language, and one language has no
   * prefix and no catalog, so its URLs are the same.
   *
   * A library has none of its own — the app that compiles its `.fud` gives them its own — so
   * in a library this is read and validated as in an app, and nobody uses it.
   */
  readonly locales: readonly string[];
  /**
   * The language the code is written in, one of `locales`: its messages are translated as they
   * are written. Absent when the file declares none: then it is the first of `locales`.
   */
  readonly sourceLocale?: string;
  /**
   * Whether the first of `locales` carries its prefix too. Absent when the file declares none,
   * which reads as `false`: the first language is served at the root (`/about`) and every other
   * under its prefix (`/es/about`). With `true`, every language has one (`/en/about`), and a URL
   * without one is sent to the language that fits the browser.
   */
  readonly prefixFirstLocale?: boolean;
  /**
   * The `<meta>` the project translates beyond HTML's own, `description` and `keywords`: Open
   * Graph, Twitter, whatever a platform reads. Absent when the file declares none.
   */
  readonly i18nMeta?: I18nMeta;
  /**
   * The origin the app is published at (SDD-58), like `https://example.com`, without a trailing
   * slash. What the build writes into the absolute URLs of `canonical` and `hreflang`, which
   * a page written without a request has no other way to know. Absent when the file declares none.
   */
  readonly site?: string;
  /**
   * Where the implementations that run only on the server live (SDD-60 §3.15), relative to the
   * project and inside it. `src/server` when the file declares none.
   */
  readonly server: string;
  /** Where the implementations that run in the browser live. `src/browser` when it declares none. */
  readonly browser: string;
  /**
   * Where the project's pipes live (SDD-71 §3.1): their `.fudapi` and their one implementation,
   * which the view, the server and the browser import. `src/pipes` when it declares none.
   */
  readonly pipes: string;
  /** A library's `.fudapi` folder: present only for `kind: lib`, `fudapi` when it declares none. */
  readonly api?: string;
  /**
   * Whether the build writes each route's early hints into the route manifest and the Node server
   * sends them (SDD-70 §3.10). `true` when the file declares none.
   */
  readonly earlyHints: boolean;
  /**
   * Where a page's CSS lives (SDD-73 §3.5): `inline`, inside the page — the `<style>` of its head
   * and the components' style modules — or `link`, a file per sheet, hinted before the page.
   * `inline` when the file declares none.
   */
  readonly css: 'inline' | 'link';
  /**
   * The style guide this project carries (SDD-79): the sheet every page of a project whose chain
   * holds it links, and whose imports are the pieces a component may adopt. Absent when the file
   * declares none.
   */
  readonly guide?: GuideConfig;
  /** How the app is served (SDD-81): a trusted proxy, the limits of an upload. Absent when the file declares none. */
  readonly serve?: ServeConfig;
  /** Where `fudic deploy` publishes it (SDD-92 §3.5). Absent when the file declares none. */
  readonly deploy?: DeployConfig;
  /**
   * How this project reports each code (SDD-83 §3.1): off, or as another severity, by code or
   * for every warning at once. Empty when the file declares none: every code as it is.
   */
  readonly diagnostics: Policy;
  /**
   * The Baseline this project asks for (SDD-83 §3.4), and the features it uses knowingly above it.
   * `widely` with nothing allowed when the file declares none.
   */
  readonly baseline: BaselineConfig;
}

/**
 * The `i18nMeta` of a `fudic.json`: `<meta>` named by their `name` or their `property`, lowercase,
 * as HTML compares a metadata name.
 */
export interface I18nMeta {
  /** Those whose `content` is text for a person: translated like `description`. */
  readonly text: readonly string[];
  /** Those whose `content` is a URL of the app: it takes the language like a link. */
  readonly url: readonly string[];
}

/** The `guide` of a `fudic.json`. Paths relative to the project root, inside it. */
export interface GuideConfig {
  /** The guide's entry sheet, relative to the project root: a whole guide of its own. */
  readonly sheet?: string;
  /**
   * A folder, relative to the project root, of files that replace by name those of the guide of
   * the chain (SDD-89 §3.5). Exactly one of `sheet` and `pieces` is present.
   */
  readonly pieces?: string;
  /** The favicon. Kept for guides that still declare one; @fudic/guide does not. */
  readonly icon?: string;
}

/** One `"name": "path"` entry of `globalStyles` or `styles`. */
export interface NamedStyle {
  /** The name the author gave it — also its module-map specifier. */
  readonly name: string;
  /** The path as written, relative to the project root. */
  readonly path: string;
}

export interface ConfigResult {
  /** `null` when there is no `fudic.json`, or it is unusable. Degrades; never throws. */
  readonly config: ProjectConfig | null;
  readonly diagnostics: readonly FileDiagnostic[];
}

/** Minimal I/O seam, identical in shape to SDD-20's `ConfigIo`. */
export interface ConfigIo {
  exists(path: string): boolean;
  read(path: string): string;
}

/** What a field validator needs: the text to point into, and where to leave its verdict. */
interface Ctx {
  readonly text: string;
  readonly diagnostics: FileDiagnostic[];
}

/** Read `<root>/fudic.json`. */
export function readProjectConfig(root: string, io: ConfigIo): ConfigResult {
  const path = `${root}/${CONFIG_FILE}`;
  if (!io.exists(path)) {
    // Not having one is legal, and says nothing: zero diagnostics, not an informative one.
    return { config: null, diagnostics: [] };
  }

  let text: string;
  try {
    text = io.read(path);
  } catch (error) {
    return { config: null, diagnostics: [malformed({ problem: 'unreadable', reason: reason(error) })] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { config: null, diagnostics: [malformed({ problem: 'not-json', reason: reason(error) })] };
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { config: null, diagnostics: [malformed({ problem: 'not-object' })] };
  }

  const fields = parsed as Record<string, unknown>;
  const ctx: Ctx = { text, diagnostics: [] };

  const id = readString(fields, 'id', ID_PATTERN, 'lowercase, may contain hyphens', ctx);
  const kind = readKind(fields, ctx);
  const prefix = readString(
    fields,
    'prefix',
    PREFIX_PATTERN,
    'no hyphen — the hyphen is the one thing `tagOf` adds',
    ctx,
  );

  const globalStyles = readStyleMap(fields, 'globalStyles', ctx);
  const styles = readStyleMap(fields, 'styles', ctx);
  const locales = readLocales(fields, ctx);
  const sourceLocale = readSourceLocale(fields, locales, ctx);
  const prefixFirstLocale = readPrefixFirstLocale(fields, ctx);
  const i18nMeta = readI18nMeta(fields, ctx);
  const site = readSite(fields, ctx);
  const server = readFolder(fields, 'server', SERVER_DIR, ctx);
  const browser = readFolder(fields, 'browser', BROWSER_DIR, ctx);
  const pipes = readFolder(fields, 'pipes', PIPES_DIR, ctx);
  const api = kind === 'lib' ? readFolder(fields, 'api', API_DIR, ctx) : undefined;
  const earlyHints = readEarlyHints(fields, ctx);
  const css = readCss(fields, ctx);
  const guide = readGuide(fields, ctx);
  const serve = readServe(fields, ctx.diagnostics, (field) => fieldSpan(ctx.text, field));
  const deployRead = fields['deploy'] === undefined ? undefined : readDeploy(fields['deploy'], id);
  if (deployRead !== undefined && 'reason' in deployRead) {
    ctx.diagnostics.push(malformed({ problem: 'deploy', reason: deployRead.reason }, fieldSpan(ctx.text, 'deploy')));
  }
  const policy = readPolicy(fields['diagnostics'], (key) =>
    fieldSpan(ctx.text, key, fieldSpan(ctx.text, 'diagnostics')?.end ?? 0),
  );
  if (policy.malformed !== undefined) {
    ctx.diagnostics.push(
      malformed({ problem: 'diagnostics', reason: policy.malformed }, fieldSpan(ctx.text, 'diagnostics')),
    );
  }
  const baselineKey = fieldSpan(ctx.text, 'baseline');
  const baseline = readBaseline(fields['baseline'], (id) => {
    // The id as a string after `"allow"`, which itself is past `"baseline"`.
    const from = fieldSpan(ctx.text, 'allow', baselineKey?.end ?? 0)?.end ?? 0;
    return stringSpan(ctx.text, id, from);
  });
  if (baseline.malformed !== undefined) {
    ctx.diagnostics.push(malformed({ problem: 'baseline', reason: baseline.malformed }, baselineKey));
  }
  // On the year itself when the object form names one, else on `"baseline"`: where the fix goes.
  const targetKey =
    baselineKey !== undefined && typeof fields['baseline'] === 'object'
      ? fieldSpan(ctx.text, 'target', baselineKey.end)
      : undefined;
  const floor = floorWarning(baseline.baseline, targetKey ?? baselineKey);
  const dropped = [...policy.dropped, ...baseline.dropped, ...(floor === undefined ? [] : [floor])];

  // Fields are NOT rescued one by one (§4.2). Identity is a unit, and half an identity is
  // worse than none: an `id` that got through alone would namespace caches under a name
  // the next build, with the file fixed, would not use. An entry of `diagnostics` that names a
  // wrong code, or an id of `allow` that is not a feature, is not part of the identity: it is
  // dropped, said, and the rest stands.
  if (ctx.diagnostics.length > 0) {
    return { config: null, diagnostics: [...ctx.diagnostics, ...dropped] };
  }
  return {
    config: {
      id,
      kind,
      prefix,
      globalStyles,
      styles,
      locales,
      ...(sourceLocale === undefined ? {} : { sourceLocale }),
      ...(prefixFirstLocale === undefined ? {} : { prefixFirstLocale }),
      ...(i18nMeta === undefined ? {} : { i18nMeta }),
      ...(site === undefined ? {} : { site }),
      server,
      browser,
      pipes,
      ...(api === undefined ? {} : { api }),
      earlyHints,
      css,
      ...(guide === undefined ? {} : { guide }),
      ...(fields['serve'] === undefined ? {} : { serve }),
      ...(deployRead !== undefined && 'deploy' in deployRead ? { deploy: deployRead.deploy } : {}),
      diagnostics: policy.policy,
      // Where `"baseline"` is written, for what the project says of the whole field (`FUD1526`).
      baseline: baselineKey === undefined ? baseline.baseline : { ...baseline.baseline, span: baselineKey },
    },
    diagnostics: dropped,
  };
}

/**
 * A folder of the project (SDD-60 §3.15): absent is the convention; present, a relative path
 * that stays inside the project, kept without `./` or a trailing slash.
 */
function readFolder(fields: Record<string, unknown>, field: string, fallback: string, ctx: Ctx): string {
  const value = fields[field];
  if (value === undefined) {
    return fallback;
  }
  const inside = insidePath(value);
  if ('reason' in inside) {
    ctx.diagnostics.push(
      malformed({ problem: 'folder', field, reason: inside.reason }, fieldSpan(ctx.text, field)),
    );
    return fallback;
  }
  return inside.path;
}

/**
 * The style guide a project carries: its entry sheet and, maybe, its favicon. Both are paths
 * inside the project, under the same rule as a folder. Whether the files exist is asked by
 * whoever has a filesystem, not here.
 */
function readGuide(fields: Record<string, unknown>, ctx: Ctx): GuideConfig | undefined {
  const value = fields['guide'];
  if (value === undefined) {
    return undefined;
  }
  const refuse = (reason: string): undefined => {
    ctx.diagnostics.push(malformed({ problem: 'guide', reason }, fieldSpan(ctx.text, 'guide')));
    return undefined;
  };
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return refuse('it is not an object');
  }
  const { sheet, pieces, icon } = value as Record<string, unknown>;
  if ((sheet === undefined) === (pieces === undefined)) {
    return refuse(sheet === undefined ? '"sheet" or "pieces" is missing' : 'it has both "sheet" and "pieces"');
  }
  // Exactly one of the two: a whole guide of its own, or files that replace those of the chain's.
  const key = sheet === undefined ? 'pieces' : 'sheet';
  const main = insidePath(sheet ?? pieces);
  if ('reason' in main) {
    return refuse(`"${key}": ${main.reason}`);
  }
  if (icon === undefined) {
    return { [key]: main.path };
  }
  const iconPath = insidePath(icon);
  if ('reason' in iconPath) {
    return refuse(`"icon": ${iconPath.reason}`);
  }
  return { [key]: main.path, icon: iconPath.path };
}

/** A relative path that stays inside the project, kept without `./` or a trailing slash. */
function insidePath(value: unknown): { readonly path: string } | { readonly reason: string } {
  if (typeof value !== 'string' || value.trim() === '') {
    return { reason: `${JSON.stringify(value)} is not a path` };
  }
  const path = value.replace(/\\/gu, '/');
  if (path.startsWith('/') || /^[A-Za-z]:/u.test(path)) {
    return { reason: 'it is absolute' };
  }
  const segments = path.split('/').filter((s) => s !== '' && s !== '.');
  if (segments.length === 0 || segments.includes('..')) {
    return { reason: 'it leaves the project' };
  }
  return { path: segments.join('/') };
}

/**
 * An absent `locales` is `[DEFAULT_LOCALE]`; a present one is a non-empty array of distinct
 * BCP 47 tags, each canonicalized by `Intl.getCanonicalLocales` — so `"EN-us"` is read as
 * `"en-US"`, and two spellings of one tag are a repetition. Empty is refused rather than read
 * as the default: writing the key says the app has some, and the file should say which.
 */
function readLocales(fields: Record<string, unknown>, ctx: Ctx): readonly string[] {
  const value = fields['locales'];
  if (value === undefined) {
    return [DEFAULT_LOCALE];
  }
  // What a refused value reads as does not matter: a diagnostic makes the whole config `null`.
  const refuse = (reason: string): readonly string[] => {
    ctx.diagnostics.push(malformed({ problem: 'locales', reason }, fieldSpan(ctx.text, 'locales')));
    return [DEFAULT_LOCALE];
  };
  if (!Array.isArray(value)) {
    return refuse('it is not an array');
  }
  if (value.length === 0) {
    return refuse('it is empty');
  }
  const locales: string[] = [];
  for (const tag of value as unknown[]) {
    const canonical = canonicalLocale(tag);
    if (canonical === undefined) {
      return refuse(`${JSON.stringify(tag)} is not a BCP 47 tag`);
    }
    if (locales.includes(canonical)) {
      return refuse(`"${canonical}" is repeated`);
    }
    locales.push(canonical);
  }
  return locales;
}

/**
 * An absent `sourceLocale` stays absent; a present one is one of `locales`, read with the same
 * canonical spelling, so `"ES"` is `"es"`.
 */
function readSourceLocale(fields: Record<string, unknown>, locales: readonly string[], ctx: Ctx): string | undefined {
  const value = fields['sourceLocale'];
  if (value === undefined) return undefined;
  const canonical = canonicalLocale(value);
  if (canonical !== undefined && locales.includes(canonical)) return canonical;
  ctx.diagnostics.push(
    malformed({ problem: 'source-locale', value: String(value), locales }, fieldSpan(ctx.text, 'sourceLocale')),
  );
  return undefined;
}

/** The two lists of `i18nMeta`. */
const I18N_META_KEYS: readonly (keyof I18nMeta)[] = ['text', 'url'];

/**
 * An absent `i18nMeta` stays absent; a present one is `{ text?, url? }`, each a list of names,
 * lowercased, and a name in only one place: a `<meta>` is translated or localized, not both.
 */
function readI18nMeta(fields: Record<string, unknown>, ctx: Ctx): I18nMeta | undefined {
  const value = fields['i18nMeta'];
  if (value === undefined) return undefined;
  const refuse = (reason: string): undefined => {
    ctx.diagnostics.push(malformed({ problem: 'i18n-meta', reason }, fieldSpan(ctx.text, 'i18nMeta')));
    return undefined;
  };
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return refuse('it is not an object');
  const object = value as Record<string, unknown>;
  const other = Object.keys(object).find((key) => !(I18N_META_KEYS as readonly string[]).includes(key));
  if (other !== undefined) return refuse(`"${other}" is not "text" or "url"`);
  const seen = new Set<string>();
  const lists: Record<string, string[]> = { text: [], url: [] };
  for (const key of I18N_META_KEYS) {
    const list = object[key] ?? [];
    if (!Array.isArray(list)) return refuse(`"${key}" is not a list`);
    for (const item of list as unknown[]) {
      if (typeof item !== 'string' || item.trim() === '') return refuse(`"${key}" holds ${JSON.stringify(item)}, which is not a name`);
      const name = item.trim().toLowerCase();
      if (seen.has(name)) return refuse(`"${name}" is named twice`);
      seen.add(name);
      lists[key]!.push(name);
    }
  }
  return { text: lists['text']!, url: lists['url']! };
}

/**
 * An absent `site` stays absent; a present one is the origin of an http(s) URL, kept as
 * `URL.origin` writes it — lowercase host, no default port, no trailing slash.
 */
function readSite(fields: Record<string, unknown>, ctx: Ctx): string | undefined {
  const value = fields['site'];
  if (value === undefined) {
    return undefined;
  }
  const refuse = (reason: string): undefined => {
    ctx.diagnostics.push(malformed({ problem: 'site', reason }, fieldSpan(ctx.text, 'site')));
    return undefined;
  };
  if (typeof value !== 'string' || !URL.canParse(value)) {
    return refuse(`${JSON.stringify(value)} is not a URL`);
  }
  const url = new URL(value);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return refuse(`"${url.protocol}" is not http or https`);
  }
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    return refuse("it has a path, a query or a fragment — the base path is Vite's `base`");
  }
  return url.origin;
}

/** The canonical form of a BCP 47 tag, or `undefined` when `tag` is not one. */
function canonicalLocale(tag: unknown): string | undefined {
  if (typeof tag !== 'string') {
    return undefined;
  }
  try {
    return Intl.getCanonicalLocales(tag)[0];
  } catch {
    return undefined;
  }
}

/**
 * An absent map is `[]`; a present one is an object of `"name": "path"`, in written order.
 *
 * The paths are not validated here: what a path means needs a filesystem, and this reader has
 * none beyond the one file it was given. Whether the file exists (`FUD0740`) and whether two
 * names collide across the two maps (`FUD0741`) is `readProjectStyles`, which is handed an
 * `io`. An ARRAY is refused with the way out spelled: it is the shape `styles` had when every
 * sheet went to every component, and reading it as anything would change a project's looks
 * without a word.
 */
function readStyleMap(
  fields: Record<string, unknown>,
  field: string,
  ctx: Ctx,
): readonly NamedStyle[] {
  const value = fields[field];
  if (value === undefined) {
    return [];
  }
  const span = fieldSpan(ctx.text, field);
  if (Array.isArray(value)) {
    ctx.diagnostics.push(malformed({ problem: 'style-array', field }, span));
    return [];
  }
  if (value === null || typeof value !== 'object') {
    ctx.diagnostics.push(malformed({ problem: 'style-not-object', field }, span));
    return [];
  }
  const entries: NamedStyle[] = [];
  for (const [name, path] of Object.entries(value)) {
    if (!STYLE_NAME_PATTERN.test(name) || typeof path !== 'string') {
      ctx.diagnostics.push(
        malformed({ problem: 'style-entry', field, name, pattern: STYLE_NAME_PATTERN.source }, span),
      );
      continue;
    }
    entries.push({ name, path });
  }
  return entries;
}

/** An absent field is its default; a present one has to be a string of the right shape. */
function readString(
  fields: Record<string, unknown>,
  field: string,
  pattern: RegExp,
  note: string,
  ctx: Ctx,
): string {
  const value = fields[field];
  if (value === undefined) {
    return '';
  }
  if (typeof value !== 'string' || !pattern.test(value)) {
    ctx.diagnostics.push(
      malformed({ problem: 'string-field', field, pattern: pattern.source, note }, fieldSpan(ctx.text, field)),
    );
    return '';
  }
  return value;
}

/** `earlyHints` absent is `true`: the hints cost the page nothing, and a client that does not
 * understand a 103 ignores it (SDD-70 §3.10). */
function readEarlyHints(fields: Record<string, unknown>, ctx: Ctx): boolean {
  const value = fields['earlyHints'];
  if (value === undefined) return true;
  if (typeof value !== 'boolean') {
    ctx.diagnostics.push(malformed({ problem: 'early-hints' }, fieldSpan(ctx.text, 'earlyHints')));
    return true;
  }
  return value;
}

/** `prefixFirstLocale` absent stays absent: the first language is served at the root. */
function readPrefixFirstLocale(fields: Record<string, unknown>, ctx: Ctx): boolean | undefined {
  const value = fields['prefixFirstLocale'];
  if (value === undefined || typeof value === 'boolean') return value;
  ctx.diagnostics.push(malformed({ problem: 'prefix-first-locale' }, fieldSpan(ctx.text, 'prefixFirstLocale')));
  return undefined;
}

/** `css` absent is `inline`, what every page did before SDD-73 §3.5. */
function readCss(fields: Record<string, unknown>, ctx: Ctx): 'inline' | 'link' {
  const value = fields['css'];
  if (value === undefined) return 'inline';
  if (value !== 'inline' && value !== 'link') {
    ctx.diagnostics.push(malformed({ problem: 'css' }, fieldSpan(ctx.text, 'css')));
    return 'inline';
  }
  return value;
}

/** `kind` absent is `'app'`: one app is the shape every project had before this SDD. */
function readKind(fields: Record<string, unknown>, ctx: Ctx): 'app' | 'lib' {
  const value = fields['kind'];
  if (value === undefined) {
    return 'app';
  }
  if (value !== 'app' && value !== 'lib') {
    ctx.diagnostics.push(malformed({ problem: 'kind' }, fieldSpan(ctx.text, 'kind')));
    return 'app';
  }
  return value;
}

/**
 * Where `"<field>"` is used as a KEY, so the editor underlines the field and not the file.
 *
 * The first occurrence of the text is not necessarily the key — `{"prefix":"id","id":42}`
 * spells `"id"` as a value first — so what settles it is the colon behind it. Absent when
 * the key is not in the text as written, which a key spelled with escapes manages. `start` is
 * where to look from: past `"diagnostics"`, for a key of that object.
 */
function fieldSpan(text: string, field: string, start = 0): Span | undefined {
  const key = `"${field}"`;
  let from = start;
  for (;;) {
    const at = text.indexOf(key, from);
    if (at < 0) {
      return undefined;
    }
    const end = at + key.length;
    if (/^\s*:/u.test(text.slice(end))) {
      return { start: at, end };
    }
    from = end;
  }
}

/** Where `value` is written as a JSON string from `start` on; absent when it is spelled with escapes. */
function stringSpan(text: string, value: string, start: number): Span | undefined {
  const quoted = JSON.stringify(value);
  const at = text.indexOf(quoted, start);
  return at < 0 ? undefined : { start: at, end: at + quoted.length };
}

function malformed(problem: FUD0725Problem, span?: Span): FileDiagnostic {
  return FUD0725({ file: CONFIG_FILE, ...problem, ...(span === undefined ? {} : { span }) });
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
