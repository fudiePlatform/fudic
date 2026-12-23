/** SDD-94 §3.6: a group prepared for the folder, its options, its function, and its own limit. */

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { assetLayout, headerPlan, headersAt, type BuiltApp } from '@fudic/deploy';
import { entryOf, functionModule, serverEntries } from '../src/function-module.js';
import { optionsOf, SCHEMA, TARGET } from '../src/options.js';
import { placeOf, preparedDir, prepareUnit, RUNTIME, servedAt, servedFiles } from '../src/prepare.js';
import { builtApp, fakeIo, tempDir, unitOf, withServer, write } from './helpers.js';

/** An app of `root` whose build left a page painted at build, one with its nonce, and files. */
function built(root: string, over: Partial<BuiltApp> = {}, options?: Readonly<Record<string, unknown>>): BuiltApp {
  write(join(root, 'dist'), {
    'index.html': '<p>home</p>',
    'cuenta/index.html': '<p>nonce</p>',
    'assets/app-1a2b.js': 'export {};',
    'fudic-routes.json': '{}',
    'logo.svg': '<svg/>',
  });
  return builtApp(
    root,
    {
      pages: [
        { path: '/', static: true, link: 0 },
        { path: '/cuenta', static: false, link: 0 },
      ],
      links: [[]],
      pageHeaders: { 'X-Frame-Options': 'DENY' },
      ...over,
    },
    options,
  );
}

describe('the options', () => {
  it('to is required and a string; maxFiles an integer of at least 1; nothing else', () => {
    expect(TARGET).toBe('fudic-connector-folder');
    expect(SCHEMA).toEqual({
      type: 'object',
      additionalProperties: false,
      required: ['to'],
      properties: { to: { type: 'string' }, maxFiles: { type: 'integer', minimum: 1 } },
    });
  });

  it('to, resolved from the first app; maxFiles only when it is a number', () => {
    const root = resolve('/apps/demo');
    expect(optionsOf(unitOf([builtApp(root, {}, { to: '../published', maxFiles: 3 })]))).toEqual({ to: resolve('/apps/published'), maxFiles: 3 });
    expect(optionsOf(unitOf([builtApp(root, {}, { to: 'out' })]))).toEqual({ to: join(root, 'out') });
  });

  it('an app without deploy options: to is what String makes of nothing, under the app', () => {
    const root = resolve('/apps/demo');
    const { deploy: _, ...bare } = builtApp(root);
    expect(optionsOf(unitOf([bare])).to).toBe(join(root, 'undefined'));
  });
});

describe('function.mjs', () => {
  it('entryOf: exports as a string, as import, as default; undefined without the package, the subpath or an entry', () => {
    const root = tempDir('entry');
    write(root, {
      'node_modules/str/package.json': JSON.stringify({ exports: { '.': './s.js' } }),
      'node_modules/imp/package.json': JSON.stringify({ exports: { '.': { import: './i.js', default: './d.js' } } }),
      'node_modules/def/package.json': JSON.stringify({ exports: { '.': { default: './d.js' } } }),
      'node_modules/none/package.json': JSON.stringify({ exports: { '.': { require: './r.cjs' } } }),
      'node_modules/bare/package.json': JSON.stringify({ main: './m.js' }),
    });
    expect(entryOf(root, 'str')).toBe(join(root, 'node_modules', 'str', 's.js'));
    expect(entryOf(root, 'imp')).toBe(join(root, 'node_modules', 'imp', 'i.js'));
    expect(entryOf(root, 'def')).toBe(join(root, 'node_modules', 'def', 'd.js'));
    expect(entryOf(root, 'str', './node')).toBeUndefined();
    expect(entryOf(root, 'none')).toBeUndefined();
    expect(entryOf(root, 'bare')).toBeUndefined();
    expect(entryOf(root, 'missing')).toBeUndefined();
  });

  it('serverEntries: both entries of @fudic/server, or nothing when one is missing', () => {
    const root = tempDir('server');
    expect(serverEntries(root)).toBeUndefined();
    withServer(root);
    expect(serverEntries(root)).toEqual({
      server: join(root, 'node_modules', '@fudic', 'server', 'dist', 'index.js'),
      node: join(root, 'node_modules', '@fudic', 'server', 'dist', 'node', 'index.js'),
    });
    const half = tempDir('half');
    write(half, { 'node_modules/@fudic/server/package.json': JSON.stringify({ exports: { '.': './i.js' } }) });
    expect(serverEntries(half)).toBeUndefined();
  });

  it('imports by file URL, mounts the longest base first, and a disk spool only for an app that receives files', () => {
    const site = builtApp(resolve('/apps/site'), { id: 'site', base: '/' });
    const admin = builtApp(resolve('/apps/admin'), { id: 'admin', base: '/admin/', uploads: true });
    const text = functionModule(unitOf([site, admin], 'tienda'), { server: resolve('/s/index.js'), node: resolve('/s/node.js') });
    expect(text).toContain('the server of group "tienda"');
    expect(text).toContain(`import { createServer } from ${JSON.stringify(pathToFileURL(resolve('/s/index.js')).href)};`);
    expect(text).toContain(`import { diskSpool, sendResponse, staticPages, toRequest } from ${JSON.stringify(pathToFileURL(resolve('/s/node.js')).href)};`);
    expect(text).toContain(`import * as app0 from ${JSON.stringify(pathToFileURL(site.server).href)};`);
    expect(text).toContain(`import * as app1 from ${JSON.stringify(pathToFileURL(admin.server).href)};`);
    const adminAt = text.indexOf('{ base: "/admin/"');
    const siteAt = text.indexOf('{ base: "/"');
    expect(adminAt).toBeGreaterThan(0);
    expect(adminAt).toBeLessThan(siteAt);
    expect(text).toContain('{ ...app1.config, ...options, spool: diskSpool }');
    expect(text).toContain('{ ...app0.config, ...options }');
    expect(text).toContain('export { sendResponse, toRequest };');
  });
});

describe('where each file goes', () => {
  it('a page with its nonce under pages/, the rest under public/; a page asked at its path', () => {
    const app = builtApp(resolve('/a'));
    expect(placeOf({ from: '', path: '/cuenta/index.html', kind: 'dynamic-page', app, page: '/cuenta' })).toBe(join('pages', 'cuenta', 'index.html'));
    expect(placeOf({ from: '', path: '/logo.svg', kind: 'other', app })).toBe(join('public', 'logo.svg'));
    expect(servedAt({ from: '', path: '/about/index.html', kind: 'page', app, page: '/about' })).toBe('/about');
    expect(servedAt({ from: '', path: '/logo.svg', kind: 'other', app })).toBe('/logo.svg');
    expect(preparedDir(unitOf([app], 'tienda'))).toBe(join(resolve('/a'), '.fudic', 'folder', 'tienda'));
  });

  it('files.json: every file but the pages with a nonce, by the URL it is asked at, with its headers', () => {
    const unit = unitOf([built(tempDir('served'))]);
    const plan = headerPlan(unit);
    const served = servedFiles(assetLayout(unit), plan);
    expect(Object.keys(served).sort()).toEqual(['/', '/assets/app-1a2b.js', '/fudic-routes.json', '/logo.svg']);
    expect(served['/']).toEqual({ file: 'public/index.html', headers: headersAt(plan, '/') });
    expect(served['/assets/app-1a2b.js']!.file).toBe('public/assets/app-1a2b.js');
  });
});

describe('prepareUnit', () => {
  it('without @fudic/server in the project: FUD1622 with the command that adds it, nothing prepared', async () => {
    const root = tempDir('no-server');
    const { io, logged } = fakeIo(root);
    const prepared = await prepareUnit(unitOf([built(root)]), io);
    expect(prepared.dir).toBe('');
    expect(prepared.diagnostics.map((d) => [d.code, d.message])).toEqual([
      ['FUD1622', expect.stringContaining('the project needs @fudic/server: pnpm add -D @fudic/server')],
    ]);
    expect(logged).toEqual([]);
  });

  it('public/, pages/, files.json, function.mjs and serve.mjs in .fudic/folder/<group>, and a line that counts them', async () => {
    const root = tempDir('prepare');
    withServer(root);
    const unit = unitOf([built(root)]);
    const { io, logged } = fakeIo(root);
    const prepared = await prepareUnit(unit, io);
    expect(prepared).toMatchObject({ unit, dir: join(root, '.fudic', 'folder', 'demo'), diagnostics: [] });
    const at = (path: string): string => join(prepared.dir, path);
    expect(readFileSync(at('public/index.html'), 'utf8')).toBe('<p>home</p>');
    expect(readFileSync(at('pages/cuenta/index.html'), 'utf8')).toBe('<p>nonce</p>');
    expect(existsSync(at('public/cuenta/index.html'))).toBe(false);
    expect(Object.keys(JSON.parse(readFileSync(at('files.json'), 'utf8')) as object)).toHaveLength(4);
    expect(readFileSync(at('function.mjs'), 'utf8')).toBe(functionModule(unit, serverEntries(root)!));
    expect(readFileSync(at('serve.mjs'), 'utf8')).toBe(readFileSync(join(RUNTIME, 'serve.mjs'), 'utf8'));
    expect(logged).toEqual(['  5 files, 1 of them for the function']);
  });

  it('prepared again, what was there before goes', async () => {
    const root = tempDir('again');
    withServer(root);
    const { io } = fakeIo(root);
    const first = await prepareUnit(unitOf([built(root)]), io);
    write(first.dir, { 'stale.txt': 'old' });
    await prepareUnit(unitOf([built(root)]), io);
    expect(existsSync(join(first.dir, 'stale.txt'))).toBe(false);
  });

  it('maxFiles: over it, FUD1622 with the group, its files and the limit; at it, nothing', async () => {
    const root = tempDir('max');
    withServer(root);
    const { io } = fakeIo(root);
    const over = await prepareUnit(unitOf([built(root, {}, { to: 'out', maxFiles: 4 })]), io);
    expect(over.diagnostics.map((d) => [d.code, d.message])).toEqual([['FUD1622', expect.stringContaining('group "demo" has 5 files, and maxFiles is 4')]]);
    const at = await prepareUnit(unitOf([built(root, {}, { to: 'out', maxFiles: 5 })]), io);
    expect(at.diagnostics).toEqual([]);
  });

  it('what the header plan finds wrong, said too', async () => {
    const root = tempDir('plan');
    withServer(root);
    const { io } = fakeIo(root);
    // A header the pages and the files give different values for the same path.
    const unit = unitOf([
      built(root, {
        pageHeaders: { 'X-A': '1' },
        assetsHeaders: [{ pattern: '/**', headers: { 'X-A': '2' } }],
      }),
    ]);
    const prepared = await prepareUnit(unit, io);
    expect(prepared.diagnostics).toEqual(headerPlan(unit).diagnostics);
    expect(prepared.diagnostics.length).toBeGreaterThan(0);
  });
});
