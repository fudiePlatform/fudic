/**
 * The components of a project as pages: `/_guide` lists them by category and `/_guide/<tag>`
 * shows one alive, with the code that writes it and its contract — what the editor's hover says.
 *
 * The project's own and the ones its libraries export. The category is the folder between
 * `components/` and the component's own: `components/forms/ui-field/ui-field.fud` is in Forms.
 *
 * What is mounted is the component's example, `<tag>.example.fud` beside it: a component that uses
 * it as a page would. Without one, the `base` case of its fixture, when its props are plain
 * values; and with neither, its page says how to write one. Everything is read from the parse:
 * no TypeScript is loaded, so the dev server starts as fast as it did.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, posix as posixPath, relative } from 'node:path';
import { findLibraries, specifierOf, type LibraryFs } from '@fudic/resolve';
import { contractOf, type Contract } from '@fudic/typecheck/contract';
import { parseFud } from './parse.js';

const EXAMPLE = '.example.fud';

/** What a component's page mounts. */
export type Live =
  | { readonly kind: 'example'; readonly tag: string; readonly href: string; readonly source: string }
  | { readonly kind: 'base'; readonly fixture: string; readonly props: readonly string[] }
  | { readonly kind: 'bare' }
  | { readonly kind: 'none' };

/** A component of the catalogue. Every `href` is as its page writes it. */
export interface CatalogEntry {
  readonly tag: string;
  /** The folder of its category, or `''` when it is in none. */
  readonly category: string;
  readonly href: string;
  /** The package that exports it; absent for the project's own. */
  readonly library?: string;
  readonly contract: Contract;
  readonly live: Live;
}

/** `text` written in `.fud` source as text. */
export function fudText(text: string): string {
  return text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;').replace(/@/gu, '@@');
}

const posix = (path: string): string => path.replace(/\\/gu, '/');

/** The folder between `components/` and the component's own, or `''`. */
export function categoryOf(file: string): string {
  const folders = posix(file).split('/').slice(0, -1);
  const inside = folders.slice(folders.lastIndexOf('components') + 1);
  return folders.includes('components') && inside.length > 1 ? inside[0]! : '';
}

/** `forms` → `Forms`, `data-display` → `Data display`. */
export function categoryName(category: string): string {
  if (category === '') return 'Components';
  const words = category.replace(/[-_]+/gu, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A type whose value a page can read out of a fixture: text, numbers, booleans and their literals. */
const PLAIN_TYPE = /^(?:\s*\|?\s*(?:string|number|boolean|true|false|-?\d+(?:\.\d+)?|'[^']*'|"[^"]*"))+\s*$/u;

/** The `base` case of a fixture, as a key of its cases. */
const BASE_CASE = /^\s*(?:base|'base'|"base")\s*:/mu;

/** The components of the project at `root` and of its libraries, as pages in `dir` write them. */
export function catalogOf(root: string, dir: string, fs: LibraryFs): readonly CatalogEntry[] {
  const found = new Map<string, CatalogEntry>();
  const collect = (files: readonly string[], hrefOf: (file: string) => string | undefined, library?: string): void => {
    for (const file of files.map(posix).sort()) {
      if (file.endsWith(EXAMPLE)) continue;
      const source = fs.readFile(file);
      const href = hrefOf(file);
      if (source === undefined || href === undefined) continue;
      const document = parseFud(source);
      if (document.type !== 'component-document' || document.name === '' || found.has(document.name)) continue;
      const contract = contractOf(source, document);
      found.set(document.name, {
        tag: document.name,
        category: categoryOf(file),
        href,
        ...(library === undefined ? {} : { library }),
        contract,
        live: liveOf(file, contract, hrefOf, fs, library === undefined),
      });
    }
  };

  const own = (file: string): string => posix(relative(dir, file));
  collect(fs.fudFiles(join(root, 'src')), own);
  for (const library of findLibraries(root, fs)) {
    collect(library.files, (file) => specifierOf(library, file, fs), library.name);
  }
  return [...found.values()].sort((a, b) => a.category.localeCompare(b.category) || a.tag.localeCompare(b.tag));
}

function liveOf(
  file: string,
  contract: Contract,
  hrefOf: (file: string) => string | undefined,
  fs: LibraryFs,
  own: boolean,
): Live {
  const stem = file.slice(0, -'.fud'.length);
  const example = `${stem}${EXAMPLE}`;
  const text = fs.readFile(example);
  const href = text === undefined ? undefined : hrefOf(example);
  if (text !== undefined && href !== undefined) {
    const document = parseFud(text);
    // A library's example links its components by path; whoever copies it links them by package.
    const source = own ? text : text.replace(/href="(\.[^"]+\.fud)"/gu, (whole, path: string) => {
      const specifier = hrefOf(posixPath.join(posixPath.dirname(example), path));
      return specifier === undefined ? whole : `href="${specifier}"`;
    });
    if (document.type === 'component-document' && document.name !== '') return { kind: 'example', tag: document.name, href, source };
  }
  const required = contract.props.filter((prop) => prop.required);
  if (required.length === 0) return { kind: 'bare' };
  const plain = required.every((prop) => prop.type !== undefined && PLAIN_TYPE.test(prop.type));
  // A fixture need not have a `base`: its cases are named as its author likes.
  if (own && plain && BASE_CASE.test(fs.readFile(`${stem}.fixture.ts`) ?? '')) {
    return { kind: 'base', fixture: hrefOf(`${stem}.fixture`)!, props: required.map((prop) => prop.name) };
  }
  return { kind: 'none' };
}

/** The prose of a JSDoc: its paragraphs, and what it writes between backticks as code. */
export function docMarkup(doc: string): string {
  return doc
    .split(/\n\s*\n/u)
    .map((paragraph) => `<p>${inline(paragraph)}</p>`)
    .join('\n');
}

const inline = (text: string): string =>
  fudText(text.replace(/\s*\n\s*/gu, ' ')).replace(/`([^`]+)`/gu, '<code>$1</code>');

const code = (text: string): string => `<code>${fudText(text)}</code>`;

/**
 * A table whose rows stack where the page is narrow: it never scrolls, so it is no stop for the
 * keyboard. The roles say it is a table also then, when its CSS no longer lays it out as one.
 */
function table(caption: string, headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const head = headers.map((header) => `<th role="columnheader" scope="col">${header}</th>`).join('');
  const body = rows
    .map(([first, ...rest]) => `<tr role="row"><th role="rowheader" scope="row">${first!}</th>${rest.map((cell) => `<td role="cell">${cell}</td>`).join('')}</tr>`)
    .join('\n');
  return `<div class="contract-table"><table role="table" aria-label="${caption}">\n<thead role="rowgroup"><tr role="row">${head}</tr></thead>\n<tbody role="rowgroup">\n${body}\n</tbody>\n</table></div>`;
}

/** The contract of a component as `.fud` markup: what the hover over its tag says, in tables. */
export function contractMarkup(contract: Contract): string {
  const parts: string[] = [];
  const section = (title: string, body: string): void => {
    parts.push(`<h2 id="${title.toLowerCase()}">${title}</h2>\n${body}`);
  };
  if (contract.props.length > 0) {
    const rows = contract.props.map((prop) => [
      code(prop.name),
      prop.type === undefined ? '' : code(prop.type),
      prop.required ? 'Required' : prop.default === undefined ? '' : `<span class="contract-default">${code(prop.default)}</span>`,
      prop.doc === undefined ? '' : inline(prop.doc),
    ]);
    section('Props', table('Props', ['Name', 'Type', 'Default', 'What it is for'], rows));
  }
  if (contract.events.length > 0) {
    const rows = contract.events.map((event) => [
      code(event.name),
      event.detail === undefined ? '' : code(event.detail),
      event.doc === undefined ? '' : inline(event.doc),
    ]);
    section('Events', table('Events', ['Name', 'Detail', 'When, and what it carries'], rows));
  }
  const list = (items: readonly string[]): string => `<ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`;
  const slots = [...(contract.defaultSlot ? ['The content between its tags'] : []), ...contract.slots.map(code)];
  if (slots.length > 0) section('Slots', list(slots));
  const named = [...contract.parts.map(code), ...(contract.partsDynamic ? ['And parts computed at run time'] : [])];
  if (named.length > 0) section('Parts', list(named));
  if (contract.tokens.length > 0) section('Tokens', list(contract.tokens.map(code)));
  return parts.join('\n\n');
}

/** The list of the catalogue, for `/_guide`: a heading per category, its components under it. */
export function catalogMarkup(entries: readonly CatalogEntry[]): string {
  const categories = [...new Set(entries.map((entry) => entry.category))];
  return categories
    .map((category) => {
      const cards = entries
        .filter((entry) => entry.category === category)
        .map((entry) => {
          const doc = entry.contract.doc?.split(/\n\s*\n/u)[0];
          const from = entry.library === undefined ? '' : `<span class="g-meta">${fudText(entry.library)}</span>`;
          return `<li class="g-card"><a href="_guide/${entry.tag}">${code(entry.tag)}</a>${doc === undefined ? '' : `<span>${inline(doc)}</span>`}${from}</li>`;
        });
      return `<h3>${fudText(categoryName(category))}</h3>\n<ul class="g-cards g-pieces">\n${cards.join('\n')}\n</ul>`;
    })
    .join('\n\n');
}

/** The page of one component, as `.fud` source. */
export function componentPage(entry: CatalogEntry, layout: string): string {
  const { tag, live, contract } = entry;
  const links = [`<link rel="layout" href="${layout}">`];
  let script = '';
  let mount: string;
  let written: string | undefined;
  if (live.kind === 'example') {
    links.push(`<link rel="component" href="${live.href}">`);
    mount = `<${live.tag}></${live.tag}>`;
    written = live.source.trim();
  } else if (live.kind === 'none') {
    mount = `<p>Nothing to show yet: write ${code(`${tag}${EXAMPLE}`)} beside the component, a component that uses it as a page would.</p>`;
  } else {
    links.push(`<link rel="component" href="${entry.href}">`);
    const props = live.kind === 'base' ? live.props : [];
    if (live.kind === 'base') {
      script = `@code {\n  import cases from '${live.fixture}';\n\n  const { ${props.map((prop) => `${prop}: ${prop}Case`).join(', ')} } = cases.base;\n}\n\n`;
    }
    mount = `<${tag}${props.map((prop) => ` .${prop}=@${prop}Case`).join('')}>${contract.defaultSlot ? tag : ''}</${tag}>`;
  }
  const from = entry.library === undefined ? '' : ` · ${fudText(entry.library)}`;
  return `${links.join('\n')}
@* Written by fudic dev from the component's file, and rewritten every time: do not edit it. *@

${script}<head>
  <title>${tag} · Style guide</title>
  <style>
    main { max-inline-size: 60rem; margin: 0 auto; padding: var(--guide-space-5); }
    .live { padding: var(--guide-space-5); border: 1px solid var(--guide-rule); border-radius: var(--guide-radius-md); }
    pre { white-space: pre-wrap; overflow-wrap: anywhere; }
    .contract-table { position: relative; container-type: inline-size; }
    .contract-table th { text-align: start; }
    @container (inline-size < 40rem) {
      .contract-table thead { position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); }
      .contract-table :is(table, tbody, tr, th, td) { display: block; }
      .contract-table tbody tr { padding-block: var(--guide-space-3); border-bottom: 1px solid var(--guide-rule); }
      .contract-table tbody :is(th, td) { padding: 0; border: 0; overflow-wrap: anywhere; }
      .contract-table tbody td:not(:empty) { margin-block-start: var(--guide-space-2); }
      .contract-default::before { content: "Default: "; }
    }
  </style>
</head>

<nav aria-label="Breadcrumb"><a href="../_guide#components">Style guide</a></nav>
<h1>${tag}</h1>
<p>${fudText(categoryName(entry.category))}${from}</p>
${contract.doc === undefined ? '' : docMarkup(contract.doc)}

<div class="live">${mount}</div>
${written === undefined ? '' : `\n<h2 id="code">Code</h2>\n<pre><code>${fudText(written)}</code></pre>\n`}
${contractMarkup(contract)}
`;
}

/**
 * Write the page of every component into `dir`, and return the path of each by its tag. A file is
 * written only when it changes, and the page of a component that is gone is removed: the folder is
 * fudic's, and what it holds is typechecked with the project.
 */
export function writeCatalogPages(entries: readonly CatalogEntry[], dir: string, layout: string): ReadonlyMap<string, string> {
  mkdirSync(dir, { recursive: true });
  const written = new Map<string, string>();
  for (const entry of entries) {
    const path = join(dir, `${entry.tag}.fud`);
    const text = componentPage(entry, layout);
    if (!existsSync(path) || readFileSync(path, 'utf8') !== text) writeFileSync(path, text);
    written.set(entry.tag, path);
  }
  for (const file of readdirSync(dir)) {
    if (file.endsWith('.fud') && !written.has(basename(file, '.fud'))) rmSync(join(dir, file));
  }
  return written;
}
