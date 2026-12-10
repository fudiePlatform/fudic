/**
 * SDD-27 §5.4: the manifest carries names, not URLs, and this is the one place that turns
 * one into the other. What these tests pin is the arithmetic — the same arithmetic the
 * build uses to NAME the files, which is why `safeName` lives next to it.
 */

import { describe, it, expect } from 'vitest';
import { createUrlResolver, hydrateNameOf, DATA_PREFIX, LINK_DIR, CLIENT_DIR } from '../src/urls.js';
import { safeName, type RouteRecord } from '../src/manifest.js';

const BUILD = '605477d3';

const record = (over: Partial<RouteRecord> = {}): RouteRecord => ({
  pattern: '/blog/:slug',
  mode: 'sw',
  deps: ['app-badge', 'site-nav'],
  ...over,
});

describe('safeName', () => {
  it('turns a pattern into a filesystem-safe base name', () => {
    expect(safeName('/blog/:slug')).toBe('blog-slug');
    expect(safeName('/about')).toBe('about');
    expect(safeName('/blog')).toBe('blog');
  });

  it('names the root `index`, because the empty string is not a file name', () => {
    expect(safeName('/')).toBe('index');
    expect(safeName('')).toBe('index');
    expect(safeName('///')).toBe('index');
  });
});

describe('createUrlResolver', () => {
  const urls = createUrlResolver('/', BUILD);

  it('derives the render chunk from the pattern and the build id', () => {
    expect(urls.renderUrl(record())).toBe(`/${LINK_DIR}/blog-slug-${BUILD}.js`);
    expect(urls.renderUrl(record({ pattern: '/' }))).toBe(`/${LINK_DIR}/index-${BUILD}.js`);
  });

  it('returns null for a route the Service Worker cannot render', () => {
    // No `deps` is not "no components": it is "only the server serves this one". An
    // enumerated `ssg` route is exactly that, and its mode is NOT `ssr`.
    const enumerated: RouteRecord = { pattern: '/blog/:slug', mode: 'ssg' };
    expect(urls.renderUrl(enumerated)).toBeNull();
  });

  it('distinguishes an empty dependency list from an absent one', () => {
    expect(urls.renderUrl(record({ deps: [] }))).toBe(`/${LINK_DIR}/blog-slug-${BUILD}.js`);
  });

  it('derives a component render chunk and its hydration chunk from the same name', () => {
    expect(urls.depUrl('app-badge')).toBe(`/${LINK_DIR}/app-badge-${BUILD}.js`);
    expect(urls.hydrateUrl('app-badge')).toBe(`/${CLIENT_DIR}/app-badge-${BUILD}.js`);
  });

  it('derives the data endpoint with its `:param` placeholders intact', () => {
    // Unfilled on purpose: whoever holds the match fills them with `fillParams`.
    // The prefix is `@fudic/conventions`' since SDD-56 §4.1, leading slash included.
    expect(DATA_PREFIX).toBe('/_fudic/data');
    expect(urls.dataUrl('/blog/:slug')).toBe('/_fudic/data/blog/:slug');
    expect(urls.dataUrl('/')).toBe('/_fudic/data/');
  });

  it('applies a non-root base without doubling the slash', () => {
    const scoped = createUrlResolver('/app/', BUILD);
    expect(scoped.renderUrl(record())).toBe(`/app/${LINK_DIR}/blog-slug-${BUILD}.js`);
    expect(scoped.depUrl('site-nav')).toBe(`/app/${LINK_DIR}/site-nav-${BUILD}.js`);
    expect(scoped.hydrateUrl('site-nav')).toBe(`/app/${CLIENT_DIR}/site-nav-${BUILD}.js`);
    expect(scoped.dataUrl('/blog')).toBe('/app/_fudic/data/blog');
  });

  it('places a file the build named itself, base applied and slash collapsed', () => {
    // The exception that proves the rule (SDD-17 §4.7): the code shared between hydration
    // chunks keeps a CONTENT HASH, so its name is a fact of the build, not arithmetic.
    expect(urls.assetUrl('assets/element-DUSE73WP.js')).toBe('/assets/element-DUSE73WP.js');
    expect(createUrlResolver('/app/', BUILD).assetUrl('assets/element-DUSE73WP.js')).toBe(
      '/app/assets/element-DUSE73WP.js',
    );
  });

  it('moves every URL when the build id moves', () => {
    const next = createUrlResolver('/', 'deadbeef');
    expect(next.depUrl('app-badge')).toBe(`/${LINK_DIR}/app-badge-deadbeef.js`);
    expect(next.hydrateUrl('app-badge')).toBe(`/${CLIENT_DIR}/app-badge-deadbeef.js`);
  });
});

describe('hydrateNameOf (BUG-53 §4.3)', () => {
  const urls = createUrlResolver('/admin/', BUILD);
  const at = 'https://app.test/admin/usuarios';

  it('reads the name back out of a hydration chunk URL, whatever its spelling', () => {
    expect(hydrateNameOf(urls, `/admin/assets/h/en/app-cart-${BUILD}.js`, at)).toBe('en/app-cart');
    expect(hydrateNameOf(urls, `https://app.test/admin/assets/h/app-cart-${BUILD}.js`, at)).toBe(
      'app-cart',
    );
  });

  it('names nothing for a URL that is not a hydration chunk of this build', () => {
    expect(hydrateNameOf(urls, '/admin/assets/h/app-cart-other.js', at)).toBeUndefined();
    expect(hydrateNameOf(urls, '/assets/h/app-cart-605477d3.js', at)).toBeUndefined();
    // The two ends with nothing between them: no name at all.
    expect(hydrateNameOf(urls, `/admin/assets/h/-${BUILD}.js`, at)).toBeUndefined();
  });
});

/** SDD-93 §3.2: a tag a library published is found in the library's folder, by its prefix. */
describe('the libraries of an app', () => {
  const UI = '/_fudic/0.0.0-3f2a91c0/ui/';
  const urls = createUrlResolver('/admin/', BUILD, { ui: UI });
  const at = 'https://app.test/admin/usuarios';

  it('a library tag hydrates and renders from its folder, and the app’s own tags do not', () => {
    expect(urls.libs).toEqual({ ui: UI });
    expect(urls.hydrateUrl('ui-theme')).toBe(`${UI}h/ui-theme.js`);
    expect(urls.depUrl('ui-theme')).toBe(`${UI}r/ui-theme.js`);
    // A locale's directory is passed by to find the prefix, and kept in the file's path.
    expect(urls.hydrateUrl('en/ui-theme')).toBe(`${UI}h/en/ui-theme.js`);
    expect(urls.depUrl('en/ui-theme')).toBe(`${UI}r/en/ui-theme.js`);
    // The app's tags, a prefix no library has, and a name with no prefix: the app's own.
    expect(urls.hydrateUrl('app-cart')).toBe(`/admin/${CLIENT_DIR}/app-cart-${BUILD}.js`);
    expect(urls.depUrl('home')).toBe(`/admin/${LINK_DIR}/home-${BUILD}.js`);
  });

  it('a dependency named by its URL is already whole', () => {
    expect(urls.depUrl(`${UI}r/c/shared-x.js`)).toBe(`${UI}r/c/shared-x.js`);
  });

  it('reads the name back out of a library chunk URL, and of the app’s own', () => {
    expect(hydrateNameOf(urls, `${UI}h/ui-theme.js`, at)).toBe('ui-theme');
    expect(hydrateNameOf(urls, `https://app.test${UI}h/en/ui-theme.js`, at)).toBe('en/ui-theme');
    expect(hydrateNameOf(urls, `/admin/assets/h/app-cart-${BUILD}.js`, at)).toBe('app-cart');
    // A render chunk, a shared chunk elsewhere, another version: not a hydration chunk.
    expect(hydrateNameOf(urls, `${UI}r/ui-theme.js`, at)).toBeUndefined();
    expect(hydrateNameOf(urls, '/_fudic/0.0.0-00000000/ui/h/ui-theme.js', at)).toBeUndefined();
  });

  it('with no libraries the table is empty', () => {
    expect(createUrlResolver('/', BUILD).libs).toEqual({});
  });
});
