/**
 * `chainGuide` — which file of the style guide a chain receives (SDD-89 §4.1, criteria 12–14).
 *
 * The chain is walked over a flat map: no disk, a path is its own real name. A folder is a
 * folder when some file lives directly in it, which is all `cssFiles` needs to answer.
 */

import { describe, it, expect } from 'vitest';
import { chainGuide, dependsOn, readPackagePieces, type GuideFs } from '../src/guide-pieces.js';
import { dependencyChain, type FudicPackage } from '../src/libraries.js';

type Files = Readonly<Record<string, string>>;

/** A `GuideFs` over a flat map of absolute POSIX paths. */
function memoryFs(files: Files): GuideFs {
  return {
    readFile: (path) => files[path],
    realPath: (path) => path,
    cssFiles: (dir) => {
      const inside = Object.keys(files).filter((p) => p.startsWith(`${dir}/`));
      if (inside.length === 0) return undefined;
      return inside
        .map((p) => p.slice(dir.length + 1))
        .filter((name) => !name.includes('/') && name.endsWith('.css'))
        .sort();
    },
  };
}

const json = (value: unknown): string => JSON.stringify(value);
const manifest = (name: string, deps: readonly string[] = []): string =>
  json({ name, version: '1.0.0', dependencies: Object.fromEntries(deps.map((d) => [d, '*'])) });

const GUIDE = '/ws/node_modules/@fudic/guide';
const APP = '/ws/apps/web';
const A = '/ws/node_modules/@s/a';
const B = '/ws/node_modules/@s/b';

/** `@fudic/guide` with its sheet and a few pieces. */
const guide: Files = {
  [`${GUIDE}/package.json`]: manifest('@fudic/guide'),
  [`${GUIDE}/fudic.json`]: json({ kind: 'lib', globalStyles: { base: 'base.css' }, guide: { sheet: 'guide.css' } }),
  [`${GUIDE}/guide.css`]: '@import "./tokens.css";\n@import "./input.css";\n@import "./button.css";\n',
  [`${GUIDE}/tokens.css`]: ':root{}',
  [`${GUIDE}/base.css`]: '*{}',
  [`${GUIDE}/input.css`]: 'input{}',
  [`${GUIDE}/button.css`]: 'button{}',
  [`${GUIDE}/select.css`]: 'select{background:url(./icons/arrow.svg)}',
  [`${GUIDE}/icons/arrow.svg`]: '<svg/>',
};

/** A library at `root` that depends on `deps` and extracts `pieces` into `src/guide`. */
function lib(root: string, name: string, deps: readonly string[], pieces?: Files): Files {
  const out: Record<string, string> = {
    [`${root}/package.json`]: manifest(name, deps),
    [`${root}/fudic.json`]: json({ kind: 'lib', ...(pieces === undefined ? {} : { guide: { pieces: 'src/guide' } }) }),
  };
  for (const [file, text] of Object.entries(pieces ?? {})) out[`${root}/src/guide/${file}`] = text;
  return out;
}

/** The app at `APP` that depends on `deps` and extracts `pieces`. */
function app(deps: readonly string[], pieces?: Files): Files {
  const out: Record<string, string> = {
    [`${APP}/package.json`]: manifest('@s/web', deps),
    [`${APP}/fudic.json`]: json({ id: 'web', ...(pieces === undefined ? {} : { guide: { pieces: 'src/guide' } }) }),
  };
  for (const [file, text] of Object.entries(pieces ?? {})) out[`${APP}/src/guide/${file}`] = text;
  return out;
}

function guideOf(files: Files) {
  const io = memoryFs(files);
  return { io, result: chainGuide(dependencyChain(APP, io), io, `${APP}/fudic.json`) };
}

describe('chainGuide', () => {
  it('is undefined when no package of the chain declares guide.sheet', () => {
    expect(guideOf(app([])).result).toBeUndefined();
  });

  it('without pieces, every file is the base guide\'s', () => {
    const g = guideOf({ ...guide, ...app(['@fudic/guide']) }).result!;
    expect(g.base.name).toBe('@fudic/guide');
    expect(g.baseDir).toBe(GUIDE);
    expect(g.sheet).toBe(`${GUIDE}/guide.css`);
    expect(g.extracted.size).toBe(0);
    expect(g.extras).toEqual([]);
    expect(g.diagnostics).toEqual([]);
    expect(g.fileFor('input.css')).toEqual({ path: `${GUIDE}/input.css`, from: g.base, extracted: false });
    expect(g.fileFor('nope.css')).toBeUndefined();
  });

  it('criterion 14: the app wins over the library, the library over the guide', () => {
    const files = {
      ...guide,
      ...lib(A, '@s/a', ['@fudic/guide'], { 'input.css': 'input{a}', 'tokens.css': ':root{a}' }),
      ...app(['@s/a'], { 'input.css': 'input{app}' }),
    };
    const g = guideOf(files).result!;
    expect(g.diagnostics).toEqual([]);
    expect(g.fileFor('input.css')).toMatchObject({ path: `${APP}/src/guide/input.css`, extracted: true });
    expect(g.fileFor('input.css')!.from.root).toBe(APP);
    expect(g.fileFor('tokens.css')).toMatchObject({ path: `${A}/src/guide/tokens.css`, extracted: true });
    expect(g.fileFor('tokens.css')!.from.name).toBe('@s/a');
    expect(g.fileFor('button.css')).toMatchObject({ path: `${GUIDE}/button.css`, extracted: false });
    expect(g.sheet).toBe(`${GUIDE}/guide.css`);
  });

  it('criterion 14: two sibling libraries extracting the same file are FUD1592; the later one wins', () => {
    const files = {
      ...guide,
      ...lib(A, '@s/a', ['@fudic/guide'], { 'input.css': 'input{a}' }),
      ...lib(B, '@s/b', ['@fudic/guide'], { 'input.css': 'input{b}' }),
      ...app(['@s/a', '@s/b']),
    };
    const g = guideOf(files).result!;
    expect(g.diagnostics).toHaveLength(1);
    expect(g.diagnostics[0]).toMatchObject({ code: 'FUD1592', severity: 'error', file: `${APP}/fudic.json` });
    expect(g.diagnostics[0]!.message).toContain('"@s/a" and "@s/b" both extract input.css');
    expect(g.fileFor('input.css')!.path).toBe(`${B}/src/guide/input.css`);
  });

  it('a package with no name is named by its folder in FUD1592', () => {
    const files: Files = {
      ...guide,
      ...lib(A, '@s/a', ['@fudic/guide'], { 'input.css': 'input{a}' }),
      ...lib(B, '@s/b', ['@fudic/guide'], { 'input.css': 'input{b}' }),
      ...app(['@s/a', '@s/b']),
    };
    // A nameless package cannot be reached by name: put one in the chain by hand.
    const io = memoryFs(files);
    const chain = dependencyChain(APP, io).filter((p) => p.root !== B);
    const nameless: FudicPackage = { name: '', root: B, config: { ...chain[1]!.config, guide: { pieces: 'src/guide' } } };
    const g = chainGuide([...chain.slice(0, -1), nameless, chain.at(-1)!], io, 'fudic.json')!;
    expect(g.diagnostics[0]!.message).toContain(`"${B}" wins for now`);
  });

  it('criterion 12: an extracted guide.css is the sheet, and a new piece in the folder is an extra', () => {
    const files = {
      ...guide,
      ...app(['@fudic/guide'], { 'guide.css': '@import "./input.css";\n@import "./tag.css";\n', 'tag.css': 'tag-x{}' }),
    };
    const g = guideOf(files).result!;
    expect(g.sheet).toBe(`${APP}/src/guide/guide.css`);
    expect(g.extras.map((f) => f.path)).toEqual([`${APP}/src/guide/tag.css`]);
    expect(g.fileFor('tag.css')).toMatchObject({ path: `${APP}/src/guide/tag.css`, extracted: true });
  });

  it('criterion 13: a stray file is an extra for the host to judge', () => {
    const g = guideOf({ ...guide, ...app(['@fudic/guide'], { 'stray.css': 'p{}' }) }).result!;
    expect(g.extras.map((f) => f.path)).toEqual([`${APP}/src/guide/stray.css`]);
    expect(g.diagnostics).toEqual([]);
  });

  it('criterion 13: a missing pieces folder does not stop the chain', () => {
    const files = { ...guide, ...app(['@fudic/guide']) };
    files[`${APP}/fudic.json`] = json({ id: 'web', guide: { pieces: 'src/guide' } });
    const g = guideOf(files).result!;
    expect(g.extracted.size).toBe(0);
    expect(g.fileFor('input.css')!.extracted).toBe(false);
  });

  it('redirect sends a sheet of the guide or of a pieces folder to the file that wins', () => {
    const files = {
      ...guide,
      ...lib(A, '@s/a', ['@fudic/guide'], { 'tokens.css': ':root{a}' }),
      ...app(['@s/a'], { 'input.css': 'input{app}', 'guide.css': '@import "./button.css";' }),
    };
    const g = guideOf(files).result!;
    // A file of the base guide that someone extracted goes to the extracted one.
    expect(g.redirect(`${GUIDE}/input.css`)).toBe(`${APP}/src/guide/input.css`);
    expect(g.redirect(`${GUIDE}/tokens.css`)).toBe(`${A}/src/guide/tokens.css`);
    // An import an extracted file makes of a file nobody extracted goes back to the base guide.
    expect(g.redirect(`${APP}/src/guide/button.css`)).toBe(`${GUIDE}/button.css`);
    expect(g.redirect(`${A}/src/guide/input.css`)).toBe(`${APP}/src/guide/input.css`);
    // Windows separators are read as POSIX.
    expect(g.redirect(`${GUIDE.replace(/\//gu, '\\')}\\input.css`)).toBe(`${APP}/src/guide/input.css`);
    // Anything else is itself: not CSS, a subfolder, another folder.
    expect(g.redirect(`${GUIDE}/icons/arrow.svg`)).toBe(`${GUIDE}/icons/arrow.svg`);
    expect(g.redirect(`${APP}/src/guide/icons/x.css`)).toBe(`${APP}/src/guide/icons/x.css`);
    expect(g.redirect('/ws/apps/web/src/app.css')).toBe('/ws/apps/web/src/app.css');
  });

  it('a base guide whose folder lists nothing still answers', () => {
    const io: GuideFs = { ...memoryFs({ ...guide, ...app(['@fudic/guide']) }), cssFiles: () => undefined };
    const g = chainGuide(dependencyChain(APP, io), io, 'fudic.json')!;
    expect(g.fileFor('input.css')).toBeUndefined();
    expect(g.extras).toEqual([]);
  });
});

describe('readPackagePieces', () => {
  const pkg = (guideField: unknown): FudicPackage => ({
    name: '@s/web',
    root: APP,
    config: { ...(guideField === undefined ? {} : { guide: guideField }) } as FudicPackage['config'],
  });

  it('is undefined for a package that declares no pieces', () => {
    expect(readPackagePieces(pkg(undefined), memoryFs({}))).toBeUndefined();
    expect(readPackagePieces(pkg({ sheet: 'guide.css' }), memoryFs({}))).toBeUndefined();
  });

  it('reads the folder\'s css files', () => {
    const io = memoryFs(app([], { 'input.css': '', 'tokens.css': '' }));
    expect(readPackagePieces(pkg({ pieces: 'src/guide' }), io)).toEqual({
      package: pkg({ pieces: 'src/guide' }),
      dir: `${APP}/src/guide`,
      files: ['input.css', 'tokens.css'],
    });
  });

  it('criterion 13: a folder that is not there is FUD0740 over fudic.json', () => {
    const d = readPackagePieces(pkg({ pieces: 'src/guide' }), memoryFs({}));
    expect(d).toMatchObject({ code: 'FUD0740', file: 'fudic.json' });
  });
});

describe('dependsOn', () => {
  const files = {
    ...guide,
    ...lib(A, '@s/a', ['@fudic/guide']),
    ...lib(B, '@s/b', ['@fudic/guide']),
    ...app(['@s/a', '@s/b']),
  };
  const io = memoryFs(files);
  const chain = dependencyChain(APP, io);
  const byRoot = (root: string): FudicPackage => chain.find((p) => p.root === root)!;

  it('the app depends on its libraries and, through them, on the guide', () => {
    expect(dependsOn(byRoot(APP), byRoot(A), io)).toBe(true);
    expect(dependsOn(byRoot(APP), byRoot(GUIDE), io)).toBe(true);
    expect(dependsOn(byRoot(A), byRoot(GUIDE), io)).toBe(true);
  });

  it('siblings do not depend on each other, nor the guide on the app, nor a package on itself', () => {
    expect(dependsOn(byRoot(A), byRoot(B), io)).toBe(false);
    expect(dependsOn(byRoot(GUIDE), byRoot(APP), io)).toBe(false);
    expect(dependsOn(byRoot(A), byRoot(A), io)).toBe(false);
  });
});
