/**
 * The icons of the guide in the check, over a project on disk: the type `Icon`, the two errors of a
 * `.fud`, and what a new file changes with the checker alive.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createProjectChecker, IconRegistry, iconFsOf, iconPropsOf, iconTypeOf, nodeFileSystem, toPosix } from '../src/index.js';

const SVG = '<svg viewBox="0 0 24 24"><path d="M1 1"/></svg>';
const TSCONFIG = JSON.stringify({
  compilerOptions: { target: 'ES2024', module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, types: [] },
  include: ['**/*.ts', '**/*.fud'],
});
const ICON = `@code {
  const { name } = props<{
    /** The icon to draw. */
    name?: Icon;
  }>();
}

<x-icon>
  <template shadowrootmode="open"><i>@name</i></template>
</x-icon>
`;
const box = (markup: string, code = '', css = ''): string => `<link rel="component" href="./x-icon.fud">
${code === '' ? '' : `@code {\n  ${code}\n}\n`}
<head>
  <style>${css}</style>
</head>
<x-box>
  <template shadowrootmode="open">${markup}</template>
</x-box>
`;

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function write(root: string, files: Readonly<Record<string, string>>): void {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
}

function project(files: Readonly<Record<string, string>>): string {
  const root = toPosix(nodeFileSystem().realPath(toPosix(mkdtempSync(join(tmpdir(), 'fudic-check-icons-')))));
  roots.push(root);
  write(root, {
    'tsconfig.json': TSCONFIG,
    'package.json': '{ "name": "app" }',
    'fudic.json': '{ "guide": { "pieces": "src/guide" } }',
    'src/guide/icons/close.svg': SVG,
    'src/guide/icons/arrow-up.svg': SVG,
    'src/x-icon.fud': ICON,
    ...files,
  });
  return root;
}

const said = (root: string, checker = createProjectChecker({ root })): string[] =>
  checker.check().problems.filter((p) => p.severity === 'error').map((p) => {
    const text = nodeFileSystem().readFile(p.file)!;
    return `${p.code} ${text.slice(p.span.start, p.span.end)}`;
  });

describe('the type Icon', () => {
  it('is the names of the project: one of them is right and any other is a type error', () => {
    const root = project({ 'src/x-box.fud': box('<x-icon .name="arrow-up"></x-icon><x-icon .name="nope"></x-icon>') });
    const found = said(root);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^TS2322 /u);
  });

  it('follows the folder with the checker alive', () => {
    const root = project({ 'src/x-box.fud': box('<x-icon .name="logo"></x-icon>') });
    const checker = createProjectChecker({ root });
    expect(said(root, checker)).toHaveLength(1);
    write(root, { 'src/guide/icons/logo.svg': SVG });
    checker.invalidate(`${root}/src/guide/icons/logo.svg`);
    expect(said(root, checker)).toEqual([]);
  });

  it('chooses from a constant object, and the names of the object are checked', () => {
    const code = (ko: string): string =>
      `const ICONS: Record<string, Icon> = { ok: "close", ko: "${ko}" };\n  const { state } = props<{ state: "ok" | "ko" }>();`;
    expect(said(project({ 'src/x-box.fud': box('<x-icon .name=@ICONS[state]></x-icon>', code('arrow-up')) }))).toEqual([]);
    expect(said(project({ 'src/x-box.fud': box('<x-icon .name=@ICONS[state]></x-icon>', code('nope')) }))).not.toEqual([]);
  });

  it('takes a name in either branch of a condition', () => {
    const root = project({
      'src/x-box.fud': box('<x-icon .name=@(open ? "close" : "arrow-up")></x-icon>', 'const { open } = props<{ open: boolean }>();'),
    });
    expect(said(root)).toEqual([]);
  });

  it('is never with no icon', () => {
    expect(iconTypeOf([])).toContain('type Icon = never;');
    expect(iconTypeOf(['a', 'b-c'])).toContain('type Icon = "a" | "b-c";');
  });
});

describe('the errors of the icons', () => {
  it('a value that cannot be read, and an icon the CSS reads and is not there', () => {
    const root = project({
      'src/x-box.fud': box('<x-icon .name=@list[0]></x-icon>', 'const { list } = props<{ list: readonly Icon[] }>();', 'i { mask: var(--guide-icon-nope) }'),
    });
    expect(said(root).sort()).toEqual(['FUD1640 list[0]', 'FUD1642 nope']);
  });

  it('a component nobody links, or that is not there, says nothing about its props', () => {
    const root = project({ 'src/x-box.fud': box('<x-icon .name="close"></x-icon><x-other .name=@(1)></x-other>').replace('./x-icon', './x-gone') });
    expect(said(root).filter((s) => s.startsWith('FUD164'))).toEqual([]);
  });
});

describe('the props of a component of the document', () => {
  it('are none when nothing can say where it is, or read it', () => {
    const at = (index: object): readonly string[] =>
      iconPropsOf({ path: '/a.fud', registry: { component: () => './b.fud' } } as never, index as never)('x-b');
    expect(at({})).toEqual([]);
    expect(at({ serverPath: () => '/b.fud' })).toEqual([]);
    expect(at({ serverPath: () => '/b.fud', read: () => ICON })).toEqual(['name']);
    const unlinked = iconPropsOf({ path: '/a.fud', registry: { component: () => undefined } } as never, {} as never);
    expect(unlinked('x-b')).toEqual([]);
  });
});

describe('the icons of each package', () => {
  it('are read once, until a file that can change them does', () => {
    let reads = 0;
    const fs = nodeFileSystem();
    const root = project({});
    const icons = new IconRegistry(
      iconFsOf({ readFile: (p) => fs.readFile(p), realPath: (p) => p, readDirectory: (d) => (reads++, fs.readDirectory!(d)) }),
    );
    expect(icons.namesFor(`${root}/src/x-icon.fud`)).toEqual(['arrow-up', 'close']);
    icons.namesFor(`${root}/src/x-box.fud`);
    const { revision } = icons;
    icons.invalidate(`${root}/src/x-icon.fud`);
    expect(icons.revision).toBe(revision);
    icons.namesFor(`${root}/src/x-box.fud`);
    expect(reads).toBe(1);
    icons.invalidate(`${root}/src/guide/icons/close.svg`);
    expect(icons.revision).not.toBe(revision);
    icons.namesFor(`${root}/src/x-box.fud`);
    expect(reads).toBe(2);
  });

  it('a file outside every package has those of the nearest project, or nothing to say', () => {
    const files: Record<string, string> = { '/p/fudic.json': '{ "guide": { "pieces": "g" } }' };
    const icons = new IconRegistry(iconFsOf({ readFile: (p) => files[p], realPath: (p) => p }));
    expect(icons.namesFor('/p/a.fud')).toBeUndefined();
    expect(icons.namesFor('/p/a.fud', '/p')).toEqual([]);
  });
});
