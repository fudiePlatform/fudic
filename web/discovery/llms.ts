/**
 * `llms.txt` (https://llmstxt.org): what Fudic is, how to start, and a map of every page. The map
 * follows the menus the pages themselves show, so its order and its names are the reader's.
 */

import { APPS, SITE, type AppName, type Page } from './pages';

const INTRO = `# Fudic

> A Backend for Frontend (BFF) built on Web Components. A framework designed to disappear: you write standards (HTML, CSS and TypeScript), the server renders it with Declarative Shadow DOM, and JavaScript arrives only where a component needs it. What you learn is the web, not Fudic. Open source (MIT). Today the view renders in TypeScript on Node, Deno or Bun; C#, Java, Go, Rust and Python servers are on the way.

Almost everything in a \`.fud\` file is the web platform: HTML, CSS, custom elements, \`<template shadowrootmode>\`, ES modules. What is Fudic's own is small: the \`@\` template syntax, \`.fudapi\` (the typed contract between a page and its server) and \`.fudspec\` (acceptance criteria that run in a real browser).

- 100 · 100 · 100 · 100 in Lighthouse, on mobile and desktop
- 2.43 KiB of JavaScript on the critical path
- 0 JS on a page with no state
- 155/100 · A+ in Mozilla Observatory, 12 of 12 mandatory tests

## Start here

- [Home](${SITE}/): what Fudic is, and the measured figures above
- [Getting started](${SITE}/docs/getting-started): create an app, first component, signal and click
- [Working with the MCP](${SITE}/mcp/): how an agent builds with Fudic: a guide per version, compiler checks, and \`.fudspec\` criteria approved by the human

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

## Core concepts

- [Template syntax](${SITE}/docs/template-syntax): a \`.fud\` file is standard HTML with one mark added, the \`@\` (Razor syntax, TypeScript)
- [Server functions](${SITE}/docs/server/functions): the \`.fudapi\` contract: declare, implement with \`handle\`, call by name
- [Criteria](${SITE}/docs/testing): \`.fudspec\` acceptance criteria that run in a real browser
- [Coming from React](${SITE}/docs/coming-from/react): every concept translated, and what to unlearn
`;

/** The heading of each app's pages. */
const HEADINGS: Readonly<Record<AppName, string>> = { site: 'Documentation', mcp: 'MCP', tutorials: 'Tutorials', components: 'Components' };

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

const link = (name: string, url: string, about: string): string =>
  `- [${name.replace(/[[\]]/gu, '\\$&')}](${url})${about === '' ? '' : `: ${about}`}`;

/** The pages of an app in English, a section per chapter, each page with what it is about. */
function sectionsOf(app: AppName, pages: readonly Page[]): string {
  const own = pages.filter((page) => page.app === app && page.lang === 'en');
  const html = new Map(own.map((page) => [page.url, page.html]));
  const groups = new Map<string, string[]>([['', []]]);
  for (const { url, name, group } of entriesOf(app, own)) {
    const page = html.get(url);
    groups.set(group, [...(groups.get(group) ?? []), link(name, url, page === undefined ? '' : descriptionOf(page))]);
  }
  return [...groups]
    .filter(([, lines]) => lines.length > 0)
    .map(([group, lines]) => `## ${HEADINGS[app]}${group === '' ? '' : `: ${group}`}\n\n${lines.join('\n')}\n`)
    .join('\n');
}

/** The same pages in Spanish, by name: `Optional` is what a reader short of room may skip. */
function optionalOf(pages: readonly Page[]): string {
  const lines = APPS.flatMap((app) =>
    entriesOf(app, pages.filter((page) => page.app === app && page.lang === 'es')).map(({ name, url }) => link(name, url, '')),
  );
  return `## Optional\n\nThe same pages in Spanish.\n\n${lines.join('\n')}\n`;
}

export function llmsOf(pages: readonly Page[]): string {
  return [INTRO, ...APPS.map((app) => sectionsOf(app, pages)), optionalOf(pages)].join('\n');
}
