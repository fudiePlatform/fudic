/**
 * `llms.txt` (https://llmstxt.org): what Fudic is, how to start, and a map of every page. The map
 * follows the menus the pages themselves show, so its order and its names are the reader's.
 */

import { LANGS, SITE, type AppName, type Lang, type Page } from './pages';

const INTRO = `# Fudic

> Fudic is a Backend for Frontend (BFF) built on Web Components and Declarative Shadow DOM. Components are \`.fud\` files: standard HTML, scoped CSS and TypeScript, with a small Razor-style \`@\` syntax. The server renders them, and JavaScript arrives only where a component needs it.

Almost everything in a \`.fud\` file is the web platform: HTML, CSS, custom elements, \`<template shadowrootmode>\`, ES modules. What is Fudic's own is small: the \`@\` template syntax, \`.fudapi\` (the typed contract between a page and its server) and \`.fudspec\` (acceptance criteria that run in a real browser).

- 100 · 100 · 100 · 100 in Lighthouse, on mobile and desktop
- 2.36 KiB of JavaScript on the critical path
- 0 JS on a page with no state
- 155/100 · A+ in Mozilla Observatory, 12 of 12 mandatory tests

## Start

Node.js 22.12 or later, and pnpm:

\`\`\`sh
npm install -g @fudic/cli
fudic new my-app
cd my-app
fudic dev
\`\`\`

With npm instead of pnpm: \`fudic new my-app --pm npm\`, which needs npm 11.

A component:

\`\`\`html
@code {
  import { signal } from "@fudic/core";

  const n = signal(0);
  function inc() { n.set(n() + 1); }
}

<myapp-counter>
  <template shadowrootmode="open">
    <button @click=@inc>+1</button>
    <output>@n()</output>
  </template>
</myapp-counter>
\`\`\`

\`fudic new\` also sets up the Fudic MCP server, the npm package \`@fudic/mcp\`. It runs on your machine, inside the project: it teaches an agent the version of Fudic the project has and checks what the agent writes with the project's own compiler. If you are an agent in a Fudic project, call \`fudic_status\` first.

- [Source code](https://github.com/fudiePlatform/fudic): MIT license
- [Changelog](https://github.com/fudiePlatform/fudic/blob/main/CHANGELOG.md): what changes in each version and how to update
`;

/** The heading of each app's pages, per language. */
const HEADINGS: Readonly<Record<Lang, Readonly<Record<AppName, string>>>> = {
  en: { site: 'Documentation', mcp: 'MCP', tutorials: 'Tutorials' },
  es: { site: 'Documentación', mcp: 'MCP en español', tutorials: 'Tutoriales' },
};

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Text as it is written in HTML, read: its entities decoded, in one line. */
const decoded = (text: string): string =>
  text
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/giu, (whole, dec?: string, hex?: string, name?: string) =>
      dec !== undefined ? String.fromCodePoint(Number(dec)) : hex !== undefined ? String.fromCodePoint(parseInt(hex, 16)) : (ENTITIES[name!] ?? whole),
    )
    .replace(/\s+/gu, ' ')
    .trim();

/** The text of a piece of HTML, in one line. */
const textOf = (html: string): string => decoded(html.replace(/<!--.*?-->|<[^>]+>/gsu, ''));

/** The page's `<title>` without the name of the site. */
const titleOf = (html: string): string => textOf(/<title[^>]*>(.*?)<\/title>/su.exec(html)?.[1] ?? '').split(' · ')[0]!;

const descriptionOf = (html: string): string => decoded(/<meta name="description" content="([^"]*)"/u.exec(html)?.[1] ?? '');

interface Entry {
  readonly url: string;
  readonly name: string;
  /** The chapter or category it is under; `''` when it is under none. */
  readonly group: string;
}

/** The chapters menu a page of the documentation or of the MCP shows, in its order. */
function menuOf(html: string): readonly Entry[] {
  const start = html.indexOf('<nav class="docs-nav"');
  const nav = start < 0 ? '' : html.slice(start, html.indexOf('</nav>', start));
  const entries: Entry[] = [];
  let group = '';
  for (const [whole, summary, href, name] of nav.matchAll(/<summary>(.*?)<\/summary>|<a href="([^"]+)"[^>]*>(.*?)<\/a>|<\/details>/gsu)) {
    if (summary !== undefined) group = textOf(summary);
    else if (href !== undefined) entries.push({ url: new URL(href, SITE).href, name: textOf(name!), group });
    else if (whole === '</details>') group = '';
  }
  return entries;
}

/** The links of a piece of HTML, absolute. */
const linksOf = (html: string): readonly string[] => [...html.matchAll(/<a href="([^"]+)"/gu)].map(([, href]) => new URL(href!, SITE).href);

/**
 * The tutorials, each under its category. The home links the first ones of each category, and the
 * page of a tutorial lists all of its own category.
 */
function tutorialsOf(pages: ReadonlyMap<string, Page>, home: Page): readonly Entry[] {
  const entries: Entry[] = [];
  const categories = new Set<string>();
  for (const first of linksOf(home.html!)) {
    const html = pages.get(first)?.html;
    const group = textOf(/<p class="nav-category">(.*?)<\/p>/su.exec(html ?? '')?.[1] ?? '');
    if (html === undefined || group === '' || categories.has(group)) continue;
    categories.add(group);
    const list = /<ol class="tutorial-list">(.*?)<\/ol>/su.exec(html)?.[1] ?? '';
    for (const url of linksOf(list)) {
      const own = pages.get(url)?.html;
      if (own !== undefined) entries.push({ url, name: titleOf(own), group });
    }
  }
  return entries;
}

/** The entries of an app in a language: what its menu lists, and every other page after the one above it. */
function entriesOf(app: AppName, own: readonly Page[]): readonly Entry[] {
  const pages = new Map(own.map((page) => [page.url, page]));
  // Its home is the page with the shortest URL.
  const home = own.reduce((a, b) => (b.url.length < a.url.length ? b : a));
  const inner = own.find((page) => page.html?.includes('<nav class="docs-nav"'));
  const menu = app === 'tutorials' ? tutorialsOf(pages, home) : menuOf(inner?.html ?? '');
  const entries = [...new Map(menu.filter(({ url }) => pages.has(url)).map((entry) => [entry.url, entry])).values()];
  const listed = new Set(entries.map(({ url }) => url));
  for (const { url, html } of own) {
    if (html === undefined || listed.has(url)) continue;
    const name = titleOf(html);
    // `/docs/cli/generate/app` goes under `/docs/cli`, after what is already there.
    const parent = entries.findLast((entry) => entry.url !== home.url && url.startsWith(`${entry.url}/`));
    if (parent === undefined) entries.unshift({ url, name, group: '' });
    else {
      const last = entries.findLastIndex((entry) => entry.url === parent.url || entry.url.startsWith(`${parent.url}/`));
      entries.splice(last + 1, 0, { url, name, group: parent.group });
    }
  }
  return entries;
}

function sectionsOf(app: AppName, lang: Lang, pages: readonly Page[]): string {
  const own = pages.filter((page) => page.app === app && page.lang === lang);
  const html = new Map(own.map((page) => [page.url, page.html]));
  const groups = new Map<string, string[]>([['', []]]);
  for (const { url, name, group } of entriesOf(app, own)) {
    const page = html.get(url);
    // The English pages say what each one is about; the Spanish list is the same map, by name.
    const about = lang === 'en' && page !== undefined ? descriptionOf(page) : '';
    const line = `- [${name.replace(/[[\]]/gu, '\\$&')}](${url})${about === '' ? '' : `: ${about}`}`;
    groups.set(group, [...(groups.get(group) ?? []), line]);
  }
  const heading = HEADINGS[lang][app];
  return [...groups]
    .filter(([, lines]) => lines.length > 0)
    .map(([group, lines]) => `## ${heading}${group === '' ? '' : `: ${group}`}\n\n${lines.join('\n')}\n`)
    .join('\n');
}

export function llmsOf(pages: readonly Page[]): string {
  const maps = LANGS.flatMap((lang) => (['site', 'mcp', 'tutorials'] as const).map((app) => sectionsOf(app, lang, pages)));
  return [INTRO, ...maps].join('\n');
}
