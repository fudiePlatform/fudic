/**
 * SDD-89 §3.9, criteria 22–24 — the editor's three actions that make a piece of the guide the
 * project's own: extract a file of the guide into the project, copy a piece's rules into a page,
 * and copy a piece into a component in place of adopting it.
 *
 * Over a memory disk: an app with `@fudic/guide` installed in its `node_modules`, and a workspace
 * whose brand library declares `guide.pieces`. The edits are applied and the text read back.
 */

import { describe, expect, it } from 'vitest';
import type { CodeAction, TextEdit } from '@volar/language-service';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { URI } from 'vscode-uri';
import { guideAdoptionDiagnostics, ownStyleCss, templateSurface, type GuidePiece } from '@fudic/compiler';
import { DocumentCache } from '../../src/document-cache.js';
import { ProjectConfigs } from '../../src/project-config.js';
import { RequestStats } from '../../src/stats.js';
import {
  copyToComponentActions,
  copyToPageActions,
  createGuideExtractService,
  extractPieceActions,
} from '../../src/services/guide-actions.js';
import { createFudicService } from '../../src/services/plugin.js';
import { WorkspaceIndex } from '../../src/workspace-index.js';
import { fakeServiceContext, TOKEN } from '../_lsp.js';
import { LAYOUT, memoryFs } from '../_support.js';

const APP = '/ws/shop';
const GUIDE = `${APP}/node_modules/@fudic/guide`;
const json = (value: unknown): string => JSON.stringify(value);

const GUIDE_FILES: Readonly<Record<string, string>> = {
  [`${GUIDE}/package.json`]: json({ name: '@fudic/guide', version: '1.0.0' }),
  [`${GUIDE}/fudic.json`]: json({ kind: 'lib', globalStyles: { base: 'base.css' }, guide: { sheet: 'guide.css' } }),
  [`${GUIDE}/guide.css`]: ['tokens', 'base', 'input', 'select', 'button'].map((f) => `@import "./${f}.css";`).join('\n'),
  [`${GUIDE}/tokens.css`]: ':root { --line: #888; }',
  [`${GUIDE}/base.css`]: '* { box-sizing: border-box; }',
  [`${GUIDE}/input.css`]: ':where(input) { border: 1px solid var(--line); }',
  [`${GUIDE}/select.css`]: ':where(select) { background: url(./icons/arrow.svg) no-repeat; }',
  [`${GUIDE}/icons/arrow.svg`]: '<svg/>',
  [`${GUIDE}/button.css`]: ':where(button) { padding: 0; }',
};

const APP_FILES: Readonly<Record<string, string>> = {
  [`${APP}/package.json`]: json({ name: '@s/shop', dependencies: { '@fudic/guide': '*' } }),
  [`${APP}/fudic.json`]: json({ id: 'shop', prefix: 'app' }),
  [`${APP}/src/layouts/_layout.fud`]: LAYOUT,
  ...GUIDE_FILES,
};

/** The text of `document` after `edits`, the last first so the offsets hold. */
function apply(text: string, edits: readonly TextEdit[]): string {
  const document = TextDocument.create('file:///x', 'fud', 1, text);
  let out = text;
  for (const e of [...edits].sort((a, b) => document.offsetAt(b.range.start) - document.offsetAt(a.range.start))) {
    out = out.slice(0, document.offsetAt(e.range.start)) + e.newText + out.slice(document.offsetAt(e.range.end));
  }
  return out;
}

/** The files an action creates and edits, as `{ path: text }`. */
function written(action: CodeAction, files: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const change of action.edit?.documentChanges ?? []) {
    if ('kind' in change) continue;
    const path = URI.parse(change.textDocument.uri).fsPath.replace(/\\/gu, '/').replace(/^[A-Za-z]:/u, '');
    out[path] = apply(out[path] ?? files[path] ?? '', change.edits as TextEdit[]);
  }
  return out;
}

describe('action 1: extract a file of the guide into the project (criterion 22)', () => {
  it('in input.css of @fudic/guide: the same as fudic guide eject input, and it opens the copy', () => {
    const fs = memoryFs(APP_FILES);
    const [action, ...rest] = extractPieceActions(`${GUIDE}/input.css`, fs);
    expect(rest).toEqual([]);
    expect(action!.title).toBe('Extract input.css into src/guide/ of this project');
    expect(action!.kind).toBe('refactor.extract');
    const files = written(action!, APP_FILES);
    expect(files[`${APP}/src/guide/input.css`]).toBe(GUIDE_FILES[`${GUIDE}/input.css`]);
    expect(JSON.parse(files[`${APP}/fudic.json`]!)).toEqual({ id: 'shop', prefix: 'app', guide: { pieces: 'src/guide' } });
    const creates = (action!.edit?.documentChanges ?? []).filter((c) => 'kind' in c);
    expect(creates.map((c) => ('uri' in c ? URI.parse(c.uri).fsPath.replace(/\\/gu, '/').replace(/^[A-Za-z]:/u, '') : ''))).toEqual([
      `${APP}/src/guide/input.css`,
    ]);
    expect(action!.command).toMatchObject({ command: 'vscode.open', arguments: [URI.file(`${APP}/src/guide/input.css`).toString()] });
  });

  it('select travels with its icon; a project that names its folder keeps it, and its fudic.json is not touched', () => {
    const files = { ...APP_FILES, [`${APP}/fudic.json`]: json({ id: 'shop', guide: { pieces: 'styles/mine' } }) };
    const [action] = extractPieceActions(`${GUIDE}/select.css`, memoryFs(files));
    const out = written(action!, files);
    expect(Object.keys(out).sort()).toEqual([`${APP}/styles/mine/icons/arrow.svg`, `${APP}/styles/mine/select.css`]);
    expect(action!.title).toBe('Extract select.css into styles/mine/ of this project');
  });

  it('only the copies that are not there yet; none at all when every one is', () => {
    const files = { ...APP_FILES, [`${APP}/fudic.json`]: json({ id: 'shop', guide: { pieces: 'src/guide' } }), [`${APP}/src/guide/icons/arrow.svg`]: '<svg/>' };
    const out = written(extractPieceActions(`${GUIDE}/select.css`, memoryFs(files))[0]!, files);
    expect(Object.keys(out)).toEqual([`${APP}/src/guide/select.css`]);
  });

  it('nothing for a file that is not CSS, not installed, not the guide\'s, not the one that wins, or the project\'s own', () => {
    const fs = memoryFs(APP_FILES);
    expect(extractPieceActions(`${GUIDE}/icons/arrow.svg`, fs)).toEqual([]);
    expect(extractPieceActions(`${APP}/src/app.css`, fs)).toEqual([]);
    expect(extractPieceActions(`${GUIDE}/nope.css`, fs)).toEqual([]);
    // Installed somewhere that is no project.
    expect(extractPieceActions('/elsewhere/node_modules/@fudic/guide/input.css', fs)).toEqual([]);
    // The project already extracted it: what wins is its own copy.
    const own = { ...APP_FILES, [`${APP}/fudic.json`]: json({ id: 'shop', guide: { pieces: 'src/guide' } }), [`${APP}/src/guide/input.css`]: 'mine' };
    expect(extractPieceActions(`${GUIDE}/input.css`, memoryFs(own))).toEqual([]);
    // A project with a whole guide of its own takes no pieces.
    const sheet = { ...APP_FILES, [`${APP}/fudic.json`]: json({ id: 'shop', guide: { sheet: 'g.css' } }), [`${APP}/g.css`]: '' };
    expect(extractPieceActions(`${GUIDE}/input.css`, memoryFs(sheet))).toEqual([]);
    // A chain with no guide.
    const bare = { ...APP_FILES, [`${GUIDE}/fudic.json`]: json({ kind: 'lib' }) };
    expect(extractPieceActions(`${GUIDE}/input.css`, memoryFs(bare))).toEqual([]);
  });

  it('in a workspace, into the library that declares guide.pieces', () => {
    const WS = '/ws/acme';
    const G = `${WS}/node_modules/@fudic/guide`;
    const files: Record<string, string> = {
      [`${WS}/package.json`]: json({ name: 'acme', private: true }),
      [`${WS}/apps/web/fudic.json`]: json({ id: 'web' }),
      [`${WS}/libs/ui/fudic.json`]: json({ kind: 'lib' }),
      [`${WS}/libs/brand/package.json`]: json({ name: '@acme/brand', dependencies: { '@fudic/guide': '*' } }),
      [`${WS}/libs/brand/fudic.json`]: json({ kind: 'lib', guide: { pieces: 'src/guide' } }),
      ...Object.fromEntries(Object.entries(GUIDE_FILES).map(([k, v]) => [k.replace(GUIDE, G), v])),
    };
    const [action] = extractPieceActions(`${G}/button.css`, memoryFs(files));
    expect(Object.keys(written(action!, files))).toEqual([`${WS}/libs/brand/src/guide/button.css`]);
    // A workspace with no such library: nothing to offer.
    const none = { ...files, [`${WS}/libs/brand/fudic.json`]: json({ kind: 'lib' }) };
    expect(extractPieceActions(`${G}/button.css`, memoryFs(none))).toEqual([]);
  });

  it('as a service: only in a CSS document that is no embedded one', async () => {
    const fs = memoryFs(APP_FILES);
    const decode = (uri: URI): [URI, string] | undefined => (uri.scheme === 'embedded' ? [uri, 'x'] : undefined);
    const service = createGuideExtractService(fs).create(fakeServiceContext({}, decode));
    const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
    const css = TextDocument.create(URI.file(`${GUIDE}/input.css`).toString(), 'css', 1, '');
    expect(((await service.provideCodeActions?.(css, range, { diagnostics: [] }, TOKEN)) ?? []).length).toBe(1);
    const fud = TextDocument.create(URI.file(`${GUIDE}/input.css`).toString(), 'fud', 1, '');
    expect(await service.provideCodeActions?.(fud, range, { diagnostics: [] }, TOKEN)).toBeUndefined();
    const embedded = TextDocument.create('embedded://x/input.css', 'css', 1, '');
    expect(await service.provideCodeActions?.(embedded, range, { diagnostics: [] }, TOKEN)).toBeUndefined();
  });
});

/** A `.fud` of the app opened in the editor, with the caret at `|`. */
function open(path: string, marked: string, extra: Readonly<Record<string, string>> = {}) {
  const offset = marked.indexOf('|');
  const text = marked.replace('|', '');
  const files = { ...APP_FILES, ...extra, [path]: text };
  const fs = memoryFs(files);
  const index = new WorkspaceIndex(fs);
  index.scan('/ws');
  const configs = new ProjectConfigs(fs);
  const cached = new DocumentCache(index).get(path, 1, text);
  const document = TextDocument.create(URI.file(path).toString(), 'fud', 1, text);
  return { fs, text, offset, cached, document, configs, pieces: configs.guidePiecesFor(path) as readonly GuidePiece[] };
}

const ROUTE = `${APP}/src/routes/index.fud`;
const LINK = '<link rel="layout" href="../layouts/_layout.fud">';

describe('action 2: copy the guide\'s styles for an element into the page (criterion 23)', () => {
  it('a route with no <head>: one is created after its layout link, with the piece\'s rules', () => {
    const o = open(ROUTE, `${LINK}\n<form><in|put name="q"></form>\n`);
    const [action, ...rest] = copyToPageActions(o.cached, o.document, o.offset, o.pieces, o.fs);
    expect(rest).toEqual([]);
    expect(action!.title).toBe("Copy the guide's styles for <input> into this page (input)");
    const out = apply(o.text, Object.values(action!.edit!.changes!)[0]!);
    expect(out).toBe(`${LINK}\n<head>\n  <style>\n:where(input) { border: 1px solid var(--line); }\n  </style>\n</head>\n<form><input name="q"></form>\n`);
  });

  it('a route with a <head> and no <style>: a <style> before </head>; with one, the rules at its end', () => {
    const noStyle = open(ROUTE, `${LINK}\n<head><title>t</title></head>\n<in|put>\n`);
    const out = apply(noStyle.text, Object.values(copyToPageActions(noStyle.cached, noStyle.document, noStyle.offset, noStyle.pieces, noStyle.fs)[0]!.edit!.changes!)[0]!);
    expect(out).toContain('<title>t</title>  <style>\n:where(input) { border: 1px solid var(--line); }\n  </style>\n</head>');

    const withStyle = open(ROUTE, `${LINK}\n<head><style>.mine { margin: 0; }</style></head>\n<in|put>\n`);
    const out2 = apply(withStyle.text, Object.values(copyToPageActions(withStyle.cached, withStyle.document, withStyle.offset, withStyle.pieces, withStyle.fs)[0]!.edit!.changes!)[0]!);
    expect(out2).toContain('<style>.mine { margin: 0; }:where(input) { border: 1px solid var(--line); }\n  </style>');
  });

  it('a url() of the piece is rewritten by package name, to the same file', () => {
    const o = open(ROUTE, `${LINK}\n<sel|ect><option>a</option></select>\n`);
    const out = apply(o.text, Object.values(copyToPageActions(o.cached, o.document, o.offset, o.pieces, o.fs)[0]!.edit!.changes!)[0]!);
    expect(out).toContain('url("@fudic/guide/icons/arrow.svg")');
  });

  it('a url() of a piece extracted into the same package is relative to the page', () => {
    const extra = {
      [`${APP}/fudic.json`]: json({ id: 'shop', guide: { pieces: 'src/guide' } }),
      [`${APP}/src/guide/select.css`]: ':where(select) { background: url(./icons/arrow.svg); }',
      [`${APP}/src/guide/icons/arrow.svg`]: '<svg/>',
    };
    const o = open(ROUTE, `${LINK}\n<sel|ect><option>a</option></select>\n`, extra);
    const out = apply(o.text, Object.values(copyToPageActions(o.cached, o.document, o.offset, o.pieces, o.fs)[0]!.edit!.changes!)[0]!);
    expect(out).toContain('url("../guide/icons/arrow.svg")');
  });

  it('a url() the package does not export, an absolute one and one of another origin stay as written', () => {
    const extra = {
      [`${GUIDE}/package.json`]: json({ name: '@fudic/guide', exports: { './input.css': './input.css' } }),
      [`${GUIDE}/select.css`]: ':where(select) { background: url(./icons/arrow.svg), url(/x.png), url(https://cdn.example/y.png); }',
    };
    const o = open(ROUTE, `${LINK}\n<sel|ect><option>a</option></select>\n`, extra);
    const out = apply(o.text, Object.values(copyToPageActions(o.cached, o.document, o.offset, o.pieces, o.fs)[0]!.edit!.changes!)[0]!);
    expect(out).toContain('url(./icons/arrow.svg), url(/x.png), url(https://cdn.example/y.png)');
  });

  it('in a layout, into its <head>', () => {
    const layout = `${APP}/src/layouts/_layout.fud`;
    const o = open(layout, '<!DOCTYPE html>\n<html>\n<head>@RenderHead()</head>\n<body><but|ton>b</button>@RenderBody()</body>\n</html>\n');
    const [action] = copyToPageActions(o.cached, o.document, o.offset, o.pieces, o.fs);
    expect(apply(o.text, Object.values(action!.edit!.changes!)[0]!)).toContain('<style>\n:where(button) { padding: 0; }\n  </style>\n</head>');
  });

  it('nothing off an element a piece paints, on head, html or body, in a component, or with nowhere to write', () => {
    const none = (path: string, marked: string): number => {
      const o = open(path, marked);
      return copyToPageActions(o.cached, o.document, o.offset, o.pieces, o.fs).length;
    };
    expect(none(ROUTE, `${LINK}\n<p|>x</p>\n`)).toBe(0);
    expect(none(ROUTE, `${LINK}\n<p>te|xt</p>\n`)).toBe(0);
    expect(none(ROUTE, `${LINK}\n<he|ad><title>t</title></head>\n<p>x</p>\n`)).toBe(0);
    expect(none(`${APP}/src/layouts/_layout.fud`, '<!DOCTYPE html>\n<ht|ml>\n<head>@RenderHead()</head>\n<body>@RenderBody()</body>\n</html>\n')).toBe(0);
    expect(none(`${APP}/src/layouts/_layout.fud`, '<!DOCTYPE html>\n<html>\n<head>@RenderHead()</head>\n<bo|dy>@RenderBody()</body>\n</html>\n')).toBe(0);
    expect(none(`${APP}/src/components/app-x.fud`, '<app-x>\n  <template shadowrootmode="open"><in|put></template>\n</app-x>\n')).toBe(0);
    // Inside a block of the markup, the element is still found.
    expect(none(ROUTE, `${LINK}\n@if (true) {\n  <in|put>\n}\n`)).toBe(1);
  });
});

const COMPONENT = `${APP}/src/components/app-x.fud`;
const component = (attr: string, head = ''): string =>
  `${head}<app-x>\n  <template shadowrootmode="open" ${attr}><input><button>b</button><select></select></template>\n</app-x>\n`;

describe('action 3: copy a piece into the component (criterion 24)', () => {
  it('on input of "input button": the attribute keeps button, the rules go in a new <style>', () => {
    const o = open(COMPONENT, component('shadowrootadoptedstylesheets="in|put button"'));
    const [action, ...rest] = copyToComponentActions(o.cached, o.document, o.offset, o.pieces, o.fs);
    expect(rest).toEqual([]);
    expect(action!.title).toBe("Copy the guide's input into this component and stop adopting it");
    const out = apply(o.text, Object.values(action!.edit!.changes!)[0]!);
    expect(out).toContain('shadowrootadoptedstylesheets="button"');
    expect(out.startsWith('<head>\n  <style>\n:where(input) { border: 1px solid var(--line); }\n  </style>\n</head>\n\n<app-x>')).toBe(true);
  });

  it('criterion 24: the component then gives no FUD1440 for <input>', () => {
    const o = open(COMPONENT, component('shadowrootadoptedstylesheets="in|put button"'));
    const out = apply(o.text, Object.values(copyToComponentActions(o.cached, o.document, o.offset, o.pieces, o.fs)[0]!.edit!.changes!)[0]!);
    const after = open(COMPONENT, out);
    const doc = after.cached.document;
    if (doc.type !== 'component-document') throw new Error(doc.type);
    const found = guideAdoptionDiagnostics(doc.template, after.pieces, templateSurface(doc.template!.children), undefined, ownStyleCss(doc.head, after.text));
    expect(found.filter((d) => d.code === 'FUD1440').map((d) => after.text.slice(d.span.start, d.span.end))).toEqual(['select']);
  });

  it('the only name: the attribute goes; the rules go before the component\'s own', () => {
    const o = open(COMPONENT, component('shadowrootadoptedstylesheets="but|ton"', '<head><style>.mine { color: red; }</style></head>\n'));
    const out = apply(o.text, Object.values(copyToComponentActions(o.cached, o.document, o.offset, o.pieces, o.fs)[0]!.edit!.changes!)[0]!);
    expect(out).not.toContain('shadowrootadoptedstylesheets');
    expect(out).toContain('<template shadowrootmode="open"><input>');
    expect(out).toContain('<style>\n:where(button) { padding: 0; }\n.mine { color: red; }</style>');
  });

  it('select keeps its arrow: the url() leads to the same file', () => {
    const o = open(COMPONENT, component('shadowrootadoptedstylesheets="sel|ect"'));
    const out = apply(o.text, Object.values(copyToComponentActions(o.cached, o.document, o.offset, o.pieces, o.fs)[0]!.edit!.changes!)[0]!);
    expect(out).toContain('url("@fudic/guide/icons/arrow.svg")');
  });

  it('nothing off a name, on a name that is no piece, or in a page', () => {
    const count = (path: string, marked: string): number => {
      const o = open(path, marked);
      return copyToComponentActions(o.cached, o.document, o.offset, o.pieces, o.fs).length;
    };
    expect(count(COMPONENT, component('shadowrootadoptedstylesheets="input button"').replace('<in', '<in|'))).toBe(0);
    expect(count(COMPONENT, component('shadowrootadoptedstylesheets="no|pe"'))).toBe(0);
    expect(count(ROUTE, `${LINK}\n<in|put>\n`)).toBe(0);
  });
});

describe('the actions through the plugin', () => {
  it('provideCodeActions offers the copy into a page and into a component, with the editor\'s disk', async () => {
    for (const [path, marked, title] of [
      [ROUTE, `${LINK}\n<in|put>\n`, "Copy the guide's styles for <input> into this page (input)"],
      [COMPONENT, component('shadowrootadoptedstylesheets="in|put"'), "Copy the guide's input into this component and stop adopting it"],
    ] as const) {
      const o = open(path, marked);
      const index = new WorkspaceIndex(o.fs);
      index.scan('/ws');
      const service = createFudicService({ index, stats: new RequestStats(), typescript: true, configs: o.configs, fs: o.fs }).create(
        fakeServiceContext({ [o.document.uri]: o.cached }, () => undefined, {}),
      );
      const at = o.document.positionAt(o.offset);
      const found = ((await service.provideCodeActions?.(o.document, { start: at, end: at }, { diagnostics: [] }, TOKEN)) ?? []) as CodeAction[];
      expect(found.map((a) => a.title)).toContain(title);
      const without = createFudicService({ index, stats: new RequestStats(), typescript: true, configs: o.configs }).create(
        fakeServiceContext({ [o.document.uri]: o.cached }, () => undefined, {}),
      );
      const none = ((await without.provideCodeActions?.(o.document, { start: at, end: at }, { diagnostics: [] }, TOKEN)) ?? []) as CodeAction[];
      expect(none.map((a) => a.title)).not.toContain(title);
    }
  });
});

describe('the edges of the actions', () => {
  it('extract: a scanner that lists no folder finds no library of a workspace', () => {
    const WS = '/ws/acme';
    const G = `${WS}/node_modules/@fudic/guide`;
    const files: Record<string, string> = {
      [`${WS}/libs/brand/package.json`]: json({ name: '@acme/brand', dependencies: { '@fudic/guide': '*' } }),
      [`${WS}/libs/brand/fudic.json`]: json({ kind: 'lib', guide: { pieces: 'src/guide' } }),
      ...Object.fromEntries(Object.entries(GUIDE_FILES).map(([k, v]) => [k.replace(GUIDE, G), v])),
    };
    const { readDirectory: _, ...blind } = memoryFs(files);
    expect(extractPieceActions(`${G}/button.css`, blind)).toEqual([]);
  });

  it('extract: a url() to a file that is not there travels with nothing; a file that reads as nothing is copied empty', () => {
    const files = { ...APP_FILES, [`${GUIDE}/select.css`]: ':where(select) { background: url(./icons/gone.svg?v=1#x); }' };
    const out = written(extractPieceActions(`${GUIDE}/select.css`, memoryFs(files))[0]!, files);
    expect(Object.keys(out).filter((p) => p.endsWith('.svg'))).toEqual([]);

    const fs = memoryFs(APP_FILES);
    const unreadable = { ...fs, readFile: (path: string) => (path === `${GUIDE}/button.css` ? undefined : fs.readFile(path)) };
    const [action] = extractPieceActions(`${GUIDE}/button.css`, unreadable);
    expect(written(action!, APP_FILES)[`${APP}/src/guide/button.css`]).toBe('');
  });

  it('extract: nothing new to write when the copy is there already though fudic.json names no folder', () => {
    const files = { ...APP_FILES, [`${APP}/src/guide/button.css`]: 'mine' };
    expect(extractPieceActions(`${GUIDE}/button.css`, memoryFs(files))).toEqual([]);
  });

  it('copy: a url() beside the page is written with ./; one out of every package, or into a nameless one, as written', () => {
    const extra = {
      [`${APP}/fudic.json`]: json({ id: 'shop', guide: { pieces: 'src/guide' } }),
      [`${APP}/src/guide/select.css`]:
        ':where(select) { background: url(./icons/arrow.svg), url(../../../outside.svg), url(../../vendor/v.svg); }',
      [`${APP}/vendor/package.json`]: json({ version: '1.0.0' }),
      [`${APP}/vendor/v.svg`]: '<svg/>',
    };
    const page = `${APP}/src/page.fud`;
    const o = open(page, `${LINK.replace('../layouts', './layouts')}\n<sel|ect><option>a</option></select>\n`, extra);
    const out = apply(o.text, Object.values(copyToPageActions(o.cached, o.document, o.offset, o.pieces, o.fs)[0]!.edit!.changes!)[0]!);
    expect(out).toContain('url("./guide/icons/arrow.svg")');
    expect(out).toContain('url(../../../outside.svg)');
    expect(out).toContain('url(../../vendor/v.svg)');
  });

  it('copy into a page whose <head> is left open: a layout has nowhere to write; a route writes a <head> after its layout link', () => {
    const layout = open(`${APP}/src/layouts/_layout.fud`, '<!DOCTYPE html>\n<html>\n<head>@RenderHead()\n<body><but|ton>b</button>@RenderBody()</body>\n</html>\n');
    expect(copyToPageActions(layout.cached, layout.document, layout.offset, layout.pieces, layout.fs)).toEqual([]);
    const route = open(ROUTE, `${LINK}\n<head><title>t</title>\n<but|ton>b</button>\n`);
    const [action] = copyToPageActions(route.cached, route.document, route.offset, route.pieces, route.fs);
    expect(apply(route.text, Object.values(action!.edit!.changes!)[0]!)).toContain(`${LINK}\n<head>\n  <style>\n:where(button) { padding: 0; }`);
  });

  it('copy into a component: the only name after a line break takes the attribute alone', () => {
    const o = open(COMPONENT, '<app-x>\n  <template shadowrootmode="open"\nshadowrootadoptedstylesheets="but|ton"><button>b</button></template>\n</app-x>\n');
    const out = apply(o.text, Object.values(copyToComponentActions(o.cached, o.document, o.offset, o.pieces, o.fs)[0]!.edit!.changes!)[0]!);
    expect(out).not.toContain('shadowrootadoptedstylesheets');
    expect(out).toMatch(/<template shadowrootmode="open"\s*><button>b<\/button>/u);
  });
});
