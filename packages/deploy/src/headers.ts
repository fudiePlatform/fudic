/**
 * The headers of what a host serves as files (SDD-92 §4.4), in no host's format:
 *
 *  - `assets.headers` of each app, its `base` in front, "the most specific wins, header by header";
 *  - `pageHeaders` of each app over all of it: a host cannot tell a page from a file, so a header
 *    `assets.headers` writes with another value where a page is would be wrong (`FUD1620`). A rule
 *    of `assets.headers` no page matches covers only files, and turns them off;
 *  - the `Link` most of an app's pages carry, the one most pages of a folder carry when that saves
 *    rules, and an exact rule for each page that carries another;
 *  - `sw.headers` for the Service Worker, and `no-cache` for it and the manifest (SDD-20 §4.11).
 *
 * An app under another app's `base` (`/mcp/` under `/`) turns off, under its own, every header the
 * enclosing app writes and it does not: each app's files carry that app's headers and no other's.
 */

import { FUD1620, type FudDiagnostic } from '@fudic/diagnostics';
import { globMatches, orderAssetRules } from '@fudic/transport';
import type { BuiltApp, DeployUnit, HeaderPlan, HeaderRule, LaidFile } from './types.js';

/** `/admin/` + `/assets/**` → `/admin/assets/**`. */
const underBase = (base: string, pattern: string): string => `${base}${pattern.replace(/^\//u, '')}`;

/** The header names of `headers`, lowercase. */
const namesOf = (headers: Readonly<Record<string, string>>): readonly string[] => Object.keys(headers).map((n) => n.toLowerCase());

/** The `Link` of `link`, as one header value. */
const linkValue = (link: readonly string[]): string => link.join(', ');

/** How many of `values` are each value, in the order they first appear. */
function tally(values: readonly string[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

/** The value most of `values` are; on a tie, the first to appear; `''` when there is none. */
function mostCommon(counts: ReadonlyMap<string, number>): string {
  let best = '';
  let most = 0;
  for (const [value, count] of counts) {
    if (count > most) {
      best = value;
      most = count;
    }
  }
  return best;
}

/** The folders the pages are in, the root's excepted, shallowest first: `/en/docs/a` → `/en/`, `/en/docs/`. */
function foldersOf(paths: readonly string[]): readonly string[] {
  const folders = new Set<string>();
  for (const path of paths) {
    const parts = path.split('/');
    for (let end = 2; end < parts.length; end += 1) folders.add(`${parts.slice(0, end).join('/')}/`);
  }
  return [...folders].sort((a, b) => a.split('/').length - b.split('/').length);
}

/**
 * The `Link` of `app`'s pages as few rules: the value most pages carry for the whole app, the one
 * most pages of a folder carry for that folder when it saves rules (an app in two languages loads
 * one bundle per language: `/en/**` and `/es/**`), and an exact rule for each page that carries
 * another than its folder.
 */
function linkRules(app: BuiltApp): { readonly common: string; readonly rules: readonly (readonly [string, string])[] } {
  const pages = app.pages.map((page) => ({ path: page.path, link: linkValue(app.links[page.link] ?? []) }));
  const common = mostCommon(tally(pages.map((page) => page.link)));
  const inherited = new Map(pages.map((page) => [page.path, common]));
  const rules: (readonly [string, string])[] = [];
  for (const folder of foldersOf(pages.map((page) => page.path))) {
    const inside = pages.filter((page) => globMatches(`${folder}**`, page.path));
    const counts = tally(inside.map((page) => page.link));
    const best = mostCommon(counts);
    const parent = inherited.get(inside[0]!.path)!;
    // A folder rule costs one rule and saves one per page that then needs none.
    if (counts.get(best)! - (counts.get(parent) ?? 0) < 2) continue;
    rules.push([`${folder}**`, best]);
    for (const page of inside) inherited.set(page.path, best);
  }
  for (const page of pages) if (page.link !== inherited.get(page.path)) rules.push([page.path, page.link]);
  return { common, rules };
}

/** `assets.headers` and `pageHeaders` against each other, where a page is: `FUD1620` for each clash. */
function clashes(app: BuiltApp): readonly FudDiagnostic[] {
  const out: FudDiagnostic[] = [];
  for (const [header, value] of Object.entries(app.pageHeaders)) {
    for (const rule of app.assetsHeaders) {
      const asset = Object.entries(rule.headers).find(([name]) => name.toLowerCase() === header.toLowerCase())?.[1];
      if (asset === undefined || asset === value || !app.pages.some((page) => globMatches(rule.pattern, page.path))) continue;
      out.push(FUD1620({ header, page: value, asset, pattern: rule.pattern }));
    }
  }
  return out;
}

/**
 * Where `app`'s files that are not pages are, by path without `base`, as few patterns: the
 * shallowest folder of a file that holds no page (`/sw/**`), or the file itself where a page is
 * beside it (`/logo.svg`).
 */
function fileOnlyPatterns(app: BuiltApp, files: readonly LaidFile[]): readonly string[] {
  const patterns = new Set<string>();
  // A rule of `assets.headers` no page matches already covers only files.
  const filesOnly = app.assetsHeaders.filter((rule) => !app.pages.some((page) => globMatches(rule.pattern, page.path)));
  for (const file of files) {
    if (file.app !== app || file.kind === 'page' || file.kind === 'dynamic-page' || !file.path.startsWith(app.base)) continue;
    const path = `/${file.path.slice(app.base.length)}`;
    if (filesOnly.some((rule) => globMatches(rule.pattern, path))) continue;
    const folder = foldersOf([path]).find((dir) => !app.pages.some((page) => page.path.startsWith(dir)));
    patterns.add(folder === undefined ? path : `${folder}**`);
  }
  return [...patterns];
}

/** The rules of one app, before they meet the others. */
function appRules(app: BuiltApp, files: readonly LaidFile[]): HeaderRule[] {
  const rules = new Map<string, Record<string, string>>();
  const add = (pattern: string, headers: Readonly<Record<string, string>>): void => {
    const own = rules.get(pattern) ?? {};
    for (const [name, value] of Object.entries(headers)) if (!namesOf(own).includes(name.toLowerCase())) own[name] = value;
    rules.set(pattern, own);
  };
  // The files that govern updates first: what they say wins over any rule (SDD-20 §4.11).
  add(underBase(app.base, app.ownFiles.manifest), { 'Cache-Control': 'no-cache' });
  if (app.ownFiles.worker !== undefined) {
    add(underBase(app.base, app.ownFiles.worker), { ...app.swHeaders, 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': app.base });
  }
  const { common: link, rules: links } = linkRules(app);
  for (const [pattern, value] of links) add(underBase(app.base, pattern), { Link: value });
  const pageOnly = { ...app.pageHeaders, ...(link === '' ? {} : { Link: link }) };
  // A rule no page matches (`/assets/**`) covers only files: there what only the pages carry is
  // off, as on a server that tells a page from a file. What `assets.headers` writes stays.
  const fileNames = new Set(app.assetsHeaders.flatMap((rule) => namesOf(rule.headers)));
  const off = Object.fromEntries(Object.keys(pageOnly).filter((name) => !fileNames.has(name.toLowerCase())).map((name) => [name, '']));
  for (const rule of orderAssetRules(app.assetsHeaders)) {
    add(underBase(app.base, rule.pattern), rule.headers);
    if (!app.pages.some((page) => globMatches(rule.pattern, page.path))) add(underBase(app.base, rule.pattern), off);
  }
  // The same for each file the unit serves that is not a page: a `Link` there would have the
  // browser fetch what a page announces (a favicon preloading a page's stylesheet).
  for (const pattern of fileOnlyPatterns(app, files)) add(underBase(app.base, pattern), off);
  add(`${app.base}**`, pageOnly);
  return [...rules].map(([pattern, headers]) => ({ pattern, headers }));
}

/** How specific a pattern is: a path without wildcards beats any pattern; then, its literal characters. */
function specificity(pattern: string): number {
  return pattern.includes('*') ? pattern.replace(/\*/gu, '').length : Number.MAX_SAFE_INTEGER;
}

/** What a host following `plan` sends for `path`: per header, the first rule that matches and names it. */
export function headersAt(plan: HeaderPlan, path: string): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  const decided = new Set<string>();
  for (const rule of plan.rules) {
    if (!globMatches(rule.pattern, path)) continue;
    for (const [name, value] of Object.entries(rule.headers)) {
      if (decided.has(name.toLowerCase())) continue;
      decided.add(name.toLowerCase());
      if (value !== '') out[name] = value;
    }
  }
  return out;
}

/**
 * The header plan of `unit`, rules most specific first. `files` is what it serves, as
 * `assetLayout` lays it out: what only a page carries is off on each file that is not one.
 */
export function headerPlan(unit: DeployUnit, files: readonly LaidFile[] = []): HeaderPlan {
  const perApp = unit.apps.map((app) => ({ app, rules: appRules(app, files) }));
  const rules: HeaderRule[] = [];
  for (const { app, rules: own } of perApp) {
    // What an enclosing app writes and this one does not: off under this one's base.
    const enclosing = perApp.filter((other) => other.app !== app && app.base.startsWith(other.app.base));
    // Against what its own `<base>**` writes: a narrower rule of it (`assets/**`) covers only its files.
    const written = new Set(own.filter((rule) => rule.pattern === `${app.base}**`).flatMap((rule) => namesOf(rule.headers)));
    const off: Record<string, string> = {};
    for (const other of enclosing) {
      for (const rule of other.rules) {
        for (const name of Object.keys(rule.headers)) if (!written.has(name.toLowerCase())) off[name] = '';
      }
    }
    rules.push(...own.map((rule) => (rule.pattern === `${app.base}**` ? { pattern: rule.pattern, headers: { ...rule.headers, ...off } } : rule)));
  }
  const ordered = rules
    .map((rule, index) => ({ rule, index }))
    .sort((a, b) => specificity(b.rule.pattern) - specificity(a.rule.pattern) || a.index - b.index)
    .map(({ rule }) => rule);
  return { rules: ordered, diagnostics: unit.apps.flatMap(clashes) };
}
