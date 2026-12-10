/**
 * SDD-93 §3.1: the parts of a library's publication that need no build — what it publishes, its
 * names and its content address. The publication itself is `build-library-published.test.ts`.
 */

import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  browserModules,
  libraryTable,
  librarySources,
  nodeLibraryFs,
  printOf,
  renderKey,
  shortName,
  type PublishedLibrary,
} from '../src/library.js';
import { nodeIo } from '../src/io.js';

const posix = (path: string): string => path.replace(/\\/gu, '/');

/** A folder with `files` in it, forward slashes. */
function tree(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), 'fudic-lib-'));
  for (const [path, text] of Object.entries(files)) {
    const abs = join(root, path);
    mkdirSync(join(abs, '..'), { recursive: true });
    writeFileSync(abs, text);
  }
  return posix(root);
}

describe('browserModules', () => {
  it('a pattern expands to the scripts it reaches, keyed by subpath; types, tests and server code stay out', () => {
    const root = tree({
      'src/pipes/format.ts': '',
      'src/pipes/deep/date.mts': '',
      'src/pipes/format.d.ts': '',
      'src/pipes/format.test.ts': '',
      'src/pipes/server/db.ts': '',
      'src/pipes/readme.md': '',
      'node_modules/x/y.ts': '',
    });
    expect(browserModules(root, { './pipes/*': './src/pipes/*' }).map((m) => m.name)).toEqual([
      'm/pipes/deep/date',
      'm/pipes/format',
    ]);
    // With a tail after the star, only the files that end in it.
    expect(browserModules(root, { './pipes/*': './src/pipes/*.ts' }).map((m) => [m.name, m.path])).toEqual([
      ['m/pipes/format', `${root}/src/pipes/format.ts`],
    ]);
  });

  it('a single entry by condition, the browser first; a component, a fixture and a missing file are not modules', () => {
    const root = tree({ 'src/store.ts': '', 'src/plain.ts': '', 'src/browser.js': '', 'src/ui-card.fud': '' });
    expect(
      browserModules(root, {
        './store': { types: './src/store.d.ts', import: './src/store.ts' },
        './client': { browser: './src/browser.js', default: './src/store.ts' },
        './plain': { default: './src/plain.ts' },
        // The same file under a second subpath is one module, named by the first.
        './again': './src/store.ts',
        './ui-card.fud': './src/ui-card.fud',
        './fixtures/x': './src/store.ts',
        './gone': './src/gone.ts',
        './nothing': { types: './src/store.d.ts' },
        './nested': { node: { import: './src/store.ts' } },
        './null': null,
        '.': './src/store.ts',
      }).map((m) => m.name),
    ).toEqual(['m/client', 'm/plain', 'm/store']);
  });

  it('a package with no exports, or exports as a string, publishes no module', () => {
    expect(browserModules('/nowhere', undefined)).toEqual([]);
    expect(browserModules('/nowhere', './index.js')).toEqual([]);
    expect(browserModules('/nowhere', { './x/*': './missing/*' })).toEqual([]);
  });
});

describe('names', () => {
  it('shortName drops the scope, as the framework pieces do', () => {
    expect(shortName('@web/ui')).toBe('ui');
    expect(shortName('ui')).toBe('ui');
  });

  it('renderKey is the path and the locale it is for', () => {
    expect(renderKey('/l/ui-a.fud')).toBe('/l/ui-a.fud#');
    expect(renderKey('/l/ui-a.fud?locale=en')).toBe('/l/ui-a.fud#en');
    expect(renderKey('/l/ui-a.fud?client')).toBe('/l/ui-a.fud#');
  });
});

describe('printOf', () => {
  it('8 hex, by content and in path order: the same files are the same print', () => {
    const one = printOf(new Map([['h/a.js', 'A'], ['h/b.js', 'B']]));
    expect(one).toMatch(/^[0-9a-f]{8}$/u);
    expect(printOf(new Map([['h/b.js', 'B'], ['h/a.js', 'A']]))).toBe(one);
    expect(printOf(new Map([['h/a.js', 'A'], ['h/b.js', 'C']]))).not.toBe(one);
    // A name is part of the content: the same bytes under another path are another library.
    expect(printOf(new Map([['h/a.js', 'A'], ['h/c.js', 'B']]))).not.toBe(one);
  });
});

describe('libraryTable', () => {
  const lib = (dir: string, prefixes: readonly string[]): PublishedLibrary =>
    ({ dir, prefixes }) as unknown as PublishedLibrary;
  const libs = [lib('/_fudic/1.0.0-aaaaaaaa/ui/', ['ui']), lib('/_fudic/0.0.0-bbbbbbbb/kit/', ['kit', 'kx'])];

  it('every prefix of every library, with no tags named', () => {
    expect(libraryTable(libs)).toEqual({
      ui: '/_fudic/1.0.0-aaaaaaaa/ui/',
      kit: '/_fudic/0.0.0-bbbbbbbb/kit/',
      kx: '/_fudic/0.0.0-bbbbbbbb/kit/',
    });
  });

  it('only the libraries the tags use, a locale’s directory passed by', () => {
    expect(libraryTable(libs, ['en/ui-theme', 'app-cart'])).toEqual({ ui: '/_fudic/1.0.0-aaaaaaaa/ui/' });
    expect(libraryTable(libs, [])).toEqual({});
  });
});

describe('librarySources', () => {
  const manifest = (value: unknown): string => JSON.stringify(value);

  it('the libraries of the chain with what they publish; one with nothing to publish is left out', () => {
    const ws = tree({
      'libs/ui/package.json': manifest({ name: '@acme/ui', version: '2.1.0', exports: { './pipes/*': './src/pipes/*.ts' } }),
      'libs/ui/fudic.json': manifest({ kind: 'lib', prefix: 'ui' }),
      'libs/ui/src/ui-card.fud': '<ui-card><template shadowrootmode="open"><p>c</p></template></ui-card>\n',
      'libs/ui/src/pipes/fmt.ts': 'export const f = 1;\n',
      'libs/empty/package.json': manifest({ name: '@acme/empty' }),
      'libs/empty/fudic.json': manifest({ kind: 'lib', prefix: 'em' }),
      'libs/bare/package.json': manifest({ name: 'bare' }),
      'libs/bare/fudic.json': manifest({ kind: 'lib', prefix: 'bare' }),
      'libs/bare/bare-x.fud': '<bare-x><template shadowrootmode="open"><p>x</p></template></bare-x>\n',
      'apps/shop/package.json': manifest({
        name: '@acme/shop',
        dependencies: { '@acme/ui': '*', '@acme/empty': '*', bare: '*' },
      }),
      'apps/shop/fudic.json': manifest({ kind: 'app', id: 'shop' }),
    });
    mkdirSync(join(ws, 'node_modules', '@acme'), { recursive: true });
    symlinkSync(join(ws, 'libs', 'ui'), join(ws, 'node_modules', '@acme', 'ui'), 'junction');
    symlinkSync(join(ws, 'libs', 'empty'), join(ws, 'node_modules', '@acme', 'empty'), 'junction');
    symlinkSync(join(ws, 'libs', 'bare'), join(ws, 'node_modules', 'bare'), 'junction');

    const sources = librarySources(`${ws}/apps/shop`, nodeLibraryFs(), nodeIo());
    const byName = new Map(sources.map((s) => [s.name, s]));
    expect([...byName.keys()].toSorted()).toEqual(['@acme/ui', 'bare']);
    const ui = byName.get('@acme/ui')!;
    expect(ui.short).toBe('ui');
    expect(ui.version).toBe('2.1.0');
    expect(ui.components.map((c) => [c.tag, c.owns])).toEqual([['ui-card', false]]);
    expect(ui.modules.map((m) => m.name)).toEqual(['m/pipes/fmt']);
    // No version in its manifest: `0.0.0`, the print tells the contents apart.
    expect(byName.get('bare')!.version).toBe('0.0.0');
    expect(byName.get('bare')!.short).toBe('bare');
  });
});

describe('nodeLibraryFs', () => {
  it('reads what exists, answers nothing for what does not, and lists .fud files outside builds', () => {
    const root = tree({
      'a.fud': '',
      'src/b.fud': '',
      'src/c.ts': '',
      'dist/d.fud': '',
      'node_modules/e.fud': '',
      '.fudic/f.fud': '',
    });
    const fs = nodeLibraryFs();
    expect(fs.readFile(`${root}/src/c.ts`)).toBe('');
    expect(fs.readFile(`${root}/missing.json`)).toBeUndefined();
    expect(fs.realPath(`${root}/missing`)).toBe(`${root}/missing`);
    expect(fs.realPath(root)).toMatch(/fudic-lib-/u);
    expect(fs.fudFiles(root).map((f) => f.slice(fs.realPath(root).length + 1)).toSorted()).toEqual(['a.fud', 'src/b.fud']);
    expect(fs.fudFiles(`${root}/missing`)).toEqual([]);
  });
});
