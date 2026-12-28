/**
 * The pages of the website, read from what the builds of its apps left on disk: a page is in the
 * list because it was built, and leaves it when it no longer is.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SITE = 'https://fudic.dev';
export const LANGS = ['en', 'es'] as const;
export type Lang = (typeof LANGS)[number];

const APPS_DIR = fileURLToPath(new URL('../apps/', import.meta.url));
/** The apps, in the order the site presents them. */
const APPS = ['site', 'mcp', 'tutorials'] as const;
export type AppName = (typeof APPS)[number];

/** Routes painted per request that only send the reader on to another page. */
const REDIRECTS = ['/docs'];

export interface Page {
  readonly app: AppName;
  readonly lang: Lang;
  /** The absolute URL, as the page's own `canonical` says it. */
  readonly url: string;
  /** Each language's URL of this page, and `x-default`. */
  readonly alternates: ReadonlyMap<string, string>;
  /** What the build wrote; absent when the page is painted per request. */
  readonly html?: string;
}

/** The values each parameter of a route takes: `/docs/x/:code` → every code. */
export type Params = Readonly<Record<string, readonly string[]>>;

interface Deployed {
  readonly base: string;
  readonly pages: readonly { readonly path: string }[];
}
interface Manifest {
  readonly routes: readonly { readonly pattern: string; readonly mode: string }[];
}

export const distOf = (app: AppName): string => join(APPS_DIR, app, 'dist');

const json = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

function attribute(tag: string, name: string): string | undefined {
  return new RegExp(`\\s${name}="([^"]*)"`, 'u').exec(tag)?.[1];
}

/** A page the build wrote: its URL and its languages are the ones its own `<head>` declares. */
function builtPage(app: AppName, path: string, html: string): Page {
  const links = html.slice(0, html.indexOf('</head>')).match(/<link\s[^>]*>/gu) ?? [];
  const canonical = links.find((tag) => attribute(tag, 'rel') === 'canonical');
  const url = canonical === undefined ? undefined : attribute(canonical, 'href');
  if (url === undefined) throw new Error(`discovery: ${app} ${path} has no canonical link`);
  const alternates = new Map<string, string>();
  for (const tag of links) {
    const lang = attribute(tag, 'hreflang');
    const href = attribute(tag, 'href');
    if (attribute(tag, 'rel') === 'alternate' && lang !== undefined && href !== undefined) alternates.set(lang, href);
  }
  return { app, lang: langOf(path), url, alternates, html };
}

const langOf = (path: string): Lang => (/^\/es(?:\/|$)/u.test(path) ? 'es' : 'en');

/** The paths a route painted per request has, without its language. */
function pathsOf(pattern: string, params: Params): readonly string[] {
  if (REDIRECTS.includes(pattern)) return [];
  const param = /:(\w+)/u.exec(pattern);
  if (param === null) return [pattern];
  const values = params[pattern];
  if (values === undefined) throw new Error(`discovery: nobody says which pages ${pattern} has`);
  return values.map((value) => pattern.replace(param[0], value));
}

/**
 * Every page of the three apps, or `undefined` while one of them is not built, or is being built
 * right now: the build that ends last sees them all.
 */
export function readPages(params: Params): readonly Page[] | undefined {
  const pages: Page[] = [];
  for (const app of APPS) {
    const dist = distOf(app);
    const deployFile = join(APPS_DIR, app, '.fudic', 'edge', 'deploy.json');
    const manifestFile = join(dist, 'fudic-routes.json');
    if (!existsSync(deployFile) || !existsSync(manifestFile)) return undefined;
    const { base, pages: built } = json(deployFile) as Deployed;
    for (const { path } of built) {
      const file = join(dist, path, 'index.html');
      if (!existsSync(file)) return undefined;
      pages.push(builtPage(app, path, readFileSync(file, 'utf8')));
    }
    const { routes } = json(manifestFile) as Manifest;
    const written = new Set(built.map(({ path }) => path));
    for (const { pattern, mode } of routes) {
      if (mode === 'ssg' || written.has(pattern) || langOf(pattern) !== 'en') continue;
      for (const path of pathsOf(pattern, params)) {
        const en = `${SITE}${base}${path.slice(1)}`;
        const es = `${SITE}${base}es${path}`;
        const alternates = new Map([['en', en], ['es', es], ['x-default', en]]);
        pages.push({ app, lang: 'en', url: en, alternates }, { app, lang: 'es', url: es, alternates });
      }
    }
  }
  return pages;
}
