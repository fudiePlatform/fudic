/**
 * The catalogue of `/_guide`: which components it finds, what each page mounts, and the markup of a
 * contract. On files in memory, except the pages, which are written to a folder.
 */

import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LibraryFs } from '@fudic/resolve';
import {
  catalogMarkup,
  catalogOf,
  categoryName,
  categoryOf,
  componentPage,
  contractMarkup,
  docMarkup,
  writeCatalogPages,
} from '../src/catalog.js';

const fsOf = (files: Readonly<Record<string, string>>): LibraryFs => ({
  readFile: (path) => files[path],
  realPath: (path) => path,
  fudFiles: (root) => Object.keys(files).filter((path) => path.startsWith(root.replace(/\\/gu, '/')) && path.endsWith('.fud')),
});

const component = (tag: string, props = '', body = '<slot></slot>'): string =>
  `${props === '' ? '' : `@code {\n  /** The ${tag}. */\n  const { a } = props<{ ${props} }>();\n}\n`}<${tag}>\n  <template shadowrootmode="open">${body}</template>\n</${tag}>\n`;

const find = (files: Readonly<Record<string, string>>) => catalogOf('/p', '/p/.fudic/guide/components', fsOf(files));

describe('categories', () => {
  it('is the folder between components/ and the component\'s own', () => {
    expect(categoryOf('/p/src/components/forms/x-a/x-a.fud')).toBe('forms');
    expect(categoryOf('C:\\p\\src\\components\\forms\\x-a\\x-a.fud')).toBe('forms');
    expect(categoryOf('/p/src/components/x-a/x-a.fud')).toBe('');
    expect(categoryOf('/p/src/other/deep/x-a.fud')).toBe('');
  });

  it('reads as a title', () => {
    expect(categoryName('data-display')).toBe('Data display');
    expect(categoryName('')).toBe('Components');
  });
});

describe('what a page mounts', () => {
  it('the example beside the component, and the example is no component of the list', () => {
    const example = component('x-a-example', '', '<x-a></x-a>');
    const [entry, ...rest] = find({
      '/p/src/components/x-a/x-a.fud': component('x-a'),
      '/p/src/components/x-a/x-a.example.fud': example,
    });
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({ tag: 'x-a', category: '', href: '../../../src/components/x-a/x-a.fud' });
    expect(entry!.live).toEqual({ kind: 'example', tag: 'x-a-example', href: '../../../src/components/x-a/x-a.example.fud', source: example });
    expect(componentPage(entry!, '../_layout.fud')).toContain('<x-a-example></x-a-example>');
  });

  it('an example that is no component is as if there were none', () => {
    const [entry] = find({ '/p/src/x-a.fud': component('x-a'), '/p/src/x-a.example.fud': '<p>x</p>' });
    expect(entry!.live).toEqual({ kind: 'bare' });
    expect(componentPage(entry!, 'l.fud')).toContain('<x-a>x-a</x-a>');
  });

  it('the base case of its fixture, when what it requires is plain values', () => {
    const [entry] = find({ '/p/src/x-a.fud': component('x-a', "a: 'b' | 2", 'x'), '/p/src/x-a.fixture.ts': "export default {\n  base: { a: 'b' },\n};\n" });
    expect(entry!.live).toEqual({ kind: 'base', fixture: '../../../src/x-a.fixture', props: ['a'] });
    const page = componentPage(entry!, 'l.fud');
    expect(page).toContain("import cases from '../../../src/x-a.fixture';");
    expect(page).toContain('const { a: aCase } = cases.base;');
    expect(page).toContain('<x-a .a=@aCase></x-a>');
  });

  it('nothing when it requires what a page cannot write, or has no base case: the page says what to do', () => {
    const [signal, bare] = find({
      '/p/src/x-b.fixture.ts': "export default {\n  minimal: { a: 'b' },\n};\n",
      '/p/src/x-a.fud': component('x-a', 'a: Signal<number>'),
      '/p/src/x-a.fixture.ts': 'export default {\n  base: { a: 1 },\n};\n',
      '/p/src/x-b.fud': component('x-b', 'a: string'),
    });
    expect(signal!.live).toEqual({ kind: 'none' });
    expect(bare!.live).toEqual({ kind: 'none' });
    expect(componentPage(bare!, 'l.fud')).toContain('<code>x-b.example.fud</code>');
  });

  it('nothing when it has no fixture', () => {
    expect(find({ '/p/src/x-a.fud': component('x-a', 'a: string') })[0]!.live).toEqual({ kind: 'none' });
  });

  it('skips what is no component, and what cannot be read', () => {
    const files = { '/p/src/page.fud': '<link rel="layout" href="./l.fud">\n<p>x</p>\n', '/p/src/x-a.fud': component('x-a') };
    const io = fsOf(files);
    const found = catalogOf('/p', '/p/g', { ...io, fudFiles: (root) => [...io.fudFiles(root), '/p/src/gone.fud'] });
    expect(found.map((entry) => entry.tag)).toEqual(['x-a']);
  });
});

describe('the components of a library', () => {
  const library = {
    '/p/package.json': JSON.stringify({ dependencies: { '@acme/ui': '1' } }),
    '/p/node_modules/@acme/ui/package.json': JSON.stringify({
      name: '@acme/ui',
      exports: { './forms/*.example.fud': './src/components/forms/*/*.example.fud', './forms/*.fud': './src/components/forms/*/*.fud' },
    }),
    '/p/node_modules/@acme/ui/fudic.json': JSON.stringify({ kind: 'lib' }),
    '/p/node_modules/@acme/ui/src/components/forms/ui-a/ui-a.fud': component('ui-a'),
    '/p/node_modules/@acme/ui/src/components/forms/ui-a/ui-a.example.fud':
      `<link rel="component" href="./ui-a.fud">\n<link rel="component" href="../../secret/ui-s.fud">\n${component('ui-a-example', '', '<ui-a></ui-a>')}`,
    '/p/node_modules/@acme/ui/src/components/secret/ui-s.fud': component('ui-s'),
  };

  it('are the ones it exports, linked by package, and so is the code to copy', () => {
    const found = find(library);
    expect(found.map((entry) => [entry.tag, entry.category, entry.href, entry.library])).toEqual([
      ['ui-a', 'forms', '@acme/ui/forms/ui-a.fud', '@acme/ui'],
    ]);
    const { live } = found[0]!;
    expect(live).toMatchObject({ kind: 'example', href: '@acme/ui/forms/ui-a.example.fud' });
    expect(live.kind === 'example' && live.source).toContain('href="@acme/ui/forms/ui-a.fud"');
    // What the package does not export has no other name than its path.
    expect(live.kind === 'example' && live.source).toContain('href="../../secret/ui-s.fud"');
    expect(componentPage(found[0]!, 'l.fud')).toContain('<p>Forms · @@acme/ui</p>');
  });

  it('gives way to the project\'s own of the same tag, and lists by category', () => {
    const found = find({ ...library, '/p/src/components/ui-a/ui-a.fud': component('ui-a'), '/p/src/components/data/x-b/x-b.fud': component('x-b', 'a?: string') });
    expect(found.map((entry) => [entry.tag, entry.library])).toEqual([['ui-a', undefined], ['x-b', undefined]]);
    const markup = catalogMarkup([...found, ...find(library)]);
    expect([...markup.matchAll(/<h3>(.*?)<\/h3>/gu)].map((m) => m[1])).toEqual(['Components', 'Data', 'Forms']);
    expect(markup).toContain('<a href="_guide/x-b"><code>x-b</code></a><span>The x-b.</span>');
    expect(markup).toContain('<span class="g-meta">@@acme/ui</span>');
  });
});

describe('the markup of a contract', () => {
  it('says everything a component declares, escaped', () => {
    const markup = contractMarkup({
      props: [
        { name: 'a', required: true, type: 'Signal<number>', doc: 'Write `a=@x`,\nor not.' },
        { name: 'b', required: false, default: "'x'" },
        { name: 'c', required: false },
      ],
      events: [{ name: 'done', detail: 'string', doc: 'When it ends.' }, { name: 'gone' }],
      slots: ['icon'],
      defaultSlot: true,
      parts: ['box'],
      partsDynamic: true,
      tokens: ['--t'],
    });
    expect([...markup.matchAll(/<h2 id="(.*?)">/gu)].map((m) => m[1])).toEqual(['props', 'events', 'slots', 'parts', 'tokens']);
    expect(markup).toContain('<td role="cell"><code>Signal&lt;number&gt;</code></td><td role="cell">Required</td><td role="cell">Write <code>a=@@x</code>, or not.</td>');
    expect(markup).toContain(`<th role="rowheader" scope="row"><code>b</code></th><td role="cell"></td><td role="cell"><span class="contract-default"><code>'x'</code></span></td><td role="cell"></td>`);
    expect(markup).toContain('<th role="rowheader" scope="row"><code>gone</code></th><td role="cell"></td><td role="cell"></td>');
    expect(markup).toContain('<table role="table" aria-label="Props">');
    expect(markup).not.toContain('tabindex');
    expect(markup).toContain('<li>The content between its tags</li><li><code>icon</code></li>');
    expect(markup).toContain('<li><code>box</code></li><li>And parts computed at run time</li>');
  });

  it('says nothing of what is not there', () => {
    expect(contractMarkup({ props: [], events: [], slots: [], defaultSlot: false, parts: [], partsDynamic: false, tokens: [] })).toBe('');
  });

  it('keeps the paragraphs of a doc', () => {
    expect(docMarkup('One\nline.\n\nTwo.')).toBe('<p>One line.</p>\n<p>Two.</p>');
  });
});

describe('the pages on disk', () => {
  it('are written once, and the page of a component that is gone is removed', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'fudic-catalog-')), 'components');
    const both = find({ '/p/src/x-a.fud': component('x-a'), '/p/src/x-b.fud': component('x-b') });
    const paths = writeCatalogPages(both, dir, '../_layout.fud');
    expect([...paths.keys()]).toEqual(['x-a', 'x-b']);
    writeFileSync(join(dir, 'notes.txt'), 'not a page');
    const first = statSync(paths.get('x-a')!).mtimeMs;
    writeCatalogPages(both.slice(0, 1), dir, '../_layout.fud');
    expect(statSync(paths.get('x-a')!).mtimeMs).toBe(first);
    expect(existsSync(paths.get('x-b')!)).toBe(false);
    expect(existsSync(join(dir, 'notes.txt'))).toBe(true);
    writeFileSync(paths.get('x-a')!, 'edited');
    writeCatalogPages(both.slice(0, 1), dir, '../_layout.fud');
    expect(readFileSync(paths.get('x-a')!, 'utf8')).toContain('<h1>x-a</h1>');
  });
});
