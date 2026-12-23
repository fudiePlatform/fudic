/** SDD-92 §4.4, criterion 19: the headers of what a host serves as files, in no host's format. */

import { describe, expect, it } from 'vitest';
import { globMatches } from '@fudic/transport';
import { headerPlan, headersAt, type HeaderPlan, type LaidFile } from '../src/index.js';
import { app, unit } from './helpers.js';

/** What a host following the plan sends for `path`: per header, the first rule that matches and names it. */
function headersFor(plan: HeaderPlan, path: string): Record<string, string> {
  const out: Record<string, string> = {};
  const decided = new Set<string>();
  for (const rule of plan.rules) {
    if (!globMatches(rule.pattern, path)) continue;
    for (const [name, value] of Object.entries(rule.headers)) {
      if (decided.has(name.toLowerCase())) continue;
      decided.add(name.toLowerCase());
      if (value !== '') out[name] = value;
    }
  }
  return out;
}

const IMMUTABLE = { 'Cache-Control': 'public, max-age=31536000, immutable' };
const LINK_A = '</fudic-main-a.js>; rel=modulepreload';
const LINK_B = '</fudic-main-b.js>; rel=modulepreload';

const SITE = app({
  id: 'site',
  base: '/',
  pages: [
    { path: '/', static: true, link: [LINK_A] },
    { path: '/docs', static: true, link: [LINK_A] },
    { path: '/play', static: true, link: [LINK_B, '</x.css>; rel=preload; as=style'] },
    { path: '/bare', static: true, link: [] },
  ],
  pageHeaders: { 'Content-Security-Policy': "frame-ancestors 'none'", 'X-Content-Type-Options': 'nosniff' },
  assetsHeaders: [
    { pattern: '/**', headers: { 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' } },
    { pattern: '/assets/**', headers: IMMUTABLE },
  ],
  swHeaders: { 'Content-Security-Policy': "default-src 'self'" },
  ownFiles: { manifest: '/fudic-routes.json', worker: '/fudic-sw.js' },
});

describe('headerPlan with the files it serves: what only a page carries is off on every other file', () => {
  const OTHER = app({ id: 'other', base: '/other/', pages: [{ path: '/', static: true, link: [LINK_B] }] });
  const laid = (path: string, kind: LaidFile['kind'], of = SITE): LaidFile => ({ from: `dist${path}`, path, kind, app: of });
  const files = [
    laid('/index.html', 'page'),
    laid('/live.html', 'dynamic-page'),
    // Beside the pages: each file by itself.
    laid('/logo.svg', 'other'),
    laid('/fudic-boot-1.js', 'other'),
    laid('/fudic-routes.json', 'own'),
    laid('/fudic-sw.js', 'own'),
    // In folders without a page: the shallowest one, once.
    laid('/sw/c/a.js', 'other'),
    laid('/sw/c/b.js', 'other'),
    // In a folder of the same name as a page, `/docs`, but with no page in it: the folder.
    laid('/docs/notes.txt', 'other'),
    // Covered already by a rule of assets.headers no page matches.
    laid('/assets/app-1.js', 'immutable'),
    // Another app's, and outside this base: not this app's.
    laid('/other/logo.svg', 'other', OTHER),
  ];
  const plan = headerPlan(unit([SITE]), files);

  it('no file announces a page’s Link nor carries what only pages do; the pages keep theirs', () => {
    for (const path of ['/logo.svg', '/fudic-boot-1.js', '/fudic-routes.json', '/fudic-sw.js', '/sw/c/a.js', '/docs/notes.txt']) {
      expect(headersFor(plan, path)).not.toHaveProperty('Link');
    }
    expect(headersFor(plan, '/logo.svg')).toEqual({ 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    // The worker keeps the policy of sw.headers.
    expect(headersFor(plan, '/fudic-sw.js')['Content-Security-Policy']).toBe("default-src 'self'");
    expect(headersFor(plan, '/docs')).toMatchObject({ Link: LINK_A, 'Content-Security-Policy': "frame-ancestors 'none'" });
  });

  it('as few rules as that takes: a folder without pages once, a file beside a page by itself, none where a rule covers it', () => {
    const patterns = plan.rules.map((r) => r.pattern);
    expect(patterns).toContain('/sw/**');
    expect(patterns.filter((p) => p.startsWith('/sw/'))).toEqual(['/sw/**']);
    expect(patterns).toEqual(expect.arrayContaining(['/logo.svg', '/fudic-boot-1.js', '/docs/**']));
    expect(patterns).not.toContain('/assets/app-1.js');
    expect(patterns).not.toContain('/index.html');
    expect(patterns).not.toContain('/live.html');
    expect(patterns.some((p) => p.startsWith('/other'))).toBe(false);
  });
});

describe('headerPlan: one app', () => {
  const plan = headerPlan(unit([SITE]));

  it('rules most specific first: exact paths, then the longest patterns', () => {
    const patterns = plan.rules.map((r) => r.pattern);
    expect(patterns.slice(0, 4).sort()).toEqual(['/bare', '/fudic-routes.json', '/fudic-sw.js', '/play']);
    expect(patterns.slice(4)).toEqual(['/assets/**', '/**']);
    expect(plan.diagnostics).toEqual([]);
  });

  it('a page: pageHeaders, the Link most pages carry, and assets.headers', () => {
    expect(headersFor(plan, '/docs')).toEqual({
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "frame-ancestors 'none'",
      Link: LINK_A,
    });
  });

  it('a page with another Link has an exact rule; one with none turns it off', () => {
    expect(headersFor(plan, '/play').Link).toBe(`${LINK_B}, </x.css>; rel=preload; as=style`);
    expect(plan.rules.find((r) => r.pattern === '/bare')!.headers).toEqual({ Link: '' });
    expect(headersFor(plan, '/bare')).not.toHaveProperty('Link');
  });

  it('a hashed file: the most specific rule of assets.headers wins, header by header', () => {
    expect(headersFor(plan, '/assets/app-1.js')).toMatchObject({ 'Cache-Control': IMMUTABLE['Cache-Control'], 'X-Content-Type-Options': 'nosniff' });
  });

  it('criterion 17: a rule no page matches covers only files — what only the pages carry is off there, what assets.headers writes stays', () => {
    // As Node serves it: assets.headers, and nothing of the pages.
    expect(headersFor(plan, '/assets/app-1.js')).toEqual({ 'Cache-Control': IMMUTABLE['Cache-Control'], 'X-Content-Type-Options': 'nosniff' });
    expect(plan.rules.find((r) => r.pattern === '/assets/**')!.headers).toEqual({ ...IMMUTABLE, 'Content-Security-Policy': '', Link: '' });
    // `/**` matches pages: nothing turned off there.
    expect(headersFor(plan, '/docs')['Content-Security-Policy']).toBe("frame-ancestors 'none'");
  });

  it('the manifest no-cache; the worker with sw.headers, no-cache and its scope', () => {
    expect(headersFor(plan, '/fudic-routes.json')['Cache-Control']).toBe('no-cache');
    expect(plan.rules.find((r) => r.pattern === '/fudic-sw.js')!.headers).toEqual({
      'Content-Security-Policy': "default-src 'self'",
      'Cache-Control': 'no-cache',
      'Service-Worker-Allowed': '/',
    });
  });

  it('a folder whose pages share another Link has one rule for it, not one per page: an app in two languages', () => {
    const LINK_EN = '</fudic-main-en.js>; rel=modulepreload';
    const LINK_ES = '</fudic-main-es.js>; rel=modulepreload';
    const pages = [
      // The pages without a prefix only redirect: no Link.
      ...['/', '/docs', '/docs/a', '/docs/b'].map((path) => ({ path, static: true, link: [] })),
      ...['/en', '/en/docs', '/en/docs/a', '/en/docs/b'].map((path) => ({ path, static: true, link: [LINK_EN] })),
      ...['/es', '/es/docs', '/es/docs/a', '/es/docs/b'].map((path) => ({ path, static: true, link: [LINK_ES] })),
      { path: '/en/play', static: true, link: [LINK_B] },
    ];
    const twoLanguages = app({ pages });
    const rules = headerPlan(unit([twoLanguages])).rules;
    expect(rules.find((r) => r.pattern === '/en/**')!.headers).toEqual({ Link: LINK_EN });
    expect(rules.find((r) => r.pattern === '/es/**')!.headers).toEqual({ Link: LINK_ES });
    // Only what differs from its folder has a rule of its own: the homes and /en/play.
    const exact = rules.filter((r) => !r.pattern.includes('*') && r.headers['Link'] !== undefined).map((r) => r.pattern);
    expect(exact.sort()).toEqual(['/en', '/en/play', '/es']);
    for (const page of pages) expect(headersFor({ rules, diagnostics: [] }, page.path)['Link'] ?? '').toBe(page.link.join(', '));
  });

  it('a folder with a single page of its own Link: an exact rule, no folder rule', () => {
    const lone = app({ pages: [{ path: '/', static: true, link: [LINK_A] }, { path: '/a', static: true, link: [LINK_A] }, { path: '/x/y', static: true, link: [LINK_B] }] });
    const rules = headerPlan(unit([lone])).rules;
    expect(rules.map((r) => r.pattern)).not.toContain('/x/**');
    expect(rules.find((r) => r.pattern === '/x/y')!.headers).toEqual({ Link: LINK_B });
  });

  it('each list once: pages that announce the same one name the same entry of links', () => {
    expect(SITE.links).toEqual([[LINK_A], [LINK_B, '</x.css>; rel=preload; as=style'], []]);
    expect(SITE.pages.map((p) => p.link)).toEqual([0, 0, 1, 2]);
  });

  it('a page that names a list links does not hold announces nothing', () => {
    const base = app({ pages: [{ path: '/', static: true, link: [LINK_A] }, { path: '/a', static: true, link: [LINK_A] }] });
    const broken = { ...base, pages: [...base.pages, { path: '/x/y', static: true, link: 7 }] };
    const rules = headerPlan(unit([broken])).rules;
    expect(rules.find((r) => r.pattern === '/x/y')!.headers).toEqual({ Link: '' });
  });

  it('most pages without a Link: no Link on the app rule', () => {
    const quiet = app({ pages: [{ path: '/', static: true, link: [] }, { path: '/a', static: true, link: [] }, { path: '/b', static: true, link: [LINK_A] }] });
    const rules = headerPlan(unit([quiet])).rules;
    expect(rules.find((r) => r.pattern === '/**')!.headers).toEqual({});
    expect(rules.find((r) => r.pattern === '/b')!.headers).toEqual({ Link: LINK_A });
    // No worker: no rule for it.
    expect(rules.map((r) => r.pattern)).not.toContain('/fudic-sw.js');
  });
});

describe('headerPlan: apps under one another', () => {
  const mcp = app({
    id: 'mcp',
    base: '/mcp/',
    root: '/apps/mcp',
    pages: [{ path: '/', static: true, link: [] }],
    pageHeaders: { 'X-Frame-Options': 'DENY' },
    assetsHeaders: [{ pattern: '/assets/**', headers: IMMUTABLE }],
  });
  const plan = headerPlan(unit([SITE, mcp]));

  it('each app under its base; the inner one turns off what only the outer one writes', () => {
    // A hashed file of mcp: only what assets.headers says, as Node serves it.
    expect(headersFor(plan, '/mcp/assets/x.js')).toEqual(IMMUTABLE);
    const inner = headersFor(plan, '/mcp/');
    expect(inner).toEqual({ 'X-Frame-Options': 'DENY' });
    // The outer one is as it was.
    expect(headersFor(plan, '/docs')['Content-Security-Policy']).toBe("frame-ancestors 'none'");
    expect(headersFor(plan, '/docs')).not.toHaveProperty('X-Frame-Options');
    expect(plan.rules.find((r) => r.pattern === '/mcp/fudic-routes.json')!.headers).toEqual({ 'Cache-Control': 'no-cache' });
  });
});

describe('headerPlan: a header both apps write', () => {
  it('under the inner base, the inner app’s value; the outer one is not turned off', () => {
    const inner = app({ id: 'docs', base: '/docs/', root: '/apps/docs', pageHeaders: { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' } });
    const plan = headerPlan(unit([SITE, inner]));
    expect(plan.rules.find((r) => r.pattern === '/docs/**')!.headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headersFor(plan, '/docs/x')).toMatchObject({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    expect(headersFor(plan, '/docs/x')).not.toHaveProperty('Cache-Control');
  });
});

describe('headersAt', () => {
  it('per header, the first rule that matches and names it; a header turned off does not go out', () => {
    const plan = headerPlan(unit([SITE]));
    for (const path of ['/', '/docs', '/play', '/bare', '/assets/app-1.js', '/fudic-sw.js', '/logo.svg']) {
      expect(headersAt(plan, path)).toEqual(headersFor(plan, path));
    }
    expect(headersAt({ rules: [{ pattern: '/a', headers: { Link: '' } }, { pattern: '/**', headers: { link: 'x', 'X-A': '1' } }], diagnostics: [] }, '/a')).toEqual({ 'X-A': '1' });
  });
});

describe('FUD1620 (criterion 19)', () => {
  it('assets.headers writes a header of pageHeaders with another value where a page is', () => {
    const clash = app({
      pages: [{ path: '/', static: true, link: [] }],
      pageHeaders: { 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' },
      assetsHeaders: [
        { pattern: '/**', headers: { 'x-content-type-options': 'none', 'Cross-Origin-Resource-Policy': 'same-origin' } },
        // Where no page is, any value.
        { pattern: '/assets/**', headers: { 'X-Content-Type-Options': 'other' } },
      ],
    });
    const { diagnostics } = headerPlan(unit([clash]));
    expect(diagnostics.map((d) => d.code)).toEqual(['FUD1620']);
    expect(diagnostics[0]!.message).toContain('X-Content-Type-Options is "nosniff" in page.headers and "none" in assets.headers (/**)');
  });
});
