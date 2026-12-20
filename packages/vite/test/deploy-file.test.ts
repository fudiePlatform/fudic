/** SDD-92 §3.2: `deploy.json` from what the build knows, and the path of a written page. */

import { describe, expect, it } from 'vitest';
import type { ManifestHeaders } from '@fudic/transport';
import { builtApp, pagePathOf, type BuiltAppInput } from '../src/deploy-file.js';

const HEADERS: ManifestHeaders = {
  page: { 'Content-Security-Policy': "script-src 'self' 'nonce-{nonce}'; frame-ancestors 'none'", 'Referrer-Policy': 'no-referrer' },
  sw: { 'Content-Security-Policy': "script-src 'self'" },
  assets: [{ pattern: '/assets/**', headers: { 'Cache-Control': 'immutable' } }],
};

const input = (over: Partial<BuiltAppInput> = {}): BuiltAppInput => ({
  id: 'tienda',
  root: 'C:\\apps\\tienda',
  base: '/tienda/',
  dist: 'C:\\apps\\tienda\\dist',
  server: 'C:\\apps\\tienda\\.fudic\\edge\\server.mjs',
  runtimePrefix: '/_fudic/',
  pages: [],
  headers: HEADERS,
  ownFiles: { manifest: '/fudic-routes.json' },
  uploads: { files: false, limits: [] },
  sourcemap: false,
  ...over,
});

const MIB = 1024 * 1024;

describe('builtApp', () => {
  it('posix paths, the header part of page.headers, assets.headers, and no sw.headers without a worker', () => {
    expect(builtApp(input())).toEqual({
      id: 'tienda',
      root: 'C:/apps/tienda',
      base: '/tienda/',
      dist: 'C:/apps/tienda/dist',
      server: 'C:/apps/tienda/.fudic/edge/server.mjs',
      runtimePrefix: '/_fudic/',
      pages: [],
      links: [],
      pageHeaders: { 'Content-Security-Policy': "frame-ancestors 'none'", 'Referrer-Policy': 'no-referrer' },
      assetsHeaders: HEADERS.assets,
      ownFiles: { manifest: '/fudic-routes.json' },
      uploads: false,
      maxUpload: 0,
      sourcemap: false,
    });
  });

  it('finding 154: sourcemap, whether build.sourcemap is on', () => {
    expect(builtApp(input({ sourcemap: true })).sourcemap).toBe(true);
  });

  it('sw.headers when the app has a Service Worker', () => {
    expect(builtApp(input({ ownFiles: { manifest: '/fudic-routes.json', worker: '/fudic-sw.js' } })).swHeaders).toEqual(HEADERS.sw);
  });

  it('the deploy of fudic.json, when it has one', () => {
    const deploy = { target: 'cloudflare', group: 'tienda', options: { limits: { body: '200mb' } } };
    expect(builtApp(input({ deploy })).deploy).toEqual(deploy);
    expect(builtApp(input())).not.toHaveProperty('deploy');
  });

  it('the pages sorted by path, each naming its list of Link values, which the app holds once', () => {
    const page = (path: string, link: readonly string[] = []) => ({ path, static: true, link });
    const pages = [page('/b'), page('/'), page('/a', ['</x.css>']), { path: '/a', static: false, link: [] }];
    const app = builtApp(input({ pages }));
    // Numbered in the order the sorted pages first name them.
    expect(app.links).toEqual([[], ['</x.css>']]);
    expect(app.pages).toEqual([
      { path: '/', static: true, link: 0 },
      { path: '/a', static: true, link: 1 },
      { path: '/a', static: false, link: 0 },
      { path: '/b', static: true, link: 0 },
    ]);
  });

  it('with files and no max-size: the server’s own 10 MiB, or what serve.uploads says', () => {
    const uploads = { files: true, limits: [] };
    expect(builtApp(input({ uploads }))).toMatchObject({ uploads: true, maxUpload: 10 * MIB, maxUploadField: 'serve.uploads.maxFileSize' });
    expect(builtApp(input({ uploads, maxFileSize: 50 * MIB }))).toMatchObject({ maxUpload: 50 * MIB, maxUploadField: 'serve.uploads.maxFileSize' });
  });

  it('the largest of serve.uploads and every max-size, with where it is written', () => {
    const uploads = {
      files: true,
      limits: [
        { field: 'routes/a send.small', bytes: 1 * MIB },
        { field: 'routes/a send.big', bytes: 300 * MIB },
        { field: 'routes/b put.mid', bytes: 20 * MIB },
      ],
    };
    expect(builtApp(input({ uploads }))).toMatchObject({ maxUpload: 300 * MIB, maxUploadField: 'routes/a send.big' });
    // A serve.uploads above every slot is the largest.
    expect(builtApp(input({ uploads, maxFileSize: 500 * MIB }))).toMatchObject({ maxUpload: 500 * MIB, maxUploadField: 'serve.uploads.maxFileSize' });
  });

  it('limits declared where no call carries a file count for nothing', () => {
    const app = builtApp(input({ uploads: { files: false, limits: [{ field: 'x f.g', bytes: MIB }] } }));
    expect(app.maxUpload).toBe(0);
    expect(app).not.toHaveProperty('maxUploadField');
  });
});

describe('pagePathOf', () => {
  it('the path a written page is asked at, without base', () => {
    expect(pagePathOf('index.html')).toBe('/');
    expect(pagePathOf('blog/hola/index.html')).toBe('/blog/hola');
    expect(pagePathOf('en/index.html')).toBe('/en');
  });
});
