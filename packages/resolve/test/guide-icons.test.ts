/** `chainIcons` — which icons a package receives, and what a file of `icons/` has to be. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chainIcons, dependencyChain, iconsDirOf, nodeGuideFs, type IconFs } from '../src/index.js';
import { readIcon } from '../src/svg-icon.js';

type Files = Readonly<Record<string, string>>;

function memoryFs(files: Files): IconFs {
  return {
    readFile: (path) => files[path],
    realPath: (path) => path,
    svgFiles: (dir) =>
      Object.keys(files)
        .filter((p) => p.startsWith(`${dir}/`) && p.endsWith('.svg'))
        .map((p) => p.slice(dir.length + 1))
        .sort(),
  };
}

const svg = (d: string): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const GUIDE = '/ws/node_modules/@fudic/guide';
const APP = '/ws/app';

function pkg(root: string, name: string, deps: readonly string[], config: object, files: Files = {}): Files {
  return {
    [`${root}/package.json`]: JSON.stringify({ name, dependencies: Object.fromEntries(deps.map((d) => [d, '*'])) }),
    [`${root}/fudic.json`]: JSON.stringify(config),
    ...Object.fromEntries(Object.entries(files).map(([file, text]) => [`${root}/${file}`, text])),
  };
}

const guide = pkg(GUIDE, '@fudic/guide', [], { kind: 'lib', guide: { sheet: 'guide.css' } }, {
  'icons/arrow.svg': svg('arrow'),
  'icons/close.svg': svg('close'),
});
const lib = (name: string, deps: readonly string[], files: Files): Files =>
  pkg(`/ws/node_modules/${name}`, name, deps, { kind: 'lib', guide: { pieces: 'src/guide' } }, files);
const app = (deps: readonly string[], files: Files = {}, config: object = { guide: { pieces: 'src/guide' } }): Files =>
  pkg(APP, 'app', deps, config, files);

function iconsOf(...sets: readonly Files[]) {
  const io = memoryFs(Object.assign({}, ...sets) as Files);
  return chainIcons(dependencyChain(APP, io), io, 'fudic.json');
}

describe('the icons of a chain', () => {
  it('are the guide’s, in alphabetical order, each with the file it comes from', () => {
    const { icons, diagnostics } = iconsOf(guide, app(['@fudic/guide'], {}, {}));
    expect([...icons.keys()]).toEqual(['arrow', 'close']);
    expect(icons.get('close')).toMatchObject({ name: 'close', path: `${GUIDE}/icons/close.svg` });
    expect(icons.get('close')!.from.name).toBe('@fudic/guide');
    expect(diagnostics).toEqual([]);
  });

  it('a file of the project replaces the guide’s of its name, and a new name is a new icon', () => {
    const { icons, diagnostics } = iconsOf(
      guide,
      app(['@fudic/guide'], { 'src/guide/icons/close.svg': svg('mine'), 'src/guide/icons/logo.svg': svg('logo') }),
    );
    expect([...icons.keys()]).toEqual(['arrow', 'close', 'logo']);
    expect(icons.get('close')).toMatchObject({ path: `${APP}/src/guide/icons/close.svg` });
    expect(icons.get('close')!.value).toContain('mine');
    expect(diagnostics).toEqual([]);
  });

  it('the app wins over the library it uses, whatever order the walk met the guide in', () => {
    const { icons, diagnostics } = iconsOf(
      guide,
      lib('a', [], { 'src/guide/icons/close.svg': svg('a') }),
      app(['a', '@fudic/guide'], { 'src/guide/icons/arrow.svg': svg('app') }),
    );
    expect(icons.get('close')!.from.name).toBe('a');
    expect(icons.get('arrow')!.from.name).toBe('app');
    expect(diagnostics).toEqual([]);
  });

  it('two libraries that do not know each other with one icon are FUD1592, and the later one is used', () => {
    const { icons, diagnostics } = iconsOf(
      lib('a', [], { 'src/guide/icons/x.svg': svg('a') }),
      lib('b', [], { 'src/guide/icons/x.svg': svg('b') }),
      app(['a', 'b'], {}, {}),
    );
    expect(icons.get('x')!.from.name).toBe('b');
    expect(diagnostics.map((d) => [d.code, d.file])).toEqual([['FUD1592', 'fudic.json']]);
    expect(diagnostics[0]!.message).toContain('icons/x.svg');
  });

  it('a file that is no icon is FUD1641 where it is, and does not hide the one it would replace', () => {
    const { icons, diagnostics } = iconsOf(
      guide,
      lib('a', ['@fudic/guide'], { 'src/guide/icons/Big Logo.svg': svg('x') }),
      app(['a'], { 'src/guide/icons/close.svg': '<svg><path/></svg>', 'src/guide/icons/gone.svg': '' }),
    );
    expect(icons.get('close')!.path).toBe(`${GUIDE}/icons/close.svg`);
    expect(diagnostics.map((d) => [d.code, d.file])).toEqual([
      ['FUD1641', 'a/src/guide/icons/Big Logo.svg'],
      ['FUD1641', 'src/guide/icons/close.svg'],
      ['FUD1641', 'src/guide/icons/gone.svg'],
    ]);
  });

  it('a file that cannot be read is no icon, and a nameless package is named by its folder', () => {
    const files = lib('a', [], { 'src/guide/icons/x.svg': '' });
    const io = { ...memoryFs(files), readFile: (path: string) => (path.endsWith('.svg') ? undefined : files[path]) };
    const [found] = dependencyChain('/ws/node_modules/a', io);
    const other = { ...found!, name: '', root: '/elsewhere' };
    const { diagnostics } = chainIcons([found!, other], io, 'fudic.json');
    expect(diagnostics.map((d) => d.file)).toEqual(['a/src/guide/icons/x.svg']);
    expect(chainIcons([{ ...found!, name: '' }, other], io, 'fudic.json').diagnostics[0]!.file).toBe(
      '/ws/node_modules/a/src/guide/icons/x.svg',
    );
    expect(chainIcons([], io, 'fudic.json').icons.size).toBe(0);
  });

  it('are beside the sheet of a whole guide, and nowhere in a project with no guide', () => {
    const of = (config: object) => iconsDirOf({ name: '', root: '/p', config: config as never });
    expect(of({ guide: { sheet: 'src/guide/guide.css' } })).toBe('/p/src/guide/icons');
    expect(of({ guide: { pieces: 'src/guide' } })).toBe('/p/src/guide/icons');
    expect(of({ guide: {} })).toBeUndefined();
    expect(of({})).toBeUndefined();
  });

  it('on a disk: the files of the folder and not its subfolders; none without it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fudic-icons-'));
    try {
      mkdirSync(join(dir, 'sub.svg'));
      writeFileSync(join(dir, 'b.svg'), '');
      writeFileSync(join(dir, 'a.svg'), '');
      writeFileSync(join(dir, 'a.css'), '');
      expect(nodeGuideFs().svgFiles(dir)).toEqual(['a.svg', 'b.svg']);
      expect(nodeGuideFs().svgFiles(join(dir, 'nope'))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

describe('the text of an icon', () => {
  const drawn = (text: string): string => {
    const read = readIcon('x', text);
    if ('problem' in read) throw new Error(read.problem);
    return decodeURIComponent(/^url\("data:image\/svg\+xml,(.*)"\)$/u.exec(read.value)![1]!);
  };

  it('goes without what a browser does not draw', () => {
    expect(
      drawn(`<?xml version="1.0"?>
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x">
<!-- made by hand -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9">
  <metadata><a>b</a></metadata><metadata/>
  <path
    d="M1 1"/>
</svg>
`),
    ).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M1 1"/></svg>');
  });

  it('gets the namespace an image needs', () => {
    expect(drawn('<svg viewBox="0 0 9 9"/>')).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"/>');
  });

  it('holds nothing that ends the url, the string or a <style>, and keeps other alphabets', () => {
    const text = `<svg xmlns="http://www.w3.org/2000/svg" viewBox='0 0 9 9'><style>a{fill:url(#b)}</style><text>año 50%</text></svg>`;
    const read = readIcon('x', text);
    expect('value' in read && read.value.slice('url("'.length, -'")'.length)).toMatch(/^[^"'()<>#\\]+$/u);
    expect(drawn(text)).toBe(text);
  });

  const read = (text: string, name = 'x') => {
    const icon = readIcon(name, text);
    if ('problem' in icon) throw new Error(icon.problem);
    return icon;
  };

  it('is a <symbol> with what the root says to its shapes, and not what it says as a file', () => {
    expect(read('<svg xmlns="http://www.w3.org/2000/svg" id="l" width="9" height="9" viewBox="0 0 9 9" fill="none" stroke-width="2"><path d="M1 1"/></svg>').symbol).toBe(
      '<symbol id="x" viewBox="0 0 9 9" fill="none" stroke-width="2"><path d="M1 1"/></symbol>',
    );
    expect(read('<svg viewBox="0 0 9 9"/>').symbol).toBe('<symbol id="x" viewBox="0 0 9 9"></symbol>');
  });

  it('keeps its ids and its classes apart from the ones of the other icons', () => {
    const { symbol } = read(
      '<svg viewBox="0 0 9 9" class="r"><style>.a,.r #g{fill:url(#g);width:.5px}</style><linearGradient id="g"><stop stop-color="#abc"/></linearGradient>' +
        '<path class="a b" fill="url(#g)"/><use href="#g"/><use xlink:href="#out"/></svg>',
      'logo',
    );
    expect(symbol).toBe(
      '<symbol id="logo" viewBox="0 0 9 9" class="logo-r"><style>.logo-a,.logo-r #logo-g{fill:url(#logo-g);width:.5px}</style><linearGradient id="logo-g"><stop stop-color="#abc"/></linearGradient>' +
        '<path class="logo-a logo-b" fill="url(#logo-g)"/><use href="#logo-g"/><use xlink:href="#out"/></symbol>',
    );
  });

  it.each([
    ['<path d="M1 1"/>', 'text'],
    ['<path fill="currentColor"/>', 'text'],
    ['<g fill="none" stroke="currentColor"><path/><circle/></g>', 'text'],
    ['<path fill="red"/>', 'own'],
    ['<g fill="#fff"><path/></g>', 'own'],
    ['<g style="fill:#fff"><path/></g>', 'own'],
    ['<linearGradient id="a"><stop stop-color="red"/></linearGradient><path fill="url(#a)"/>', 'own'],
    ['<style>.a{fill:red}</style><path class="a"/>', 'own'],
    ['<style>.a{fill:currentColor}</style><path class="a"/>', 'text'],
    ['<image href="data:image/png;base64,x"/>', 'own'],
    ['<g fill="red"><path/></g><path/>', 'both'],
    ['<path fill="red" stroke="currentColor"/>', 'both'],
    ['<clipPath id="a"><rect fill="red"/></clipPath><path fill="none" stroke="currentColor" clip-path="url(#a)"/>', 'text'],
    ['<mask id="a"><rect fill="#fff"/></mask><path fill="red" mask="url(#a)"/>', 'own'],
    ['<path/></g></g><path fill="none"/>', 'text'],
  ])('%s takes its colours from: %s', (inside, colours) => {
    expect(read(`<svg viewBox="0 0 9 9">${inside}</svg>`).colours).toBe(colours);
  });

  it.each([
    ['Close', svg('x'), 'name'],
    ['a--b', svg('x'), 'name'],
    ['x', 'hello', 'svg'],
    ['x', '<svgx viewBox="0 0 1 1"></svgx>', 'svg'],
    ['x', '<svg viewBox="0 0 1 1"><path/>', 'svg'],
    ['x', '<svg width="24"><g data-viewBox="1"/></svg>', 'viewBox'],
  ])('%s, %s: %s', (name, text, problem) => {
    expect(readIcon(name, text)).toEqual({ problem });
  });
});
