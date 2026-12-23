/** SDD-92 §4.2, criterion 15: the files of a unit, where a host serves them, each with its kind. */

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assetLayout, type BuiltApp } from '../src/index.js';
import { app, tempDir, unit, write, type AppOver } from './helpers.js';

/** An app whose `dist` holds `files`, at `base`. */
function built(id: string, base: string, files: Readonly<Record<string, string>>, over: AppOver = {}): BuiltApp {
  const root = tempDir(`layout-${id}`);
  write(join(root, 'dist'), files);
  return app({ id, root, base, dist: join(root, 'dist'), ...over });
}

const shape = (laid: ReturnType<typeof assetLayout>) => laid.map((f) => [f.path, f.kind, f.app.id, f.page ?? null]);

describe('assetLayout', () => {
  it('criterion 15: each dist under its base, the runtime fused at the root, every file with its kind', () => {
    const site = built(
      'site',
      '/',
      {
        'index.html': '<p>home</p>',
        'about/index.html': '<p>about</p>',
        'cuenta/index.html': '<p>nonce</p>',
        'assets/app-1a2b.js': '',
        'fudic-routes.json': '{}',
        'fudic-sw.js': '',
        'logo.svg': '',
        '_fudic/0.0.1-aaaa/runtime.js': 'site',
        'notes.html': '<p>not a page of the build</p>',
      },
      {
        pages: [
          { path: '/', static: true, link: [] },
          { path: '/about', static: true, link: [] },
          { path: '/cuenta', static: false, link: [] },
        ],
        ownFiles: { manifest: '/fudic-routes.json', worker: '/fudic-sw.js' },
      },
    );
    const admin = built(
      'admin',
      '/admin/',
      {
        'index.html': '<p>admin</p>',
        'fudic-routes.json': '{}',
        '_fudic/0.0.1-aaaa/runtime.js': 'admin',
        '_fudic/0.0.1-bbbb/runtime.js': 'admin',
      },
      { pages: [{ path: '/', static: true, link: [] }] },
    );
    const laid = assetLayout(unit([site, admin]));
    expect(shape(laid)).toEqual([
      ['/_fudic/0.0.1-aaaa/runtime.js', 'immutable', 'site', null],
      ['/_fudic/0.0.1-bbbb/runtime.js', 'immutable', 'admin', null],
      ['/about/index.html', 'page', 'site', '/about'],
      ['/admin/fudic-routes.json', 'own', 'admin', null],
      ['/admin/index.html', 'page', 'admin', '/admin/'],
      ['/assets/app-1a2b.js', 'immutable', 'site', null],
      ['/cuenta/index.html', 'dynamic-page', 'site', '/cuenta'],
      ['/fudic-routes.json', 'own', 'site', null],
      ['/fudic-sw.js', 'own', 'site', null],
      ['/index.html', 'page', 'site', '/'],
      ['/logo.svg', 'other', 'site', null],
      ['/notes.html', 'other', 'site', null],
    ]);
    // A runtime file two apps carry is laid once, from the first.
    expect(laid[0]!.from).toBe(join(site.dist, '_fudic', '0.0.1-aaaa', 'runtime.js'));
    expect(laid.find((f) => f.path === '/admin/index.html')!.from).toBe(join(admin.dist, 'index.html'));
  });

  it('criterion 15: in a workspace with two groups, each carries the runtime of both', () => {
    const tienda = built('tienda', '/', { 'index.html': '', '_fudic/0.0.1-t/r.js': '' }, { pages: [{ path: '/', static: true, link: [] }] });
    const admin = built('admin', '/admin/', { 'index.html': '', '_fudic/0.0.1-a/r.js': '' }, { pages: [{ path: '/', static: true, link: [] }] });
    const both = [tienda, admin];
    for (const own of both) {
      const paths = assetLayout(unit([own], both)).map((f) => f.path);
      expect(paths).toContain('/_fudic/0.0.1-t/r.js');
      expect(paths).toContain('/_fudic/0.0.1-a/r.js');
      // Only its own dist.
      expect(paths.filter((p) => p.endsWith('index.html'))).toEqual([`${own.base}index.html`]);
    }
  });

  it('an app that was never built lays nothing', () => {
    expect(assetLayout(unit([app({ dist: join(tempDir('empty'), 'dist') })]))).toEqual([]);
  });
});
