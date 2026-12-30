/**
 * `/_guide` (CLI-43): the project's style guide as a page, in `fudic dev` only.
 *
 * Colours, fonts, favicon and pieces are spread between `@fudic/guide` and the project's brand,
 * and nobody remembers how they look together without seeing them. The dev server writes this
 * page into `.fudic/guide/` every time it reads the routes, from the project's own files: the
 * brand as its layout links it, the tokens as the page receives them, each piece from where it
 * comes. The user never edits it (it is rewritten), and a build never sees it: only the dev
 * server adds its route.
 *
 * It is a page like any other, compiled by the same pipeline, so it receives exactly the CSS
 * the project's pages receive. Everything it measures is measured here, in Node: the page has
 * no script.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, posix, relative, resolve } from 'node:path';
import { CONFIG_FILE } from '@fudic/config';
import { chainGuide, chainIcons, dependencyChain, nodeGuideFs, nodePackageFs, nodeResolveFs, resolveHref, resolveHrefPath, type ResolveFs } from '@fudic/resolve';
import { analyzePage } from './analyze.js';
import { catalogMarkup, catalogOf, fudText, writeCatalogPages, type CatalogEntry } from './catalog.js';
import type { DiscoverResult, RouteBuild } from './discover.js';
import { nodeLibraryFs } from './library.js';

/** The URL of the page, under the app's base. */
export const GUIDE_PATTERN = '/_guide';

/** Whether a route is the guide's: its page, or the page of a component, `/_guide/ui-card`. */
const isGuide = (pattern: string): boolean => pattern === GUIDE_PATTERN || pattern.startsWith(`${GUIDE_PATTERN}/`);

/** The folder of the pages of the components, inside `GUIDE_DIR`. */
const COMPONENTS_DIR = 'components';

/** Where the page is written, inside the project: `.fudic/` is ignored by git. */
export const GUIDE_DIR = '.fudic/guide';

/** The file name of the page, as the route records it. */
export const GUIDE_FILE = '_guide.fud';

const LAYOUT_FILE = '_layout.fud';

/** A `<link>` of the layout's head, its attributes as written (`@@` already read as `@`). */
type Attributes = ReadonlyMap<string, string>;

/** The brand as a layout links it, rebased to the folder of the guide page. */
export interface Brand {
  /** The `<link>` lines for the guide's layout, as `.fud` source. */
  readonly links: readonly string[];
  /** The favicon's `href`, as `.fud` source, when the layout links one. */
  readonly icon?: string;
  /** The brand's stylesheets, absolute, in the order the layout links them. */
  readonly sheets: readonly string[];
  /** Every brand file the page shows, absolute. */
  readonly files: readonly string[];
}

const NO_BRAND: Brand = { links: [], sheets: [], files: [] };

/** The `<link>`s of the first `<head>` of a `.fud`, with their attributes. */
export function headLinks(source: string): readonly Attributes[] {
  const head = /<head\b[^>]*>([\s\S]*?)<\/head>/iu.exec(source)?.[1] ?? '';
  const withoutComments = head.replace(/@\*[\s\S]*?\*@/gu, '');
  return [...withoutComments.matchAll(/<link\b([^>]*)>/giu)].map((m) => {
    const attributes = new Map<string, string>();
    for (const a of m[1]!.matchAll(/([a-z][\w-]*)(?:\s*=\s*"([^"]*)")?/giu)) {
      attributes.set(a[1]!.toLowerCase(), (a[2] ?? '').replace(/@@/gu, '@'));
    }
    return attributes;
  });
}

/**
 * The brand of a layout (CLI-43): its favicon, the font it preloads, and the stylesheets that sit
 * beside the favicon (`fonts.css`, `tokens.css`), rebased from the layout to `guideDir`. A
 * layout with no favicon has no brand this can tell apart from its other sheets: none.
 */
export function brandOf(layoutPath: string, source: string, guideDir: string, io: ResolveFs = nodeResolveFs()): Brand {
  const links = headLinks(source);
  const icon = links.find((l) => (l.get('rel') ?? '').split(/\s+/u).includes('icon') && l.has('href'));
  if (icon === undefined) return NO_BRAND;
  const where = (href: string): string | undefined => {
    const r = resolveHref(layoutPath, href, io);
    return r.outcome === 'path' || r.outcome === 'package' ? r.path : undefined;
  };
  const iconPath = where(icon.get('href')!);
  if (iconPath === undefined) return NO_BRAND;
  const brandDir = dirname(iconPath);
  /** The href the guide page writes: a package's as it is, a path rebased to the page's folder. */
  const rebased = (href: string, path: string): string =>
    /^[./\\]/u.test(href) ? posix.normalize(relative(guideDir, path).split('\\').join('/')).replace(/^(?!\.)/u, './') : href;
  const iconHref = fudText(rebased(icon.get('href')!, iconPath));
  const lines: string[] = [];
  const sheets: string[] = [];
  const files: string[] = [iconPath];
  for (const link of links) {
    const href = link.get('href');
    if (href === undefined) continue;
    const path = where(href);
    if (path === undefined || !path.startsWith(brandDir)) continue;
    const rel = link.get('rel') ?? '';
    const out = fudText(rebased(href, path));
    if (link === icon) {
      lines.push(`<link rel="icon" href="${iconHref}">`);
    } else if (rel === 'preload' && link.get('as') === 'font') {
      lines.push(`<link rel="preload" href="${out}" as="font" type="${fudText(link.get('type') ?? 'font/woff2')}" crossorigin>`);
      files.push(path);
    } else if (rel === 'stylesheet') {
      lines.push(`<link rel="stylesheet" href="${out}">`);
      sheets.push(path);
      files.push(path);
    }
  }
  return { links: lines, icon: iconHref, sheets, files };
}

/** The `--guide-*` of a sheet's top-level `:root` rules, in order; `@media` blocks left out. */
export function rootTokens(css: string): ReadonlyMap<string, string> {
  let text = css.replace(/\/\*[\s\S]*?\*\//gu, '');
  // Drop every at-rule block, braces matched: what it declares holds only under its condition.
  for (let at = text.search(/@[a-z-]+[^{;]*\{/iu); at !== -1; at = text.search(/@[a-z-]+[^{;]*\{/iu)) {
    let depth = 0;
    let end = text.indexOf('{', at);
    for (; end < text.length; end++) {
      if (text[end] === '{') depth++;
      else if (text[end] === '}' && --depth === 0) break;
    }
    text = text.slice(0, at) + text.slice(end + 1);
  }
  const out = new Map<string, string>();
  for (const rule of text.matchAll(/:root\s*\{([^}]*)\}/gu)) {
    for (const d of rule[1]!.matchAll(/(--guide-[\w-]+)\s*:\s*([^;]+);?/gu)) out.set(d[1]!, d[2]!.trim());
  }
  return out;
}

type Mode = 'light' | 'dark';

/** The two values of a colour: `light-dark(a, b)`, or one value for both modes. */
export function modes(value: string): Readonly<Record<Mode, string>> {
  if (!value.startsWith('light-dark(') || !value.endsWith(')')) return { light: value, dark: value };
  const inner = value.slice('light-dark('.length, -1);
  // The comma between the two, not one inside a colour of either: `oklch(0.8 0.1 / 50%)`, `rgb(1, 2, 3)`.
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === '(') depth++;
    else if (inner[i] === ')') depth--;
    else if (inner[i] === ',' && depth === 0) return { light: inner.slice(0, i).trim(), dark: inner.slice(i + 1).trim() };
  }
  return { light: value, dark: value };
}

/** WCAG 2.2 contrast of two `#rgb` / `#rrggbb` colours, or `undefined` for anything else. */
export function contrast(a: string, b: string): number | undefined {
  const lum = (hex: string): number | undefined => {
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu.exec(hex);
    if (m === null) return undefined;
    const full = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join('') : m[1]!;
    const ch = (i: number): number => {
      const c = parseInt(full.slice(i * 2, i * 2 + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * ch(0) + 0.7152 * ch(1) + 0.0722 * ch(2);
  };
  const [x, y] = [lum(a), lum(b)];
  if (x === undefined || y === undefined) return undefined;
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** The pairs `@fudic/guide` promises (WCAG 2.2 AA): what is read, on what, and the least it needs. */
export const PAIRS: readonly (readonly [string, string, number])[] = [
  ...['ink', 'muted', 'accent', 'danger'].flatMap((fg) => ['surface', 'raised'].map((bg) => [fg, bg, 4.5] as const)),
  ['on-accent', 'accent', 4.5],
  ['on-danger', 'danger', 4.5],
  ['brand-on-ink', 'ink', 4.5],
  ...['line', 'focus'].flatMap((fg) => ['surface', 'raised'].map((bg) => [fg, bg, 3] as const)),
  ['brand', 'surface', 3],
];

/** A size's px at a viewport `width` px wide: a `clamp(rem, rem + vw, rem)` or a plain rem. */
export function sizeAt(value: string, width: number): number | undefined {
  const plain = /^([\d.]+)rem$/u.exec(value);
  if (plain !== null) return Number(plain[1]) * 16;
  const m = /^clamp\(\s*([\d.]+)rem\s*,\s*([\d.]+)rem\s*\+\s*([\d.]+)vw\s*,\s*([\d.]+)rem\s*\)$/u.exec(value);
  if (m === null) return undefined;
  const [min, base, vw, max] = [1, 2, 3, 4].map((i) => Number(m[i]));
  return Math.min(max!, Math.max(min!, base! + (vw! * width) / 1600)) * 16;
}

/** Where a file of the guide comes from, for the table of pieces. */
export interface PieceOrigin {
  readonly name: string;
  /** `@fudic/guide`, or the file that replaces it, relative to the project. */
  readonly from: string;
  readonly extracted: boolean;
}

/** An icon of the project, drawn by its name, and the file it comes from. */
export interface IconOrigin {
  readonly name: string;
  /** Under the package it is in, or relative to the project. */
  readonly from: string;
  readonly own: boolean;
}

/** What the page shows. Plain data, so the page is a pure function of it. */
export interface GuideFacts {
  readonly project: string;
  readonly brand: Brand;
  /** The tokens as the page receives them: the guide's, then the brand's over them. */
  readonly tokens: ReadonlyMap<string, string>;
  /** Which file each token's value comes from, relative to the project. */
  readonly tokenFrom: ReadonlyMap<string, string>;
  readonly pieces: readonly PieceOrigin[];
  /** The icons, by name. */
  readonly icons?: readonly IconOrigin[];
  /** The brand's files, relative to the project. */
  readonly brandFiles: readonly string[];
  /** The components of the project and of its libraries, each with a page of its own. */
  readonly components?: readonly CatalogEntry[];
}

/** One element per piece, to see it styled; the ones that need a script or a file are named only. */
const SPECIMENS: Readonly<Record<string, string>> = {
  p: '<p>A paragraph of text that reads at the size of the body, with <a href="#pieces">a link</a>, <abbr title="Declarative Shadow DOM">DSD</abbr>, <mark>a mark</mark>, <code>code</code>, <small>small print</small> and H<sub>2</sub>O.</p>',
  blockquote: '<blockquote><p>A quotation, with the bar in the brand colour.</p></blockquote>',
  ul: '<ul><li>An item</li><li>Another item</li></ul>',
  ol: '<ol><li>First</li><li>Second</li></ol>',
  dl: '<dl><dt>Term</dt><dd>Its definition.</dd></dl>',
  pre: '<pre><code>const answer = 42;</code></pre>',
  hr: '<hr>',
  address: '<address>1 Example Street</address>',
  table: '<table><thead><tr><th>Name</th><th>Value</th></tr></thead><tbody><tr><td>One</td><td>1</td></tr><tr><td>Two</td><td>2</td></tr></tbody></table>',
  details: '<details><summary>Details</summary><p>What opens.</p></details>',
  fieldset:
    '<fieldset><legend>A form</legend><label for="g-text">Text</label><input id="g-text" value="Some text"><label for="g-select">Select</label><select id="g-select"><option>One</option><option>Two</option></select><label for="g-area">Textarea</label><textarea id="g-area">Several lines</textarea><label><input type="checkbox" checked> A checkbox</label><button>A button</button> <button disabled>Disabled</button></fieldset>',
  progress: '<p><label for="g-progress">Progress</label> <progress id="g-progress" value="60" max="100">60%</progress></p>',
  meter: '<p><label for="g-meter">Meter</label> <meter id="g-meter" value="0.7">70%</meter> <output>70%</output></p>',
  figure: '<figure><div class="g-figure"></div><figcaption>A figure and its caption.</figcaption></figure>',
};

/** The pieces another piece's specimen paints, by the piece that shows them. */
const SHOWN_IN: Readonly<Record<string, string>> = {
  a: 'p', abbr: 'p', mark: 'p', code: 'p', small: 'p', sub: 'p',
  button: 'fieldset', input: 'fieldset', label: 'fieldset', select: 'fieldset', textarea: 'fieldset',
  output: 'meter',
};

/** The files of the guide that paint no element of their own: the whole page shows them. */
const WHOLE_PAGE = new Set(['tokens', 'document', 'base', 'guide']);

const html = (strings: TemplateStringsArray, ...values: readonly string[]): string =>
  strings.reduce((out, s, i) => out + s + (values[i] ?? ''), '');

/** A ratio and whether it passes, or that it cannot be measured. */
function ratioCell(fg: string, bg: string, least: number): string {
  const r = contrast(fg, bg);
  if (r === undefined) return '<td class="g-meta">not measured</td>';
  const pass = r >= least;
  return `<td class="${pass ? 'g-pass' : 'g-fail'}">${r.toFixed(2)}:1 ${pass ? 'passes' : 'fails'}</td>`;
}

/** What a piece's card shows: its specimen, or where else it is seen. */
function specimenOf(name: string): string {
  const own = SPECIMENS[name] ?? (/^h[1-6]$/u.test(name) ? `<${name} class="g-heading">Heading ${name.slice(1)}</${name}>` : undefined);
  if (own !== undefined) return `<div class="g-specimen">${own}</div>`;
  if (SHOWN_IN[name] !== undefined) return `<p class="g-meta">Shown in <code>${SHOWN_IN[name]!}</code>.</p>`;
  if (WHOLE_PAGE.has(name)) return '<p class="g-meta">This whole page.</p>';
  return '<p class="g-meta">Not shown: it needs a file or a script.</p>';
}

/** The `.fud` of the guide page and of its layout. */
export function guidePageSources(facts: GuideFacts): { readonly page: string; readonly layout: string } {
  const t = facts.tokens;
  /** A token the page has: every pair below is filtered to those first. */
  const value = (name: string): string => t.get(`--guide-${name}`)!;
  const from = (name: string): string => fudText(facts.tokenFrom.get(name) ?? '');
  const of = (prefix: string): (readonly [string, string])[] => [...t].filter(([n]) => n.startsWith(prefix));
  const colours = [...t].filter(([, v]) => /^(light-dark\(|#|rgb|hsl|oklch|color)/u.test(v));

  const swatches = colours
    .map(([n, v]) => {
      const m = modes(v);
      return html`<li class="g-card"><span class="g-swatch"><span class="g-light" style="background: var(${n})"></span><span class="g-dark" style="background: var(${n})"></span></span><code>${n}</code><span class="g-meta">${fudText(m.light)} · ${fudText(m.dark)}</span><span class="g-meta">${from(n)}</span></li>`;
    })
    .join('\n');

  const pairs = PAIRS.filter(([fg, bg]) => t.has(`--guide-${fg}`) && t.has(`--guide-${bg}`))
    .map(([fg, bg, least]) => {
      const [f, b] = [modes(value(fg)), modes(value(bg))];
      return html`<tr><td><span class="g-sample" style="color: var(--guide-${fg}); background: var(--guide-${bg})">Aa</span> <code>${fg}</code> on <code>${bg}</code></td><td>${String(least)}:1</td>${ratioCell(f.light, b.light, least)}${ratioCell(f.dark, b.dark, least)}</tr>`;
    })
    .join('\n');

  const row = (sample: string, name: string, meta: string): string =>
    html`<li class="g-row">${sample}<code>${name}</code><span class="g-meta">${meta}</span></li>`;
  const scale = of('--guide-text-')
    .map(([n, v]) => {
      const at = [360, 768, 1200].map((w) => sizeAt(v, w));
      const px = at.every((x) => x !== undefined) ? at.map((x) => `${x!.toFixed(0)}px`).join(' · ') : fudText(v);
      return row(`<span class="g-type" style="font-size: var(${n})">The quick brown fox</span>`, n, px);
    })
    .join('\n');
  const families = of('--guide-font-')
    .map(([n, v]) => row(`<span class="g-type" style="font-family: var(${n})">Sphinx of black quartz, judge my vow. 0123456789</span>`, n, fudText(v)))
    .join('\n');
  const weights = of('--guide-weight-')
    .map(([n, v]) => row(`<span class="g-type" style="font-weight: var(${n})">Weight ${fudText(v)}</span>`, n, fudText(v)))
    .join('\n');

  const card = (sample: string, n: string, v: string): string =>
    html`<li class="g-card">${sample}<code>${n}</code><span class="g-meta">${fudText(v)} · ${from(n)}</span></li>`;
  const spaceList = of('--guide-space-')
    .map(([n, v]) => card(`<span class="g-bar" style="inline-size: var(${n})"></span>`, n, v))
    .join('\n');
  const shapeList = [...of('--guide-radius-'), ...of('--guide-shadow-')]
    .map(([n, v]) => card(`<span class="g-shape" style="${n.includes('radius') ? 'border-radius' : 'box-shadow'}: var(${n})"></span>`, n, v))
    .join('\n');

  const shows = (name: string): number => (specimenOf(name).startsWith('<div') ? 0 : 1);
  const pieceCards = [...facts.pieces]
    .sort((a, b) => shows(a.name) - shows(b.name))
    .map((p) => html`<li class="g-card"><span class="g-piece"><code>${p.name}</code><span class="${p.extracted ? 'g-own' : 'g-meta'}">${fudText(p.from)}</span></span>${specimenOf(p.name)}</li>`)
    .join('\n');

  const favicon =
    facts.brand.icon === undefined
      ? '<p>The layout links no favicon.</p>'
      : `<ul class="g-icons">${[16, 32, 64, 180].map((s) => `<li><img src="${facts.brand.icon!}" width="${String(s)}" height="${String(s)}" alt=""><span>${String(s)}px</span></li>`).join('')}</ul>`;
  const brandFiles = facts.brandFiles.length === 0 ? '' : `<ul class="g-files">${facts.brandFiles.map((f) => `<li><code>${fudText(f)}</code></li>`).join('')}</ul>`;
  const both = `<p>Text at the size of the body, with <a href="#modes">a link</a> and <mark>a mark</mark>.</p><p><button>Button</button></p>`;

  const icons = facts.icons ?? [];
  // Drawn as a component draws one: the name is the custom property, and the page brings it.
  const iconCards = icons
    .map((i) => html`<li class="g-card"><span class="g-icon" style="mask-image: var(--guide-icon-${i.name})"></span><code>${i.name}</code><span class="${i.own ? 'g-own' : 'g-meta'}">${fudText(i.from)}</span></li>`)
    .join('\n');
  const iconSection =
    icons.length === 0
      ? ''
      : `\n<h2 id="icons">Icons</h2>\n<p class="g-meta">Each <code>.svg</code> of <code>icons/</code> in the guide, by the name a prop of type <code>Icon</code> takes and CSS reads as <code>var(--guide-icon-…)</code>. A page carries only the ones it uses.</p>\n<ul class="g-cards">\n${iconCards}\n</ul>\n`;
  const iconLink = icons.length === 0 ? '' : '<li><a href="#icons">Icons</a></li>';

  const components = facts.components ?? [];
  const catalog =
    components.length === 0
      ? ''
      : `\n<h2 id="components">Components</h2>\n<p class="g-meta">Yours and the ones your libraries export, by the folder each is in under <code>components/</code>. Each has a page: the component alive, its code, and what it takes.</p>\n${catalogMarkup(components)}\n`;
  const catalogLink = components.length === 0 ? '' : '<li><a href="#components">Components</a></li>';

  const layout = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
${facts.brand.links.map((l) => `    ${l}`).join('\n')}
    <link rel="stylesheet" href="fudic:css?inline">
    <script type="module" src="fudic:runtime"></script>
    @RenderHead()
  </head>
  <body>
    <main>@RenderBody()</main>
  </body>
</html>
`;

  const page = `<link rel="layout" href="./${LAYOUT_FILE}">
@* Written by fudic dev from the project's files, and rewritten every time: do not edit it. *@

<head>
  <title>Style guide · ${fudText(facts.project)}</title>
  <style>
    main { max-inline-size: 76rem; margin: 0 auto; padding: var(--guide-space-5); }
    nav ul { display: flex; flex-wrap: wrap; gap: 0 var(--guide-space-4); padding: 0; list-style: none; }
    .g-meta { color: var(--guide-muted); font-size: var(--guide-text-sm); overflow-wrap: anywhere; }
    .g-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr)); gap: var(--guide-space-4); margin: 0; padding: 0; list-style: none; }
    .g-pieces { grid-template-columns: repeat(auto-fill, minmax(20rem, 1fr)); }
    .g-card { display: flex; flex-direction: column; gap: var(--guide-space-2); padding: var(--guide-space-3); border: 1px solid var(--guide-rule); border-radius: var(--guide-radius-md); }
    .g-card code { font-size: var(--guide-text-sm); }
    .g-swatch { display: flex; block-size: 3.5rem; border: 1px solid var(--guide-rule); border-radius: var(--guide-radius-sm); overflow: hidden; }
    .g-swatch span { flex: 1; }
    .g-light { color-scheme: light; }
    .g-dark { color-scheme: dark; }
    .g-sample { display: inline-block; padding: 0.1rem 0.5rem; font-weight: var(--guide-weight-bold); border-radius: var(--guide-radius-sm); }
    .g-pass { color: var(--guide-success); }
    .g-fail { color: var(--guide-danger); font-weight: var(--guide-weight-bold); }
    .g-modes { display: grid; grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr)); gap: var(--guide-space-4); }
    .g-mode { padding: var(--guide-space-4); color: var(--guide-ink); background: var(--guide-surface); border: 1px solid var(--guide-rule); border-radius: var(--guide-radius-md); }
    .g-rows { margin: 0; padding: 0; list-style: none; }
    .g-row { display: grid; grid-template-columns: minmax(0, 1fr) 12rem 14rem; gap: var(--guide-space-4); align-items: baseline; padding-block: var(--guide-space-2); border-block-end: 1px solid var(--guide-rule); }
    .g-type { overflow-wrap: anywhere; }
    .g-bar { display: block; block-size: 1rem; background: var(--guide-accent); }
    .g-shape { display: block; inline-size: 4rem; block-size: 3rem; background: var(--guide-raised); border: 1px solid var(--guide-line); }
    .g-icons { display: flex; flex-wrap: wrap; align-items: end; gap: var(--guide-space-5); padding: 0; list-style: none; }
    .g-icons li { display: grid; justify-items: center; gap: var(--guide-space-2); color: var(--guide-muted); font-size: var(--guide-text-sm); }
    .g-files { padding-inline-start: var(--guide-space-5); }
    .g-piece { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--guide-space-2); font-size: var(--guide-text-sm); }
    .g-own { font-weight: var(--guide-weight-bold); color: var(--guide-accent); overflow-wrap: anywhere; }
    .g-specimen > :first-child { margin-block-start: 0; }
    .g-specimen > :last-child { margin-block-end: 0; }
    .g-icon { inline-size: 2rem; block-size: 2rem; background: currentColor; mask: center / contain no-repeat; }
    @media (forced-colors: active) { .g-icon { background: CanvasText; } }
    .g-figure { block-size: 4rem; background: var(--guide-raised); border-radius: var(--guide-radius-md); }
    @media (max-width: 40rem) {
      .g-row { grid-template-columns: minmax(0, 1fr); gap: var(--guide-space-1); }
    }
  </style>
</head>

<h1>Style guide</h1>
<p class="g-meta">${fudText(facts.project)}, as its pages receive it: the guide of <code>@@fudic/guide</code>, the brand over it, and the pieces you extracted. Only <code>fudic dev</code> serves this page; a build never publishes it. Change a file and it reloads.</p>
<nav aria-label="Sections"><ul><li><a href="#brand">Brand</a></li><li><a href="#colours">Colours</a></li><li><a href="#contrast">Contrast</a></li><li><a href="#modes">Both modes</a></li><li><a href="#type">Type</a></li><li><a href="#space">Space</a></li><li><a href="#shape">Shape</a></li><li><a href="#pieces">Pieces</a></li>${iconLink}${catalogLink}</ul></nav>

<h2 id="brand">Brand</h2>
${favicon}
${brandFiles}

<h2 id="colours">Colours</h2>
<p class="g-meta">Each swatch is the token in light mode, then in dark mode, with the file its value comes from.</p>
<ul class="g-cards">
${swatches}
</ul>

<h2 id="contrast">Contrast</h2>
<p class="g-meta">What the guide promises, WCAG 2.2 AA, measured from the values above. A colour that is not a hex is not measured.</p>
<table>
<thead><tr><th>Pair</th><th>Needs</th><th>Light</th><th>Dark</th></tr></thead>
<tbody>
${pairs}
</tbody>
</table>

<h2 id="modes">Both modes</h2>
<div class="g-modes">
<div class="g-mode g-light">${both}</div>
<div class="g-mode g-dark">${both}</div>
</div>

<h2 id="type">Type</h2>
<p class="g-meta">Each size at 360, 768 and 1200 pixels wide. Make the window narrower to see them change.</p>
<ul class="g-rows">
${scale}
${families}
${weights}
</ul>

<h2 id="space">Space</h2>
<ul class="g-cards">
${spaceList}
</ul>

<h2 id="shape">Shape</h2>
<ul class="g-cards">
${shapeList}
</ul>

<h2 id="pieces">Pieces</h2>
<p class="g-meta">Each file of the guide, where it comes from, and what it paints. In the accent colour, the ones the project made its own with <code>fudic guide eject</code>.</p>
<ul class="g-cards g-pieces">
${pieceCards}
</ul>
${iconSection}${catalog}`;
  return { page, layout };
}

/** The layout a guide page takes its brand from: the root route's, else the first route's. */
export interface LayoutSource {
  readonly path: string;
  readonly source: string;
}

/** Everything the page shows, read from the project at `root`. */
export function guideFacts(root: string, layout: LayoutSource | undefined, guideDir: string): GuideFacts {
  const brand = layout === undefined ? NO_BRAND : brandOf(layout.path, layout.source, guideDir);
  const rel = (path: string): string => relative(root, path).split('\\').join('/');
  const chain = dependencyChain(root, nodePackageFs());
  const guide = chainGuide(chain, nodeGuideFs(), CONFIG_FILE);
  const tokens = new Map<string, string>();
  const tokenFrom = new Map<string, string>();
  const read = (path: string, label: string): void => {
    if (!existsSync(path)) return;
    for (const [name, v] of rootTokens(readFileSync(path, 'utf8'))) {
      tokens.set(name, v);
      tokenFrom.set(name, label);
    }
  };
  const pieces: PieceOrigin[] = [];
  if (guide !== undefined) {
    const base = guide.base.name;
    const names = new Set([
      ...readdirSync(guide.baseDir).filter((f) => f.endsWith('.css')),
      ...guide.extras.map((e) => posix.basename(e.path)),
    ]);
    for (const file of [...names].sort()) {
      // Every name is the base guide's or an extracted one's, and `fileFor` answers both.
      const { path, extracted } = guide.fileFor(file)!;
      pieces.push({ name: file.slice(0, -'.css'.length), from: extracted ? rel(path) : base, extracted });
    }
    const tokensFile = guide.fileFor('tokens.css');
    if (tokensFile !== undefined) read(tokensFile.path, tokensFile.extracted ? rel(tokensFile.path) : `${base}/tokens.css`);
  }
  // Under its real name, as the walk names every package.
  const own = chain.at(-1)?.root;
  const icons = [...chainIcons(chain, nodeGuideFs(), CONFIG_FILE).icons.values()].map(({ name, path, from }): IconOrigin => {
    const inside = path.slice(from.root.length + 1);
    return { name, from: from.root === own ? inside : `${from.name}/${inside}`, own: from.root === own };
  });
  for (const sheet of brand.sheets) read(sheet, rel(sheet));
  const manifest = join(root, 'package.json');
  const project = (existsSync(manifest) ? (JSON.parse(readFileSync(manifest, 'utf8')) as { name?: string }).name : undefined) ?? basename(root);
  return { project, brand, tokens, tokenFrom, pieces, icons, brandFiles: brand.files.map(rel) };
}

/**
 * Write the guide page of the project at `root` into `.fudic/guide/`, and return its path. A file
 * is written only when it changes: the dev server watches it, and an unchanged write would
 * reload every open page.
 */
export function writeGuidePage(root: string, layout: LayoutSource | undefined, components: readonly CatalogEntry[] = []): string {
  const dir = resolve(root, GUIDE_DIR);
  const sources = guidePageSources({ ...guideFacts(root, layout, dir), components });
  mkdirSync(dir, { recursive: true });
  const write = (file: string, text: string): void => {
    const path = join(dir, file);
    if (!existsSync(path) || readFileSync(path, 'utf8') !== text) writeFileSync(path, text);
  };
  write(LAYOUT_FILE, sources.layout);
  write(GUIDE_FILE, sources.page);
  return join(dir, GUIDE_FILE);
}

/**
 * The routes of `found` and `/_guide` (CLI-43): what the dev server serves. Its brand is the one
 * the root route's layout links, else the first route's that links one.
 *
 * In an app with two locales or more it is compiled for one, `locale`, as any page of it: what a
 * component says goes in `t()`, that no module has until it is compiled for a language.
 */
export function withGuidePage(found: DiscoverResult, root: string, locale?: string): DiscoverResult {
  const routed = [...found.routes].sort((a, b) => Number(b.route.pattern === '/') - Number(a.route.pattern === '/'));
  const from = routed.find((rb) => rb.analysis.layoutHref !== undefined && rb.analysis.layoutHref !== '');
  let layout: LayoutSource | undefined;
  if (from !== undefined) {
    const path = resolveHrefPath(from.absPath, from.analysis.layoutHref!, nodeResolveFs());
    if (existsSync(path)) layout = { path, source: readFileSync(path, 'utf8') };
  }
  const pagesDir = resolve(root, GUIDE_DIR, COMPONENTS_DIR);
  const components = catalogOf(root, pagesDir, nodeLibraryFs());
  const routeOf = (absPath: string, pattern: string): RouteBuild => ({
    route: { file: basename(absPath), pattern, params: [] },
    absPath,
    analysis: analyzePage(readFileSync(absPath, 'utf8')),
    decision: { mode: 'ssr', prerender: false, enumerate: false, prerenderedHtml: false },
    ...(locale === undefined ? {} : { locale }),
  });
  const guide = routeOf(writeGuidePage(root, layout, components), GUIDE_PATTERN);
  const pages = [...writeCatalogPages(components, pagesDir, `../${LAYOUT_FILE}`)].map(([tag, path]) =>
    routeOf(path, `${GUIDE_PATTERN}/${tag}`),
  );
  return { ...found, routes: [...appRoutes(found.routes), guide, ...pages] };
}

/**
 * The app's own routes: all but `/_guide`. The dev edge renders the guide page, and nothing else
 * learns of it: not the manifest the Service Worker navigates by, nor the link pass that feeds it.
 */
export function appRoutes(routes: readonly RouteBuild[]): readonly RouteBuild[] {
  return routes.filter((rb) => !isGuide(rb.route.pattern));
}
