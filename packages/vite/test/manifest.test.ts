/**
 * SDD-20 §4.2 + SDD-27 §5.4: manifest assembly — mode, topological dep NAMES, the
 * generated data endpoint and the prerendered HTML template.
 */

import { describe, it, expect } from 'vitest';
import { routeHints } from '@fudic/transport';
import { buildManifest, type ManifestInputs } from '../src/manifest.js';
import { type RouteBuild } from '../src/discover.js';
import { type ModeDecision } from '../src/mode.js';
import { NO_STRATEGY, type StrategyAnalysis } from '../src/strategy.js';

function routeBuild(
  pattern: string,
  decision: Partial<ModeDecision> & Pick<ModeDecision, 'mode'>,
  over: { hasLoad?: boolean; hasLayout?: boolean; strategy?: StrategyAnalysis; buffer?: number } = {},
): RouteBuild {
  return {
    route: { file: `${pattern}.fud`, pattern, params: pattern.includes(':') ? ['id'] : [] },
    absPath: `/abs${pattern}.fud`,
    analysis: {
      role: 'route' as const,
      isPage: true,
      hasLoad: over.hasLoad ?? false,
      hasPaths: false,
      hasLayout: over.hasLayout ?? false,
      strategy: over.strategy ?? NO_STRATEGY,
      ...(over.buffer === undefined ? {} : { buffer: over.buffer }),
      diagnostics: [],
    },
    decision: { prerender: false, enumerate: false, prerenderedHtml: false, ...decision },
  };
}

const INPUTS: ManifestInputs = {
  build: 'b1',
  base: '/',
  headers: { page: { 'Content-Security-Policy': "script-src 'nonce-{nonce}'" }, sw: {}, assets: [] },
  serviceWorker: true,
  depsOf: () => ['dep'],
};

describe('buildManifest — what a hydration chunk imports (SDD-17 §4.7)', () => {
  it('states it per tag, and factors out the directory they share (BUG-31 T5)', () => {
    const { file } = buildManifest([routeBuild('/', { mode: 'ssg' })], {
      ...INPUTS,
      hydrateDeps: { 'app-counter': ['assets/element-DUSE73WP.js'] },
    });
    // The directory is written ONCE at the top of the file instead of on every dependency.
    expect(file.assets).toBe('assets/');
    // This chunk kept a content hash — a name collision `planRename` degraded rather than
    // broke — so its whole name stays, and the `.js` it ends in is what says so.
    expect(file.hydrate).toEqual({ 'app-counter': ['element-DUSE73WP.js'] });
  });

  it('drops the build-id tail of a name that carries it: that part is arithmetic', () => {
    const { file } = buildManifest([routeBuild('/', { mode: 'ssg' })], {
      ...INPUTS,
      hydrateDeps: { 'app-counter': ['assets/element-b1.js'] },
    });
    expect(file.assets).toBe('assets/');
    expect(file.hydrate).toEqual({ 'app-counter': ['element'] });
  });

  it('BUG-53 §4.1 writes the runtime pieces after the shared chunks, by URL and unfolded', () => {
    const { file } = buildManifest([routeBuild('/', { mode: 'ssg' })], {
      ...INPUTS,
      hydrateDeps: { 'app-counter': ['assets/element-b1.js'] },
      hydratePieces: {
        'app-counter': ['/_fudic/0.0.1-ab/core/live.js'],
        // A chunk that shares no code with anybody may still import the runtime.
        'en/app-clock': ['/_fudic/0.0.1-ab/core/element.js'],
      },
    });
    expect(file.assets).toBe('assets/');
    expect(file.hydrate).toEqual({
      'app-counter': ['element', '/_fudic/0.0.1-ab/core/live.js'],
      'en/app-clock': ['/_fudic/0.0.1-ab/core/element.js'],
    });
  });

  it('names the runtime pieces of every hydration once, and only when there are any', () => {
    const runtime = ['/_fudic/0.0.1-ab/core/element.js', '/_fudic/0.0.1-ab/dom/browser.js'];
    const { file } = buildManifest([routeBuild('/', { mode: 'ssg' })], { ...INPUTS, hydrateRuntime: runtime });
    expect(file.hydrateRuntime).toEqual(runtime);
    expect(buildManifest([routeBuild('/', { mode: 'ssg' })], { ...INPUTS, hydrateRuntime: [] }).file).not.toHaveProperty(
      'hydrateRuntime',
    );
    expect(buildManifest([routeBuild('/', { mode: 'ssg' })], INPUTS).file).not.toHaveProperty('hydrateRuntime');
  });

  it('says nothing when there is nothing to say', () => {
    // An empty object in the file would read as "asked and answered nothing"; the key is
    // absent instead, which is what the Service Worker's `?? []` already means.
    expect(buildManifest([routeBuild('/', { mode: 'ssg' })], INPUTS).file.hydrate).toBeUndefined();
    expect(
      buildManifest([routeBuild('/', { mode: 'ssg' })], { ...INPUTS, hydrateDeps: {} }).file.hydrate,
    ).toBeUndefined();
  });
});

describe('buildManifest', () => {
  it('emits one record per non-excluded route, preserving specificity order', () => {
    const { file } = buildManifest(
      [
        routeBuild('/about', { mode: 'ssg', prerenderedHtml: true }),
        routeBuild('/blog/:slug', { mode: 'sw' }, { hasLoad: true }),
        routeBuild('/admin', { mode: 'excluded' }),
      ],
      INPUTS,
    );
    expect(file.build).toBe('b1');
    expect(file.headers).toBe(INPUTS.headers);
    expect(file.routes.map((r) => r.pattern)).toEqual(['/about', '/blog/:slug']);
  });

  it('a sw route carries its topological dep NAMES and its data policy — no URLs', () => {
    const { file } = buildManifest([routeBuild('/blog/:slug', { mode: 'sw' }, { hasLoad: true })], INPUTS);
    expect(file.routes[0]).toEqual({
      pattern: '/blog/:slug',
      mode: 'sw',
      deps: ['dep'],
      dataPolicy: { policy: 'cache-first', ttl: null },
    });
    expect(file.base).toBe('/');
  });

  it('a route without load gets no data policy, which is what says it has no endpoint', () => {
    const { file } = buildManifest([routeBuild('/now', { mode: 'sw' })], INPUTS);
    expect(file.routes[0]?.dataPolicy).toBeUndefined();
    expect(file.routes[0]?.deps).toEqual(['dep']); // still renderable
  });

  it('SDD-40 — a route that only resolves layout props still gets an endpoint', () => {
    // One response carries two things now, so `layout(ctx, data)` on its own is reason
    // enough: the Service Worker runs neither hook and has no other way to be handed them.
    const { file } = buildManifest(
      [routeBuild('/now', { mode: 'sw' }, { hasLayout: true })],
      INPUTS,
    );
    expect(file.routes[0]?.dataPolicy).toEqual({ policy: 'cache-first', ttl: null });
  });

  it('BUG-02 §6.3 no record names an HTML file: the manifest is the client contract', () => {
    const { file } = buildManifest(
      [
        routeBuild('/about', { mode: 'ssg', prerender: true, prerenderedHtml: true }),
        routeBuild('/blog/:slug', { mode: 'sw' }, { hasLoad: true }),
        routeBuild('/account', { mode: 'ssr' }),
      ],
      INPUTS,
    );
    for (const record of file.routes) {
      expect(record).not.toHaveProperty('html');
    }
  });

  it('BUG-02 §6.4 an ssg route gets deps and — with load — its data policy', () => {
    const { file } = buildManifest(
      [routeBuild('/about', { mode: 'ssg', prerender: true, prerenderedHtml: true }, { hasLoad: true })],
      INPUTS,
    );
    expect(file.routes[0]).toMatchObject({
      pattern: '/about',
      mode: 'ssg',
      deps: ['dep'],
      dataPolicy: { policy: 'cache-first', ttl: null },
    });
  });

  it('an ENUMERATED ssg route gets no deps key: paramFallback "notFound" means 404', () => {
    // `lazy` makes an enumerated route `sw`; `ssg` + `enumerate` is exactly the
    // declaration that an id outside paths() must not be rendered locally. The SW does
    // not carry the enumeration, so the only way to honour that is to give it no chunk.
    const { file } = buildManifest(
      [routeBuild('/customer/:id', { mode: 'ssg', prerender: true, enumerate: true, prerenderedHtml: true })],
      INPUTS,
    );
    expect(file.routes[0]).toMatchObject({ pattern: '/customer/:id', mode: 'ssg' });
    expect(file.routes[0]?.deps).toBeUndefined();
  });

  it('BUG-02 a route whose chunk was not emitted keeps its record, without deps', () => {
    // FUD0399: only the server can serve it. The router asks for what it HAS, so an
    // absent `chunk` is a decision, not a crash.
    const { file } = buildManifest([routeBuild('/about', { mode: 'ssg', prerenderedHtml: true })], {
      ...INPUTS,
      depsOf: () => null,
    });
    expect(file.routes[0]).toMatchObject({ pattern: '/about', mode: 'ssg' });
    expect(file.routes[0]?.deps).toBeUndefined();
  });

  it('the data ttl comes from the declared strategy', () => {
    const strategy: StrategyAnalysis = {
      declared: true,
      strategy: { data: { ttl: '5m', policy: 'stale-while-revalidate' } },
    };
    const { file } = buildManifest(
      [routeBuild('/blog/:slug', { mode: 'sw' }, { hasLoad: true, strategy })],
      INPUTS,
    );
    expect(file.routes[0]?.dataPolicy).toEqual({ policy: 'stale-while-revalidate', ttl: 300_000 });
  });

  it('an unparseable data ttl is reported (FUD0392) and the default policy stands', () => {
    const strategy: StrategyAnalysis = {
      declared: true,
      strategy: { data: { ttl: 'a fortnight' } },
    };
    const { file, diagnostics } = buildManifest(
      [routeBuild('/blog/:slug', { mode: 'sw' }, { hasLoad: true, strategy })],
      INPUTS,
    );
    expect(diagnostics[0]?.code).toBe('FUD0392');
    // The route stays reachable: a bad TTL is a diagnostic, never a dropped record.
    expect(file.routes[0]?.dataPolicy).toEqual({ policy: 'cache-first', ttl: null });
  });

  it('persist takes the data TTL, and a second one is reported (FUD0396)', () => {
    const strategy: StrategyAnalysis = {
      declared: true,
      strategy: { data: { ttl: '5m' }, page: { cache: 'persist', ttl: '1h' } },
    };
    const { file, diagnostics } = buildManifest(
      [routeBuild('/blog/:slug', { mode: 'sw' }, { hasLoad: true, strategy })],
      INPUTS,
    );
    expect(file.routes[0]?.page).toEqual({ cache: 'persist', ttl: 300_000 });
    expect(diagnostics[0]?.code).toBe('FUD0396');
  });

  it('without a Service Worker a sw route degrades to ssr — the server renders it', () => {
    const { file } = buildManifest([routeBuild('/blog/:slug', { mode: 'sw' }, { hasLoad: true })], {
      ...INPUTS,
      serviceWorker: false,
    });
    expect(file.routes[0]).toMatchObject({ mode: 'ssr' });
    expect(file.routes[0]?.deps).toBeUndefined();
  });

  it('is empty when every route is excluded', () => {
    expect(buildManifest([routeBuild('/x', { mode: 'excluded' })], INPUTS).file.routes).toEqual([]);
  });
});

describe('buildManifest — the buffer of a route (SDD-70 §3.9, criterion 28)', () => {
  it('writes `buffer` on the route that declares it, linkable or the server\'s', () => {
    const { file } = buildManifest(
      [
        routeBuild('/a', { mode: 'ssg' }, { buffer: 0 }),
        routeBuild('/b', { mode: 'ssr' }, { buffer: 16384 }),
        routeBuild('/c', { mode: 'ssg' }),
      ],
      { ...INPUTS, depsOf: (rb) => (rb.route.pattern === '/b' ? null : ['dep']) },
    );
    expect(file.routes.map((r) => r.buffer)).toEqual([0, 16384, undefined]);
    expect('buffer' in file.routes[2]!).toBe(false);
  });
});

describe('buildManifest — the early hints of a route (SDD-70 §3.10, criterion 30)', () => {
  it('writes `hints` on every route that has some, linkable or the server\'s', () => {
    const { file } = buildManifest(
      [routeBuild('/a', { mode: 'ssg' }), routeBuild('/b', { mode: 'ssr' }), routeBuild('/c', { mode: 'ssg' })],
      {
        ...INPUTS,
        depsOf: (rb) => (rb.route.pattern === '/b' ? null : ['dep']),
        hintsOf: (rb) => (rb.route.pattern === '/c' ? [] : [`<${rb.route.pattern}.css>; rel=preload; as=style`]),
      },
    );
    // Each list once in the file, and each route naming its own by index.
    expect(file.hints).toEqual([['</a.css>; rel=preload; as=style'], ['</b.css>; rel=preload; as=style']]);
    expect(file.routes.map((r) => r.hints)).toEqual([0, 1, undefined]);
    expect('hints' in file.routes[2]!).toBe(false);
    expect(file.routes.map((r) => routeHints(file, r))).toEqual([
      ['</a.css>; rel=preload; as=style'],
      ['</b.css>; rel=preload; as=style'],
      [],
    ]);
  });

  it('routes that announce the same list share its one entry', () => {
    const { file } = buildManifest(
      [routeBuild('/a', { mode: 'ssg' }), routeBuild('/b', { mode: 'ssg' }), routeBuild('/c', { mode: 'ssg' })],
      { ...INPUTS, hintsOf: (rb) => (rb.route.pattern === '/b' ? ['</b.css>'] : ['</main.js>; rel=modulepreload']) },
    );
    expect(file.hints).toEqual([['</main.js>; rel=modulepreload'], ['</b.css>']]);
    expect(file.routes.map((r) => r.hints)).toEqual([0, 1, 0]);
  });

  it('without `hintsOf` (`earlyHints: false`), no route carries any, and the file no table', () => {
    const { file } = buildManifest([routeBuild('/a', { mode: 'ssg' })], INPUTS);
    expect('hints' in file.routes[0]!).toBe(false);
    expect('hints' in file).toBe(false);
  });
});

describe('buildManifest — the hints of `_error.fud` (SDD-73 §3.3, criterion 1)', () => {
  const hintsOf = (rb: RouteBuild): readonly string[] =>
    rb.route.pattern === '/_error' ? ['</e.css>; rel=preload; as=style'] : [];

  it('`errorHints` at the top, with the error page\'s', () => {
    const { file } = buildManifest([routeBuild('/a', { mode: 'ssg' })], {
      ...INPUTS,
      hintsOf,
      errorPage: routeBuild('/_error', { mode: 'ssr' }),
    });
    expect(file.errorHints).toEqual(['</e.css>; rel=preload; as=style']);
  });

  it('none without an error page, with `earlyHints: false`, or when it has none', () => {
    const errorPage = routeBuild('/_error', { mode: 'ssr' });
    expect('errorHints' in buildManifest([], { ...INPUTS, hintsOf }).file).toBe(false);
    expect('errorHints' in buildManifest([], { ...INPUTS, errorPage }).file).toBe(false);
    expect('errorHints' in buildManifest([], { ...INPUTS, errorPage, hintsOf: () => [] }).file).toBe(false);
  });
});
