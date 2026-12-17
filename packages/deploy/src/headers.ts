/**
 * The headers of what a host serves as files (SDD-92 §4.4), in no host's format:
 *
 *  - `assets.headers` of each app, its `base` in front, "the most specific wins, header by header";
 *  - `pageHeaders` of each app over all of it: a host cannot tell a page from a file, so a header
 *    `assets.headers` writes with another value where a page is would be wrong (`FUD1620`). A rule
 *    of `assets.headers` no page matches covers only files, and turns them off;
 *  - the `Link` most of an app's pages carry, and an exact rule for each page that carries another;
 *  - `sw.headers` for the Service Worker, and `no-cache` for it and the manifest (SDD-20 §4.11).
 *
 * An app under another app's `base` (`/mcp/` under `/`) turns off, under its own, every header the
 * enclosing app writes and it does not: each app's files carry that app's headers and no other's.
 */

import { FUD1620, type FudDiagnostic } from '@fudic/diagnostics';
import { globMatches, orderAssetRules } from '@fudic/transport';
import type { BuiltApp, DeployUnit, HeaderPlan, HeaderRule } from './types.js';

/** `/admin/` + `/assets/**` → `/admin/assets/**`. */
const underBase = (base: string, pattern: string): string => `${base}${pattern.replace(/^\//u, '')}`;

/** The header names of `headers`, lowercase. */
const namesOf = (headers: Readonly<Record<string, string>>): readonly string[] => Object.keys(headers).map((n) => n.toLowerCase());

/** The `Link` of `link`, as one header value. */
const linkValue = (link: readonly string[]): string => link.join(', ');

/** The value most pages of `app` carry as their `Link`; `''` when most carry none. */
function commonLink(app: BuiltApp): string {
  const counts = new Map<string, number>();
  for (const page of app.pages) {
    const value = linkValue(page.link);
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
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

/** The rules of one app, before they meet the others. */
function appRules(app: BuiltApp): HeaderRule[] {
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
  const link = commonLink(app);
  for (const page of app.pages) {
    const value = linkValue(page.link);
    if (value !== link) add(underBase(app.base, page.path), { Link: value });
  }
  const pageOnly = { ...app.pageHeaders, ...(link === '' ? {} : { Link: link }) };
  // A rule no page matches (`/assets/**`) covers only files: there what only the pages carry is
  // off, as on a server that tells a page from a file. What `assets.headers` writes stays.
  const fileNames = new Set(app.assetsHeaders.flatMap((rule) => namesOf(rule.headers)));
  const off = Object.fromEntries(Object.keys(pageOnly).filter((name) => !fileNames.has(name.toLowerCase())).map((name) => [name, '']));
  for (const rule of orderAssetRules(app.assetsHeaders)) {
    add(underBase(app.base, rule.pattern), rule.headers);
    if (!app.pages.some((page) => globMatches(rule.pattern, page.path))) add(underBase(app.base, rule.pattern), off);
  }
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

/** The header plan of `unit`, rules most specific first. */
export function headerPlan(unit: DeployUnit): HeaderPlan {
  const perApp = unit.apps.map((app) => ({ app, rules: appRules(app) }));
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
