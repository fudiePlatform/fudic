/**
 * SDD-79 §4.2, §4.3, §4.7 — the style guide as the build reads it (`src/guide.ts`, and the
 * guides in `ProjectStyleChains`): which pieces a component may adopt, what is wrong with a
 * guide, the guides each entry links and the icon it gets. Criteria 12, 13 and 17 at the host's
 * level; the build of a real workspace is `build-guide.test.ts`.
 */

import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GuideFs, IconFs } from '@fudic/resolve';
import { entryGuide, readPackageGuide, specFrom } from '../src/guide.js';
import { ProjectStyleChains } from '../src/styles.js';

const APP = '/ws/apps/tienda';
const GUIDE = `${APP}/node_modules/@acme/guide`;

const fs = (files: Readonly<Record<string, string>>): GuideFs & IconFs => ({
  // As node spells it on any platform: the build resolves the guide's imports with `path.resolve`.
  readFile: (path) => files[path.replace(/\\/gu, '/').replace(/^[A-Za-z]:/u, '')],
  realPath: (path) => path,
  // The .css files directly in `dir`, sorted; a folder exists when some file lives in it.
  cssFiles: (dir) => {
    const inside = Object.keys(files).filter((p) => p.startsWith(`${dir}/`));
    if (inside.length === 0) return undefined;
    return inside.map((p) => p.slice(dir.length + 1)).filter((n) => !n.includes('/') && n.endsWith('.css')).sort();
  },
  svgFiles: (dir) =>
    Object.keys(files)
      .filter((p) => p.startsWith(`${dir}/`) && p.endsWith('.svg'))
      .map((p) => p.slice(dir.length + 1))
      .sort(),
});

const json = (value: unknown): string => JSON.stringify(value);

/** tienda depends on the guide library; the guide has tokens, base, h1, button and a logo. */
const WORKSPACE: Readonly<Record<string, string>> = {
  [`${APP}/package.json`]: json({ name: '@acme/tienda', dependencies: { '@acme/guide': 'workspace:*' } }),
  [`${APP}/fudic.json`]: json({ kind: 'app', id: 'tienda', styles: { panel: 'panel.css' } }),
  [`${APP}/panel.css`]: '.panel { padding: 0; }',
  [`${GUIDE}/package.json`]: json({ name: '@acme/guide' }),
  [`${GUIDE}/fudic.json`]: json({
    kind: 'lib',
    globalStyles: { base: 'base.css' },
    guide: { sheet: 'guide.css', icon: 'logo.svg' },
  }),
  [`${GUIDE}/guide.css`]: '@import "./tokens.css";\n@import "./base.css";\n@import "./h1.css";\n@import "./button.css";',
  [`${GUIDE}/tokens.css`]: ':root { --ink: #111; }',
  [`${GUIDE}/base.css`]: '* { box-sizing: border-box; }',
  [`${GUIDE}/h1.css`]: 'h1 { color: var(--ink); }',
  [`${GUIDE}/button.css`]: 'button { background: url(./icons/b.svg); }',
  [`${GUIDE}/logo.svg`]: '<svg/>',
};

const ROUTE = `${APP}/src/routes/index.fud`;

describe('ProjectStyleChains and the guide', () => {
  it('a component of the app may adopt the pieces of its chain, with its own styles', () => {
    const chains = new ProjectStyleChains(APP, fs(WORKSPACE));
    expect([...chains.choosableFor(`${APP}/src/components/x.fud`).keys()]).toEqual(['h1', 'button', 'panel']);
    expect(chains.piecesFor(`${APP}/src/components/x.fud`).map((p) => p.name)).toEqual(['h1', 'button']);
    // A piece is adopted from its file: its url() resolve from it (§4.6).
    expect(chains.choosableFor(`${APP}/src/x.fud`).get('button')?.file).toBe(`${GUIDE}/button.css`);
    expect(chains.diagnostics).toEqual([]);
  });

  it('the entry links the guide of its chain, flattened from its folder, and gets its icon', () => {
    const chains = new ProjectStyleChains(APP, fs(WORKSPACE));
    const [guide] = chains.guidesFor(ROUTE);
    expect(guide?.spec).toBe('../../node_modules/@acme/guide/guide.css');
    expect(guide?.sheet.css).toContain(':root');
    expect(guide?.sheet.css).toContain('url(../../node_modules/@acme/guide/icons/b.svg)');
    expect(chains.guidesFor(ROUTE)).toBe(chains.guidesFor(ROUTE));
    expect(chains.iconFor(ROUTE)).toBe('../../node_modules/@acme/guide/logo.svg');
  });

  it('every page of a folder shares its guide, and each file is read once (finding 172)', () => {
    const asked = new Map<string, number>();
    const inner = fs(WORKSPACE);
    const counting: GuideFs & IconFs = {
      readFile: (path) => {
        asked.set(path, (asked.get(path) ?? 0) + 1);
        return inner.readFile(path);
      },
      realPath: (path) => inner.realPath(path),
      cssFiles: (dir) => inner.cssFiles(dir),
      svgFiles: (dir) => inner.svgFiles(dir),
    };
    const chains = new ProjectStyleChains(APP, counting);
    const index = chains.guidesFor(ROUTE);
    expect(chains.guidesFor(`${APP}/src/routes/about.fud`)).toBe(index);
    // Another folder sees the guide from there: its own specs, and not one file read again.
    const deeper = chains.guidesFor(`${APP}/src/routes/blog/post.fud`);
    expect(deeper).not.toBe(index);
    expect(deeper[0]?.spec).toBe('../../../node_modules/@acme/guide/guide.css');
    expect([...asked.values()].every((times) => times === 1)).toBe(true);
  });

  it('a chain with no guide links nothing and has no icon', () => {
    const chains = new ProjectStyleChains('/p', fs({ '/p/fudic.json': json({ kind: 'app', id: 'p' }) }));
    expect(chains.guidesFor('/p/a.fud')).toEqual([]);
    expect(chains.iconFor('/p/a.fud')).toBeUndefined();
    expect(chains.piecesFor('/p/a.fud')).toEqual([]);
  });

  it('two guides, both, the library first; the icon is the nearest one\'s (criterion 9, §4.7)', () => {
    const chains = new ProjectStyleChains(
      APP,
      fs({
        ...WORKSPACE,
        [`${APP}/fudic.json`]: json({ kind: 'app', id: 'tienda', guide: { sheet: 'own/guide.css', icon: 'own/icon.png' } }),
        [`${APP}/own/guide.css`]: '@import "./p.css";',
        [`${APP}/own/p.css`]: 'p { margin: 0; }',
        [`${APP}/own/icon.png`]: 'png',
      }),
    );
    expect(chains.guidesFor(ROUTE).map((g) => g.spec)).toEqual(['../../node_modules/@acme/guide/guide.css', '../../own/guide.css']);
    expect(chains.iconFor(ROUTE)).toBe('../../own/icon.png');
    expect(chains.piecesFor(ROUTE).map((p) => p.name)).toEqual(['h1', 'button', 'p']);
  });

  it('the icon of a guide that declares none is not the nearest', () => {
    const chains = new ProjectStyleChains(
      APP,
      fs({
        ...WORKSPACE,
        [`${APP}/fudic.json`]: json({ kind: 'app', id: 'tienda', guide: { sheet: 'g.css' } }),
        [`${APP}/g.css`]: '',
      }),
    );
    expect(chains.iconFor(ROUTE)).toBe('../../node_modules/@acme/guide/logo.svg');
  });

  it('guidedSheets: the global sheets of the chain a guide imports, and no other', () => {
    const chains = new ProjectStyleChains(
      APP,
      fs({
        ...WORKSPACE,
        [`${APP}/fudic.json`]: json({ kind: 'app', id: 'tienda', globalStyles: { theme: 'theme.css' } }),
        [`${APP}/theme.css`]: ':host {}',
      }),
    );
    // base is the guide's and its guide.css imports it; theme is the app's and no guide reads it.
    expect([...chains.guidedSheets(APP)]).toEqual(['base']);
    expect(chains.guidedSheets('/p').size).toBe(0);
  });

  it('FUD0741: a sheet of the app named like a piece of the guide (criterion 12)', () => {
    const chains = new ProjectStyleChains(
      APP,
      fs({
        ...WORKSPACE,
        [`${APP}/fudic.json`]: json({ kind: 'app', id: 'tienda', styles: { button: 'button.css' } }),
        [`${APP}/button.css`]: 'button {}',
      }),
    );
    expect(chains.choosableFor(ROUTE).get('button')?.file).toBe(`${GUIDE}/button.css`);
    const clash = chains.diagnostics.find((d) => d.code === 'FUD0741');
    expect(clash?.message).toContain('@acme/guide');
  });

  it('a piece that clashes with a sheet before it is not a piece', () => {
    const chains = new ProjectStyleChains(
      APP,
      fs({
        ...WORKSPACE,
        [`${GUIDE}/fudic.json`]: json({ kind: 'lib', globalStyles: { base: 'base.css' }, styles: { h1: 'other.css' }, guide: { sheet: 'guide.css' } }),
        [`${GUIDE}/other.css`]: 'h1 {}',
      }),
    );
    expect(chains.piecesFor(ROUTE).map((p) => p.name)).toEqual(['button']);
  });

  it('FUD0854 for a piece with an @import, FUD0743 for its document rule (criterion 13)', () => {
    const chains = new ProjectStyleChains(
      APP,
      fs({
        ...WORKSPACE,
        [`${APP}/fudic.json`]: json({ kind: 'app', id: 'tienda', guide: { sheet: 'g.css' } }),
        [`${APP}/g.css`]: '@import "./p.css";',
        [`${APP}/p.css`]: '@import "./q.css";\np { margin: 0; }\nbody { margin: 0; }',
        [`${APP}/q.css`]: 'q {}',
      }),
    );
    const own = chains.own(APP);
    expect(own.errors.map((d) => [d.code, d.file])).toEqual([['FUD0854', 'p.css']]);
    expect(own.warnings.map((d) => [d.code, d.file])).toEqual([['FUD0743', 'p.css']]);
  });
});

describe('readPackageGuide', () => {
  const read = (files: Readonly<Record<string, string>>, guide?: unknown) =>
    readPackageGuide(
      '/g',
      { kind: 'lib', styles: [], globalStyles: [], ...(guide === undefined ? {} : { guide }) } as never,
      ['/g/base.css'],
      fs(files),
    );

  it('nothing for a package that declares no guide', () => {
    expect(read({})).toEqual({ errors: [], warnings: [], files: [] });
  });

  it('FUD0740 when its sheet is not there', () => {
    expect(read({}, { sheet: 'guide.css' }).errors.map((d) => [d.code, d.file])).toEqual([['FUD0740', 'fudic.json']]);
  });

  it('FUD1443 over the icon\'s value in fudic.json when it is not there (criterion 17)', () => {
    const config = '{\n  "kind": "lib",\n  "guide": { "sheet": "guide.css", "icon": "logo.svg" }\n}\n';
    const result = read({ '/g/fudic.json': config, '/g/guide.css': '' }, { sheet: 'guide.css', icon: 'logo.svg' });
    const [d] = result.errors;
    expect(d?.code).toBe('FUD1443');
    expect(config.slice(d!.span!.start, d!.span!.end)).toBe('"logo.svg"');
    expect(result.guide).not.toHaveProperty('icon');
  });

  it('FUD1443 with no span when fudic.json cannot be read back', () => {
    const result = read({ '/g/guide.css': '' }, { sheet: 'guide.css', icon: 'logo.svg' });
    expect(result.errors[0]?.code).toBe('FUD1443');
    expect(result.errors[0]).not.toHaveProperty('span');
  });

  it('what the guide says of itself, in the files that say it: FUD1442, a missing import, a late one', () => {
    const result = read(
      {
        '/g/guide.css': '@import "./my-button.css";\n@import "./gone.css";\np {}\n@import "./late.css";',
        '/g/my-button.css': 'button {}',
        '/g/late.css': 'em {}',
      },
      { sheet: 'guide.css' },
    );
    expect(result.errors.map((d) => [d.code, d.file])).toEqual([
      ['FUD1442', 'guide.css'],
      ['FUD0853', 'guide.css'],
    ]);
    expect(result.warnings.map((d) => [d.code, d.file])).toEqual([['FUD0857', 'guide.css']]);
  });

  it('the globals are never pieces; each piece is a file to check', () => {
    const result = read({ '/g/guide.css': '@import "./base.css";\n@import "./h1.css";', '/g/base.css': '* {}', '/g/h1.css': 'h1 {}' }, { sheet: 'guide.css' });
    expect(result.guide?.pieces.map((p) => p.path)).toEqual(['/g/h1.css']);
    expect(result.files).toEqual([{ specifier: 'h1', entry: 'h1.css', path: '/g/h1.css', css: 'h1 {}' }]);
  });

  it('FUD1524 in the guide and in each piece, on its file; not in a global, which readStyles judges (SDD-83 criterion 21)', () => {
    const result = read(
      {
        '/g/guide.css': '@import "./base.css";\n@import "./note.css";\n',
        '/g/base.css': 'textarea { field-sizing: content; }',
        '/g/note.css': 'textarea { field-sizing: content; }\n@supports (field-sizing: content) { p { field-sizing: content; } }',
      },
      { sheet: 'guide.css' },
    );
    expect(result.warnings.map((d) => [d.code, d.file, d.span?.start])).toEqual([
      ['FUD1524', 'note.css', 11],
      ['FUD1524', 'note.css', 25],
    ]);
  });
});

describe('entryGuide and specFrom', () => {
  it('flattens the guide from the entry\'s folder', () => {
    const guide = { sheet: '/g/guide.css', globals: ['/g/base.css'], redirect: (p: string) => p, pieces: [], reads: [] };
    const files = fs({ '/g/guide.css': '@import "./h1.css";', '/g/h1.css': 'h1 { background: url(./x.png); }' });
    const sheet = entryGuide(guide, '/app/src/index.fud', files);
    expect(sheet.spec).toBe('../../g/guide.css');
    expect(sheet.sheet.css).toContain('url(../../g/x.png)');
  });

  it('writes a sibling with ./ and a cousin with ../', () => {
    expect(specFrom('/a', '/a/b.css')).toBe('./b.css');
    expect(specFrom('/a/x', '/a/b.css')).toBe('../b.css');
  });
});

/**
 * The same workspace under a real absolute root: `resolve('/ws')`, which on Windows carries the
 * drive letter. Pieces are matched by folder, and the build compares the folders `path.resolve`
 * gives with the roots of the chain, so the two have to be spelled the same way.
 */
function rebased(): {
  readonly APP: string;
  readonly GUIDE: string;
  readonly ROUTE: string;
  readonly WORKSPACE: Readonly<Record<string, string>>;
  readonly fs: (files: Readonly<Record<string, string>>) => GuideFs & IconFs;
} {
  const base = resolve('/ws').replace(/\\/gu, '/');
  const at = (path: string): string => `${base}${path.slice('/ws'.length)}`;
  const plain = fs;
  return {
    APP: at(APP),
    GUIDE: at(GUIDE),
    ROUTE: at(ROUTE),
    WORKSPACE: Object.fromEntries(Object.entries(WORKSPACE).map(([k, v]) => [at(k), v])),
    fs: (files) => {
      const inner = plain(files);
      return { ...inner, readFile: (path) => files[path.replace(/\\/gu, '/')] };
    },
  };
}

describe('ProjectStyleChains with extracted pieces (SDD-89 §4.1)', () => {
  const { APP, GUIDE, ROUTE, WORKSPACE, fs } = rebased();
  /** The workspace with the app extracting `pieces` into `src/guide`. */
  const withPieces = (pieces: Readonly<Record<string, string>>, extra: Readonly<Record<string, string>> = {}): GuideFs & IconFs =>
    fs({
      ...WORKSPACE,
      [`${APP}/fudic.json`]: json({ kind: 'app', id: 'tienda', guide: { pieces: 'src/guide' } }),
      ...Object.fromEntries(Object.entries(pieces).map(([name, css]) => [`${APP}/src/guide/${name}`, css])),
      ...extra,
    });

  it('criterion 9: an extracted piece and tokens win; the rest still comes from the guide', () => {
    const chains = new ProjectStyleChains(
      APP,
      withPieces({ 'h1.css': 'h1 { color: red; }', 'tokens.css': ':root { --ink: #222; }' }),
    );
    expect(chains.diagnostics).toEqual([]);
    const choosable = chains.choosableFor(ROUTE);
    expect(choosable.get('h1')).toMatchObject({ file: `${APP}/src/guide/h1.css`, css: 'h1 { color: red; }' });
    expect(choosable.get('button')?.file).toBe(`${GUIDE}/button.css`);
    const [guide] = chains.guidesFor(ROUTE);
    expect(guide?.sheet.css).toContain('--ink: #222');
    expect(guide?.sheet.css).not.toContain('--ink: #111');
    expect(guide?.sheet.css).toContain('h1 { color: red; }');
  });

  it('criterion 10: the url() of an extracted piece resolves from its folder', () => {
    const chains = new ProjectStyleChains(
      APP,
      withPieces({ 'button.css': 'button { background: url(./icons/b.svg); }' }, { [`${APP}/src/guide/icons/b.svg`]: '<svg/>' }),
    );
    expect(chains.choosableFor(ROUTE).get('button')?.file).toBe(`${APP}/src/guide/button.css`);
    expect(chains.guidesFor(ROUTE)[0]?.sheet.css).toContain('url(../guide/icons/b.svg)');
  });

  it('criterion 11: an extracted base.css replaces the global sheet of the guide too', () => {
    const chains = new ProjectStyleChains(APP, withPieces({ 'base.css': '* { margin: 0; }' }));
    const base = chains.chainFor(`${APP}/src/components/x.fud`).find((s) => s.specifier === 'base');
    expect(base).toMatchObject({ file: `${APP}/src/guide/base.css`, css: '* { margin: 0; }' });
    expect(chains.guidesFor(ROUTE)[0]?.sheet.css).toContain('* { margin: 0; }');
    // Still a global, so still not a piece.
    expect(chains.piecesFor(ROUTE).map((p) => p.name)).toEqual(['h1', 'button']);
  });

  it('criterion 12: an extracted guide.css adds a new piece and keeps importing the rest from the guide', () => {
    const chains = new ProjectStyleChains(
      APP,
      withPieces({
        'guide.css': '@import "./tokens.css";\n@import "./base.css";\n@import "./h1.css";\n@import "./button.css";\n@import "./tag.css";',
        'tag.css': 'mark { padding: 0; }',
      }),
    );
    expect(chains.diagnostics).toEqual([]);
    expect(chains.piecesFor(ROUTE).map((p) => p.name)).toEqual(['h1', 'button', 'tag']);
    expect(chains.choosableFor(ROUTE).get('tag')?.file).toBe(`${APP}/src/guide/tag.css`);
    expect(chains.choosableFor(ROUTE).get('h1')?.file).toBe(`${GUIDE}/h1.css`);
  });

  it('criterion 12: removing an @import from an extracted guide.css removes the piece', () => {
    const chains = new ProjectStyleChains(APP, withPieces({ 'guide.css': '@import "./tokens.css";\n@import "./h1.css";' }));
    expect(chains.piecesFor(ROUTE).map((p) => p.name)).toEqual(['h1']);
  });

  it('criterion 13: a file of the folder that replaces nothing and nothing imports is FUD1590, said once', () => {
    const chains = new ProjectStyleChains(APP, withPieces({ 'h1.css': 'h1 {}', 'stray.css': 'p {}' }));
    chains.guidesFor(ROUTE);
    chains.piecesFor(`${APP}/src/components/x.fud`);
    const stray = chains.diagnostics.filter((d) => d.code === 'FUD1590');
    expect(stray).toHaveLength(1);
    expect(stray[0]).toMatchObject({ severity: 'warning', file: 'src/guide/stray.css' });
    expect(stray[0]!.message).toContain('"src/guide"');
  });

  it('criterion 13: a pieces folder that is not there is FUD0740 on the project', () => {
    const chains = new ProjectStyleChains(
      APP,
      fs({ ...WORKSPACE, [`${APP}/fudic.json`]: json({ kind: 'app', id: 'tienda', guide: { pieces: 'src/guide' } }) }),
    );
    expect(chains.own(APP).errors.map((d) => [d.code, d.file])).toEqual([['FUD0740', 'fudic.json']]);
    // The guide still arrives untouched.
    expect(chains.choosableFor(ROUTE).get('h1')?.file).toBe(`${GUIDE}/h1.css`);
  });

  it('criterion 14: the piece of the app wins over its library, and two sibling libraries are FUD1592', () => {
    const LIB_A = `${APP}/node_modules/@acme/a`;
    const LIB_B = `${APP}/node_modules/@acme/b`;
    const lib = (root: string, name: string): Record<string, string> => ({
      [`${root}/package.json`]: json({ name, dependencies: { '@acme/guide': '*' } }),
      [`${root}/fudic.json`]: json({ kind: 'lib', guide: { pieces: 'src/guide' } }),
      [`${root}/src/guide/h1.css`]: `h1 { color: ${name}; }`,
    });
    const files = {
      ...WORKSPACE,
      ...lib(LIB_A, '@acme/a'),
      ...lib(LIB_B, '@acme/b'),
      [`${APP}/package.json`]: json({ name: '@acme/tienda', dependencies: { '@acme/a': '*', '@acme/b': '*' } }),
    };
    const siblings = new ProjectStyleChains(APP, fs(files));
    expect(siblings.choosableFor(ROUTE).get('h1')?.file).toBe(`${LIB_B}/src/guide/h1.css`);
    const clash = siblings.diagnostics.filter((d) => d.code === 'FUD1592');
    expect(clash).toHaveLength(1);
    expect(clash[0]).toMatchObject({ file: 'fudic.json' });

    const own = new ProjectStyleChains(
      APP,
      fs({
        ...files,
        [`${APP}/fudic.json`]: json({ kind: 'app', id: 'tienda', guide: { pieces: 'src/guide' } }),
        [`${APP}/src/guide/h1.css`]: 'h1 { color: app; }',
      }),
    );
    expect(own.choosableFor(ROUTE).get('h1')).toMatchObject({ file: `${APP}/src/guide/h1.css`, css: 'h1 { color: app; }' });
  });

  it('a component of a library receives the pieces of its library, not the app\'s; FUD1590 there names the package', () => {
    const LIB_A = `${APP}/node_modules/@acme/a`;
    const files = {
      ...WORKSPACE,
      [`${APP}/package.json`]: json({ name: '@acme/tienda', dependencies: { '@acme/a': '*' } }),
      [`${APP}/fudic.json`]: json({ kind: 'app', id: 'tienda', guide: { pieces: 'src/guide' } }),
      [`${APP}/src/guide/h1.css`]: 'h1 { color: app; }',
      [`${LIB_A}/package.json`]: json({ name: '@acme/a', dependencies: { '@acme/guide': '*' } }),
      [`${LIB_A}/fudic.json`]: json({ kind: 'lib', guide: { pieces: 'src/guide' } }),
      [`${LIB_A}/src/guide/button.css`]: 'button { color: a; }',
      [`${LIB_A}/src/guide/odd.css`]: 'p {}',
      [`${LIB_A}/src/x-a.fud`]: '',
    };
    const chains = new ProjectStyleChains(APP, fs(files));
    const inLib = chains.choosableFor(`${LIB_A}/src/x-a.fud`);
    expect(inLib.get('button')?.file).toBe(`${LIB_A}/src/guide/button.css`);
    expect(inLib.get('h1')?.file).toBe(`${GUIDE}/h1.css`);
    // The app's chain holds the library too: what both read is said once.
    chains.choosableFor(ROUTE);
    const stray = chains.diagnostics.filter((d) => d.code === 'FUD1590');
    expect(stray.map((d) => d.file)).toEqual(['@acme/a/src/guide/odd.css']);
  });

  it('a library with no name is named by its folder', () => {
    const LIB_A = `${APP}/node_modules/@acme/a`;
    const chains = new ProjectStyleChains(
      APP,
      fs({
        ...WORKSPACE,
        [`${APP}/package.json`]: json({ name: '@acme/tienda', dependencies: { '@acme/a': '*' } }),
        [`${LIB_A}/package.json`]: json({ dependencies: { '@acme/guide': '*' } }),
        [`${LIB_A}/fudic.json`]: json({ kind: 'lib', guide: { pieces: 'src/guide' } }),
        [`${LIB_A}/src/guide/odd.css`]: 'p {}',
      }),
    );
    chains.choosableFor(ROUTE);
    expect(chains.diagnostics.filter((d) => d.code === 'FUD1590').map((d) => d.file)).toEqual([`${LIB_A}/src/guide/odd.css`]);
  });

  it('an extracted base.css that cannot be read keeps the guide\'s text', () => {
    const files = {
      ...WORKSPACE,
      [`${APP}/fudic.json`]: json({ kind: 'app', id: 'tienda', guide: { pieces: 'src/guide' } }),
      [`${APP}/src/guide/base.css`]: '* { margin: 0; }',
    };
    const io = fs(files);
    const chains = new ProjectStyleChains(APP, {
      ...io,
      readFile: (path) => (path.replace(/\\/gu, '/').endsWith('/src/guide/base.css') ? undefined : io.readFile(path)),
    });
    const base = chains.chainFor(`${APP}/src/components/x.fud`).find((s) => s.specifier === 'base');
    expect(base).toMatchObject({ file: `${APP}/src/guide/base.css`, css: '* { box-sizing: border-box; }' });
  });
});

describe('ProjectStyleChains and the icons', () => {
  const SVG = '<svg viewBox="0 0 24 24"/>';
  const LIB_A = `${APP}/node_modules/@acme/a`;
  const files = {
    ...WORKSPACE,
    [`${APP}/package.json`]: json({ name: '@acme/tienda', dependencies: { '@acme/a': '*', '@acme/guide': '*' } }),
    [`${APP}/fudic.json`]: json({ kind: 'app', id: 'tienda', styles: { panel: 'panel.css' }, guide: { pieces: 'src/guide' } }),
    [`${APP}/panel.css`]: '.panel { mask: var(--guide-icon-close); }',
    [`${APP}/src/guide/icons/logo.svg`]: SVG,
    [`${LIB_A}/package.json`]: json({ name: '@acme/a', dependencies: { '@acme/guide': '*' } }),
    [`${LIB_A}/fudic.json`]: json({ kind: 'lib' }),
    [`${GUIDE}/icons/close.svg`]: SVG,
  };

  it('a file has those of its own package: a library does not see the app\'s', () => {
    const chains = new ProjectStyleChains(APP, fs(files));
    expect([...chains.iconsFor(ROUTE).keys()]).toEqual(['close', 'logo']);
    expect([...chains.iconsFor(`${LIB_A}/src/x-a.fud`).keys()]).toEqual(['close']);
    expect(chains.diagnostics).toEqual([]);
  });

  it('a sheet a library outside the app extracted is named by its path, and one that is not there reads nothing', () => {
    // Linked into the app as pnpm does: its real folder is beside the app.
    const real = '/ws/libs/a';
    const io = fs({
      ...files,
      [`${real}/package.json`]: json({ name: '@acme/a', dependencies: { '@acme/guide': '*' } }),
      [`${real}/fudic.json`]: json({ kind: 'lib', guide: { pieces: 'src/guide' } }),
      [`${real}/src/guide/h1.css`]: 'h1 { mask: var(--guide-icon-lost); }',
      [`${GUIDE}/guide.css`]: `${WORKSPACE[`${GUIDE}/guide.css`]}\n@import "./gone.css";`,
    });
    const chains = new ProjectStyleChains(APP, { ...io, realPath: (path) => path.replace(LIB_A, real) });
    chains.chainOfPackage(APP);
    expect(chains.diagnostics.filter((d) => d.code === 'FUD1642').map((d) => d.file)).toEqual([`${real}/src/guide/h1.css`]);
  });

  it('a sheet that reads one there is not is FUD1642 in its file, in the app and in the guide', () => {
    const chains = new ProjectStyleChains(
      APP,
      fs({
        ...files,
        [`${APP}/panel.css`]: '.panel { mask: var(--guide-icon-nope); }',
        [`${GUIDE}/button.css`]: 'button { mask: var(--guide-icon-gone); }',
        [`${APP}/src/guide/h1.css`]: 'h1 { mask: var(--guide-icon-lost); }',
        [`${APP}/src/guide/icons/bad.svg`]: '<svg/>',
      }),
    );
    chains.chainOfPackage(APP);
    expect(chains.diagnostics.map((d) => [d.code, d.file]).sort()).toEqual([
      ['FUD1641', 'src/guide/icons/bad.svg'],
      ['FUD1642', '@acme/guide/button.css'],
      ['FUD1642', 'panel.css'],
      ['FUD1642', 'src/guide/h1.css'],
    ]);
  });
});
