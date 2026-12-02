/**
 * The three actions of the editor that make a piece of the style guide the project's own
 * (SDD-89 §3.9):
 *
 * 1. In a file of the guide — the one «go to definition» opens from a component — extract it
 *    into the project's folder of pieces, as `fudic guide eject` does: the copy replaces the
 *    guide's file of the same name everywhere.
 * 2. In a page or a layout, on an element a piece paints, copy that piece's rules into the
 *    page's `<style>`: the guide still arrives, and the page overrides it.
 * 3. In a component, on a name of `shadowrootadoptedstylesheets`, stop adopting the piece and
 *    copy its rules into the component's `<style>`, before its own.
 *
 * Which file is the piece is the answer of `@fudic/resolve`, the one the build and the CLI give.
 */

import { posix } from 'node:path';
import { adoptedStylesOf, piecesForTag, type ElementNode, type GuidePiece, type HtmlContent } from '@fudic/compiler';
import { CONFIG_FILE } from '@fudic/config';
import { chainGuide, dependencyChain, owningPackage, specifierOf, type FudicPackage } from '@fudic/resolve';
import { toPosix } from '@fudic/typecheck';
import type { CodeAction, LanguageServicePlugin } from '@volar/language-service';
import { URI } from 'vscode-uri';
import type { TextDocument } from 'vscode-languageserver-textdocument';
import type { CachedDocument } from '../document-cache.js';
import type { FileSystemScanner } from '../types.js';
import { guideFsOf } from './guide-pieces.js';

/** Where a project keeps the pieces it extracts when its `fudic.json` names no folder yet. */
const PIECES_DIR = 'src/guide';

/** The relative files a sheet names in its `url()`s, as written. */
function relativeUrls(css: string): readonly string[] {
  const found = [...css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gu)].map((m) => m[2]!.trim());
  return [...new Set(found.filter((url) => !/^[a-z][a-z0-9+.-]*:/iu.test(url) && !url.startsWith('/') && !url.startsWith('#')))];
}

/** A whole-text replacement range for `text`. */
function wholeRange(text: string): { start: { line: number; character: number }; end: { line: number; character: number } } {
  const lines = text.split('\n');
  return { start: { line: 0, character: 0 }, end: { line: lines.length - 1, character: lines.at(-1)!.length } };
}

/**
 * The project a file of the guide installed under `node_modules` belongs to: the app whose
 * `node_modules` holds it, or — in a workspace, whose install is at the root — the library that
 * declares `guide.pieces`. `undefined` for a file that is not installed.
 */
function consumerOf(file: string, fs: FileSystemScanner): { readonly dir: string; readonly configText: string } | undefined {
  const at = file.indexOf('/node_modules/');
  if (at === -1) return undefined;
  const root = file.slice(0, at);
  const own = fs.readFile(`${root}/${CONFIG_FILE}`);
  if (own !== undefined) return { dir: root, configText: own };
  for (const folder of ['libs', 'packages']) {
    for (const name of fs.readDirectory?.(`${root}/${folder}`) ?? []) {
      const text = fs.readFile(`${root}/${folder}/${name}/${CONFIG_FILE}`);
      if (text !== undefined && /"pieces"\s*:/u.test(text)) return { dir: `${root}/${folder}/${name}`, configText: text };
    }
  }
  return undefined;
}

/** Action 1: «Extract input.css into the project», in a file of the guide that wins for it. */
export function extractPieceActions(path: string, fs: FileSystemScanner): CodeAction[] {
  const file = toPosix(path);
  if (!file.endsWith('.css')) return [];
  const consumer = consumerOf(file, fs);
  if (consumer === undefined) return [];
  const { dir: target, configText } = consumer;
  const gfs = guideFsOf(fs);
  const root = fs.realPath(target);
  const guide = chainGuide(dependencyChain(root, gfs), gfs, CONFIG_FILE);
  const name = file.slice(file.lastIndexOf('/') + 1);
  const wins = guide?.fileFor(name);
  if (wins === undefined || fs.realPath(wins.path) !== fs.realPath(file) || wins.from.root === root) return [];
  const config = JSON.parse(configText) as { guide?: { pieces?: string; sheet?: string } };
  if (config.guide?.sheet !== undefined) return [];
  const folder = `${target}/${config.guide?.pieces ?? PIECES_DIR}`;
  const css = fs.readFile(wins.path) ?? '';
  const copies: [string, string][] = [[`${folder}/${name}`, css]];
  const from = wins.path.slice(0, wins.path.lastIndexOf('/'));
  for (const url of relativeUrls(css)) {
    const clean = url.replace(/[?#].*$/u, '');
    const text = fs.readFile(posix.join(from, clean));
    if (text !== undefined) copies.push([posix.join(folder, clean), text]);
  }
  const fresh = copies.filter(([dest]) => fs.readFile(dest) === undefined);
  if (fresh.length === 0) return [];
  const created = fresh.flatMap(([dest, text]) => {
    const uri = URI.file(dest).toString();
    return [
      { kind: 'create' as const, uri, options: { ignoreIfExists: true } },
      { textDocument: { uri, version: null }, edits: [{ range: wholeRange(''), newText: text }] },
    ];
  });
  const declares =
    config.guide === undefined
      ? [
          {
            textDocument: { uri: URI.file(`${target}/${CONFIG_FILE}`).toString(), version: null },
            edits: [{ range: wholeRange(configText), newText: `${JSON.stringify({ ...config, guide: { pieces: PIECES_DIR } }, null, 2)}\n` }],
          },
        ]
      : [];
  const dest = URI.file(fresh[0]![0]).toString();
  return [
    {
      title: `Extract ${name} into ${posix.relative(target, folder)}/ of this project`,
      kind: 'refactor.extract',
      edit: { documentChanges: [...created, ...declares] },
      command: { title: 'Open the copy', command: 'vscode.open', arguments: [dest] },
    },
  ];
}

/**
 * A piece's rules as they read from `at`: each relative `url()` rewritten to the same file — a
 * relative path inside the same package, the package's specifier from another one (SDD-89 §5).
 */
function rebased(piece: GuidePiece, at: string, fs: FileSystemScanner): string {
  const from = piece.path.slice(0, piece.path.lastIndexOf('/'));
  const own = owningPackage(at, fs);
  return piece.css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gu, (whole, _q: string, url: string) => {
    if (!relativeUrls(whole).includes(url.trim())) return whole;
    const file = posix.join(from, url.trim());
    const owner = owningPackage(file, fs);
    if (owner !== undefined && owner === own) {
      const rel = posix.relative(posix.dirname(at), file);
      return `url("${rel.startsWith('.') ? rel : `./${rel}`}")`;
    }
    const pkg = owner === undefined ? undefined : packageOf(owner, fs);
    const spec = pkg === undefined ? undefined : specifierOf(pkg, file, fs);
    return spec === undefined ? whole : `url("${spec}")`;
  });
}

/**
 * A package root as `specifierOf` takes it, with the name its manifest declares. `root` is an
 * answer of `owningPackage`, which only names a folder whose `package.json` it could read.
 */
function packageOf(root: string, fs: FileSystemScanner): Pick<FudicPackage, 'name' | 'root'> | undefined {
  const name = (JSON.parse(fs.readFile(`${root}/package.json`)!) as { name?: unknown }).name;
  return typeof name === 'string' ? { name, root } : undefined;
}

/** The elements under `offset`, outermost first, and the one whose tag name it is on. */
function elementChainAt(nodes: readonly HtmlContent[], offset: number): readonly ElementNode[] {
  for (const node of nodes) {
    if (node.type !== 'element') {
      // A Razor construct (`@if`, `@foreach`, …) keeps its branches in fields of its own: every
      // list of nodes it holds is walked, as the compiler's visitors walk them.
      if (offset < node.span.start || offset >= node.span.end) continue;
      for (const value of Object.values(node) as unknown[]) {
        const lists = Array.isArray(value) ? [value] : typeof value === 'object' && value !== null ? Object.values(value).filter(Array.isArray) : [];
        for (const list of lists as unknown[][]) {
          const nodes = list.filter((n): n is HtmlContent => typeof n === 'object' && n !== null && 'type' in n && 'span' in n);
          const found = elementChainAt(nodes, offset);
          if (found.length > 0) return found;
        }
      }
      continue;
    }
    if (offset < node.span.start || offset >= node.span.end) continue;
    if (offset <= node.openSpan.start + 1 + node.name.length) return [node];
    const inner = elementChainAt(node.children, offset);
    return inner.length === 0 ? [] : [node, ...inner];
  }
  return [];
}

/** Where a copy goes in a `<head>`: inside its `<style>`, or a new `<style>` before `</head>`. */
function intoHead(head: ElementNode | undefined, css: string, first: boolean): { readonly at: number; readonly text: string } | undefined {
  const style = head?.children.find((c): c is ElementNode => c.type === 'element' && c.name === 'style');
  if (style?.closeSpan !== undefined) {
    return first ? { at: style.openSpan.end, text: `\n${css.trim()}\n` } : { at: style.closeSpan.start, text: `${css.trim()}\n  ` };
  }
  if (head?.closeSpan !== undefined) return { at: head.closeSpan.start, text: `  <style>\n${css.trim()}\n  </style>\n` };
  return undefined;
}

/** Action 2: on an element of a page or a layout a piece paints, copy its rules into the page. */
export function copyToPageActions(
  cached: CachedDocument,
  document: TextDocument,
  offset: number,
  pieces: readonly GuidePiece[],
  fs: FileSystemScanner,
): CodeAction[] {
  const doc = cached.document;
  if (doc.type !== 'route-document' && doc.type !== 'layout-document') return [];
  const chain = elementChainAt(cached.html.children, offset);
  const element = chain.at(-1);
  if (element === undefined || element.name === 'head' || element.name === 'html' || element.name === 'body') return [];
  const ancestors = chain.slice(0, -1).reverse().map((a) => a.name);
  return piecesForTag(pieces, element.name, ancestors).flatMap((name): CodeAction[] => {
    const piece = pieces.find((p) => p.name === name)!;
    const css = rebased(piece, cached.path, fs);
    const place =
      intoHead(doc.head, css, false) ??
      (doc.type === 'route-document'
        ? { at: doc.layoutLink.span.end, text: `\n<head>\n  <style>\n${css.trim()}\n  </style>\n</head>` }
        : undefined);
    if (place === undefined) return [];
    const at = document.positionAt(place.at);
    return [
      {
        title: `Copy the guide's styles for <${element.name}> into this page (${name})`,
        kind: 'refactor',
        edit: { changes: { [document.uri]: [{ range: { start: at, end: at }, newText: place.text }] } },
      },
    ];
  });
}

/**
 * Action 3: on a name of `shadowrootadoptedstylesheets`, copy the piece into the component's
 * `<style>`, before its own rules — where it was in the cascade — and stop adopting it.
 */
export function copyToComponentActions(
  cached: CachedDocument,
  document: TextDocument,
  offset: number,
  pieces: readonly GuidePiece[],
  fs: FileSystemScanner,
): CodeAction[] {
  const doc = cached.document;
  if (doc.type !== 'component-document' || doc.template === undefined) return [];
  const adopted = adoptedStylesOf(doc.template).names;
  const name = adopted.find(({ span }) => span.start <= offset && offset <= span.end);
  const piece = name === undefined ? undefined : pieces.find((p) => p.name === name.name);
  if (name === undefined || piece === undefined) return [];
  const css = rebased(piece, cached.path, fs);
  // A component with a template has its host: the template is the host's child. And its <head>,
  // when it has one, is closed: one left open swallows the host, and then there is no template.
  const place = intoHead(doc.head, css, true) ?? {
    at: doc.host!.span.start,
    text: `<head>\n  <style>\n${css.trim()}\n  </style>\n</head>\n\n`,
  };
  const attribute = doc.template.attributes.find(
    (a) => typeof a.name === 'string' && a.name.toLowerCase() === 'shadowrootadoptedstylesheets',
  )!;
  const rest = adopted.filter((a) => a !== name).map((a) => a.name);
  // The whole attribute rewritten: what stays, or nothing when it was the only name.
  const removal =
    rest.length === 0
      ? { start: cached.source.slice(0, attribute.span.start).trimEnd().length, end: attribute.span.end, text: '' }
      : { start: attribute.span.start, end: attribute.span.end, text: `shadowrootadoptedstylesheets="${rest.join(' ')}"` };
  const pos = (n: number): { line: number; character: number } => document.positionAt(n);
  return [
    {
      title: `Copy the guide's ${piece.name} into this component and stop adopting it`,
      kind: 'refactor',
      edit: {
        changes: {
          [document.uri]: [
            { range: { start: pos(place.at), end: pos(place.at) }, newText: place.text },
            { range: { start: pos(removal.start), end: pos(removal.end) }, newText: removal.text },
          ],
        },
      },
    },
  ];
}

/** Action 1 as a service of its own: it answers in a `.css` file, where the `.fud` plugin does not. */
export function createGuideExtractService(fs: FileSystemScanner): LanguageServicePlugin {
  return {
    name: 'fudic-guide-extract',
    capabilities: { codeActionProvider: {} },
    create(context) {
      return {
        provideCodeActions(document) {
          if (document.languageId !== 'css') return undefined;
          const uri = URI.parse(document.uri);
          if (context.decodeEmbeddedDocumentUri(uri) !== undefined) return undefined;
          return extractPieceActions(uri.fsPath, fs);
        },
      };
    },
  };
}
