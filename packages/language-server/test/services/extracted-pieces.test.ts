/**
 * SDD-89 §4.4, criterion 21 (the part of the pieces) — extracted pieces in the editor.
 *
 * An app that extracts files of the guide into `src/guide`: what a component of it may adopt is
 * read from the file that wins, «go to definition» on a name of `shadowrootadoptedstylesheets`
 * opens that file, and its `fudic.json` says what the build says about the pieces (`FUD1590`,
 * `FUD1592`).
 */

import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import type { LocationLink } from '@volar/language-service';
import { CancellationToken, type Diagnostic } from 'vscode-languageserver-protocol';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { URI } from 'vscode-uri';
import { dependencyChain } from '@fudic/resolve';
import { DocumentCache } from '../../src/document-cache.js';
import { ProjectConfigs } from '../../src/project-config.js';
import { RequestStats } from '../../src/stats.js';
import { createConfigFileService } from '../../src/services/config-file.js';
import { guideFsOf, piecesDiagnostics } from '../../src/services/guide-pieces.js';
import { readPackageGuideAt, replacedGuideOf } from '@fudic/typecheck';
import { createFudicService } from '../../src/services/plugin.js';
import { adoptedStyleAt } from '../../src/services/template-attrs.js';
import { WorkspaceIndex } from '../../src/workspace-index.js';
import { fakeServiceContext, TOKEN } from '../_lsp.js';
import { LAYOUT, memoryFs } from '../_support.js';

const APP = '/ws/apps/shop';
const GUIDE = `${APP}/node_modules/@acme/guide`;
const PANEL = `${APP}/src/components/app-panel.fud`;
const LIB_A = `${APP}/node_modules/@acme/a`;
const LIB_B = `${APP}/node_modules/@acme/b`;

const json = (value: unknown): string => JSON.stringify(value);

const WORKSPACE: Readonly<Record<string, string>> = {
  [`${APP}/package.json`]: json({ name: '@acme/shop', dependencies: { '@acme/guide': '*' } }),
  [`${APP}/fudic.json`]: json({ kind: 'app', id: 'shop', prefix: 'app', guide: { pieces: 'src/guide' } }),
  [`${APP}/src/layouts/_layout.fud`]: LAYOUT,
  [`${GUIDE}/package.json`]: json({ name: '@acme/guide' }),
  [`${GUIDE}/fudic.json`]: json({ kind: 'lib', globalStyles: { base: 'base.css' }, guide: { sheet: 'guide.css' } }),
  [`${GUIDE}/guide.css`]: ['tokens', 'base', 'input', 'button'].map((f) => `@import "./${f}.css";`).join('\n'),
  [`${GUIDE}/tokens.css`]: ':root { --ink: #111; }',
  [`${GUIDE}/base.css`]: '* { box-sizing: border-box; }',
  [`${GUIDE}/input.css`]: ':where(input) { border: 1px solid; }',
  [`${GUIDE}/button.css`]: ':where(button) { padding: 0; }',
  [`${APP}/src/guide/input.css`]: ':where(input) { border: 2px solid; }',
};

const panel = (attr: string): string =>
  `<app-panel>\n  <template shadowrootmode="open" shadowrootadoptedstylesheets="${attr}"><input><button>b</button></template>\n</app-panel>\n`;

function open(marked: string, extra: Readonly<Record<string, string>> = {}) {
  const offset = marked.indexOf('|');
  const text = marked.replace('|', '');
  const fs = memoryFs({ ...WORKSPACE, ...extra, [PANEL]: text });
  const index = new WorkspaceIndex(fs);
  index.scan('/ws');
  const configs = new ProjectConfigs(fs);
  const cached = new DocumentCache(index).get(PANEL, 1, text);
  const uri = URI.file(PANEL).toString();
  const document = TextDocument.create(uri, 'fud', 1, text);
  const context = fakeServiceContext({ [uri]: cached }, () => undefined, {});
  return {
    fs,
    cached,
    configs,
    document,
    offset,
    position: document.positionAt(offset),
    service: createFudicService({ index, stats: new RequestStats(), typescript: true, configs }).create(context),
  };
}

describe('the pieces a component of the app may adopt (criterion 21)', () => {
  it('read from the file that wins: the extracted input, the guide\'s button', () => {
    const { configs } = open(panel('input button'));
    const pieces = configs.guidePiecesFor(PANEL);
    expect(pieces.map((p) => [p.name, p.path])).toEqual([
      ['input', `${APP}/src/guide/input.css`],
      ['button', `${GUIDE}/button.css`],
    ]);
    expect(pieces[0]!.css).toContain('2px');
  });

  it('go to definition on a name of shadowrootadoptedstylesheets opens the extracted piece', async () => {
    const { service, document, position } = open(panel('button in|put'));
    const found = (await service.provideDefinition?.(document, position, TOKEN)) as LocationLink[];
    expect(found).toHaveLength(1);
    expect(URI.parse(found[0]!.targetUri).fsPath.replace(/\\/gu, '/')).toBe(`${APP}/src/guide/input.css`);
    const origin = found[0]!.originSelectionRange!;
    expect(document.getText(origin)).toBe('input');
  });

  it('and the guide\'s own file for a piece nobody extracted', async () => {
    const { service, document, position } = open(panel('input but|ton'));
    const found = (await service.provideDefinition?.(document, position, TOKEN)) as LocationLink[];
    expect(URI.parse(found[0]!.targetUri).fsPath.replace(/\\/gu, '/')).toBe(`${GUIDE}/button.css`);
  });

  it('a name that is no piece falls through to the rest of go to definition', async () => {
    const { service, document, position } = open(panel('input no|pe'));
    expect(await service.provideDefinition?.(document, position, TOKEN)).toBeFalsy();
  });
});

describe('adoptedStyleAt', () => {
  it('the name under the caret, with its span; nothing off the attribute', () => {
    const { cached, offset } = open(panel('input but|ton'));
    expect(adoptedStyleAt(cached, offset)?.name).toBe('button');
    expect(adoptedStyleAt(cached, 0)).toBeUndefined();
  });

  it('nothing in a page, which adopts no sheets', () => {
    const page = '<link rel="layout" href="../layouts/_layout.fud">\n<p>x</p>\n';
    const fs = memoryFs({ ...WORKSPACE, [`${APP}/src/routes/index.fud`]: page });
    const index = new WorkspaceIndex(fs);
    index.scan('/ws');
    const cached = new DocumentCache(index).get(`${APP}/src/routes/index.fud`, 1, page);
    expect(adoptedStyleAt(cached, 5)).toBeUndefined();
  });
});

describe('guide-pieces helpers', () => {
  it('guideFsOf lists the .css files of a folder, sorted; a scanner with no readDirectory sees none', () => {
    const fs = guideFsOf(memoryFs({ '/p/b.css': '', '/p/a.css': '', '/p/x.md': '', '/p/sub/c.css': '' }));
    expect(fs.cssFiles('/p')).toEqual(['a.css', 'b.css']);
    expect(fs.readFile('/p/a.css')).toBe('');
    expect(fs.realPath('/p')).toBe('/p');
    const blind = guideFsOf({ readFile: () => undefined, realPath: (p) => p });
    expect(blind.cssFiles('/p')).toEqual([]);
  });

  it('replacedGuideOf is undefined when no package of the chain extracts anything', () => {
    const fs = guideFsOf(memoryFs({ ...WORKSPACE, [`${APP}/fudic.json`]: json({ kind: 'app', id: 'shop' }) }));
    expect(replacedGuideOf(dependencyChain(APP, fs), fs)).toBeUndefined();
    const solo = guideFsOf(memoryFs({ '/s/package.json': json({ name: 's' }), '/s/fudic.json': json({ id: 's' }) }));
    expect(replacedGuideOf(dependencyChain('/s', solo), solo)).toBeUndefined();
    expect(piecesDiagnostics(dependencyChain('/s', solo), solo)).toEqual([]);
  });

  it('readPackageGuideAt without a replacement reads the base guide as it is', () => {
    const fs = guideFsOf(memoryFs(WORKSPACE));
    const chain = dependencyChain(APP, fs);
    const base = chain.find((p) => p.root === GUIDE)!;
    const read = readPackageGuideAt(GUIDE, base.config, fs);
    expect(read.pieces.map((p) => p.path)).toEqual([`${GUIDE}/input.css`, `${GUIDE}/button.css`]);
    expect(read.sheet.files[0]).toBe(`${GUIDE}/guide.css`);
  });
});

describe('what fudic.json says of the pieces (criterion 21)', () => {
  /** With no TypeScript program: what the pieces say needs none. */
  async function diagnose(files: Readonly<Record<string, string>>): Promise<Diagnostic[]> {
    const fs = memoryFs(files);
    const index = new WorkspaceIndex(fs);
    index.scan('/ws');
    const service = createConfigFileService({ stats: new RequestStats(), project: { index, fs, typescript: ts } }).create(
      fakeServiceContext({}, () => undefined, {}),
    );
    const text = files[`${APP}/fudic.json`]!;
    const document = TextDocument.create(URI.file(`${APP}/fudic.json`).toString(), 'json', 1, text);
    return ((await service.provideDiagnostics?.(document, CancellationToken.None)) ?? []) as Diagnostic[];
  }

  it('says nothing when every extracted file replaces one of the guide', async () => {
    expect((await diagnose(WORKSPACE)).map((d) => d.code)).toEqual([]);
  });

  it('FUD1590 for a file that replaces nothing and nothing imports, naming it from the project', async () => {
    const found = await diagnose({ ...WORKSPACE, [`${APP}/src/guide/stray.css`]: 'p {}' });
    expect(found.map((d) => [d.code, d.severity])).toEqual([['FUD1590', 2]]);
    expect(found[0]!.message).toContain('src/guide/stray.css');
    expect(found[0]!.range.start).toEqual({ line: 0, character: 0 });
  });

  it('a new piece an extracted guide.css imports is no FUD1590', async () => {
    const found = await diagnose({
      ...WORKSPACE,
      [`${APP}/src/guide/guide.css`]: '@import "./input.css";\n@import "./tag.css";',
      [`${APP}/src/guide/tag.css`]: ':where(mark) {}',
    });
    expect(found.map((d) => d.code)).toEqual([]);
  });

  it('FUD1592 for two sibling libraries extracting the same file; FUD1590 of a library names its package', async () => {
    const lib = (root: string, name: string, extra: Readonly<Record<string, string>> = {}): Record<string, string> => ({
      [`${root}/package.json`]: json({ name, dependencies: { '@acme/guide': '*' } }),
      [`${root}/fudic.json`]: json({ kind: 'lib', guide: { pieces: 'src/guide' } }),
      [`${root}/src/guide/button.css`]: ':where(button) {}',
      ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [`${root}/src/guide/${k}`, v])),
    });
    const found = await diagnose({
      ...WORKSPACE,
      ...lib(LIB_A, '@acme/a'),
      ...lib(LIB_B, '@acme/b', { 'odd.css': 'p {}' }),
      [`${APP}/package.json`]: json({ name: '@acme/shop', dependencies: { '@acme/a': '*', '@acme/b': '*' } }),
    });
    expect(found.map((d) => d.code).sort()).toEqual(['FUD1590', 'FUD1592']);
    const stray = found.find((d) => d.code === 'FUD1590')!;
    expect(stray.message).toContain('@acme/b/src/guide/odd.css');
    expect(found.find((d) => d.code === 'FUD1592')!.message).toContain('"@acme/a" and "@acme/b" both extract button.css');
  });

  it('a package with no name is named by its folder', async () => {
    const found = await diagnose({
      ...WORKSPACE,
      [`${LIB_A}/package.json`]: json({ dependencies: { '@acme/guide': '*' } }),
      [`${LIB_A}/fudic.json`]: json({ kind: 'lib', guide: { pieces: 'src/guide' } }),
      [`${LIB_A}/src/guide/odd.css`]: 'p {}',
      [`${APP}/package.json`]: json({ name: '@acme/shop', dependencies: { '@acme/a': '*', '@acme/guide': '*' } }),
    });
    expect(found.map((d) => d.message).join('\n')).toContain(`${LIB_A}/src/guide/odd.css`);
  });
});
