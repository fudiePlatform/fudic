/**
 * SDD-20 §6.13–§6.18: the one synchronous decision, the render, the nonce, and the
 * rules that exist because the prototype broke them (duplicate document request,
 * missing CSP, retrying a dead route on every navigation).
 */

import { describe, expect, it, vi } from 'vitest';
import { compileManifest, type ManifestFile } from '../src/manifest.js';
import { createLinker } from '../src/linker.js';
import { createStore, type Store } from '../src/store.js';
import { createRouter, type Router, type RouterStores } from '../src/router.js';
import { NONCE_TOKEN } from '../src/csp.js';
import { countingCache, fakeCache, fetchEvent, framedData, readAll, HEADERS } from './helpers.js';

const ORIGIN = 'https://app.test/';

/** The chunk the linker will evaluate: a real `exports`/`require` module text. */
const CHUNK_SOURCE = `
const { html } = require('@fudic/ssr');
exports.render = function (ctx) {
  const lang = ctx.layout ? ctx.layout.culture : '';
  return html('<!DOCTYPE html><html lang="' + lang + '"><p nonce="' + ctx.nonce + '">' + ctx.params.slug + ':' + ctx.data.n + '</p></html>');
};
`;

/** The prerendered route's chunk: it reports the context it was rendered with. */
const ABOUT_SOURCE = `
const { html } = require('@fudic/ssr');
exports.render = function (ctx) {
  return html('<!DOCTYPE html><p nonce="' + ctx.nonce + '">' + ctx.origin + ':' + ctx.mode + '</p>');
};
`;

const FILE: ManifestFile = {
  build: 'b1',
  base: '/',
  headers: HEADERS,
  routes: [
    // Prerendered at build time. For the Service Worker that is a fact about the BUILD:
    // at runtime it renders like any other route (BUG-02 §3.2).
    { pattern: '/about', mode: 'ssg', deps: [] },
    {
      pattern: '/blog/:slug',
      mode: 'sw',
      deps: ['dep'],
      dataPolicy: { policy: 'cache-first', ttl: null },
    },
    // A route whose chunk never made it into the build (FUD0399): only the server can
    // serve it, and asking for what it HAS is what keeps that from throwing (§6.8).
    { pattern: '/orphan', mode: 'ssg' },
    { pattern: '/account', mode: 'ssr' },
  ],
};

function harness(): {
  readonly stores: RouterStores;
  readonly network: string[];
  readonly sources: Map<string, string>;
  readonly data: Map<string, string>;
  readonly net: (request: Request) => Promise<Response>;
  readonly store: (kind: 'shell' | 'routes' | 'pages' | 'data') => Store;
} {
  const network: string[] = [];
  const sources = new Map<string, string>([
    [`${ORIGIN}sw/c/blog-slug-b1.js`, CHUNK_SOURCE],
    [`${ORIGIN}sw/c/dep-b1.js`, 'exports.v = 1;'],
    [`${ORIGIN}sw/c/about-b1.js`, ABOUT_SOURCE],
  ]);
  // ONE response with the two halves (SDD-40 §3.3): what `load` returned, and the layout
  // props beside it — never inside it.
  const data = new Map<string, string>([
    [`${ORIGIN}_fudic/data/blog/x`, '{"data":{"n":42},"layout":{"culture":"gl"}}'],
  ]);

  const net = async (request: Request): Promise<Response> => {
    network.push(request.url);
    const framed = data.get(request.url);
    if (framed !== undefined) return request.url.includes('/_fudic/data/') ? framedData(framed) : new Response(framed);
    const source = sources.get(request.url);
    if (source !== undefined) {
      return new Response(source);
    }
    if (request.url.endsWith('/about/index.html')) {
      return new Response(`<html><script nonce="${NONCE_TOKEN}"></script></html>`);
    }
    return new Response('not found', { status: 404 });
  };

  const make = (): Store => createStore({ cache: fakeCache().cache, net });
  const stores: RouterStores = { shell: make(), routes: make(), pages: make(), data: make() };
  return { stores, network, sources, data, net, store: (kind) => stores[kind] };
}

/** The linker the SW uses: sources come from `routes`, `@fudic/ssr` is a builtin. */
function linkerOver(routes: Store): ReturnType<typeof createLinker> {
  return createLinker({
    fetchSource: async (url) => (await routes.get(url, 'cache-first', null)).text(),
    builtins: {
      '@fudic/ssr': {
        html: (text: string): ReadableStream<Uint8Array> =>
          new ReadableStream({
            start(controller): void {
              controller.enqueue(new TextEncoder().encode(text));
              controller.close();
            },
          }),
      },
    },
  });
}

/** Let the `void`-ed cache writes of `render` land before asserting on the store. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** The same table, with `/blog/:slug` asking for its render to be persisted. */
function persistRouter(h: ReturnType<typeof harness>, extra: Record<string, unknown> = {}): Router {
  const persisted: ManifestFile = {
    ...FILE,
    routes: FILE.routes.map((route) =>
      route.pattern === '/blog/:slug'
        ? { ...route, page: { cache: 'persist' as const, ttl: null } }
        : route,
    ),
  };
  return createRouter({
    table: compileManifest(persisted),
    linker: linkerOver(h.stores.routes),
    stores: h.stores,
    origin: ORIGIN,
    net: h.net,
    nonce: () => 'n',
    ...extra,
  });
}

function router(h: ReturnType<typeof harness>, extra: Record<string, unknown> = {}) {
  return createRouter({
    table: compileManifest(FILE),
    linker: linkerOver(h.stores.routes),
    stores: h.stores,
    origin: ORIGIN,
    net: h.net,
    nonce: (() => {
      let n = 0;
      return (): string => `nonce${(n += 1)}`;
    })(),
    ...extra,
  });
}

describe('createRouter.handle — the synchronous decision', () => {
  it('§6.13 does not touch a non-navigation request with no resource rule', () => {
    const h = harness();
    const r = router(h);
    const event = fetchEvent(`${ORIGIN}img/a.png`, { mode: 'no-cors' });
    r.handle(event);
    expect(event.responded).toBeNull();
  });

  it('§6.13 never intercepts an `ssr` route, nor an unknown one, nor a POST', () => {
    const h = harness();
    const r = router(h);
    for (const event of [
      fetchEvent(`${ORIGIN}account`),
      fetchEvent(`${ORIGIN}nope/nope`),
      fetchEvent(`${ORIGIN}blog/x`, { method: 'POST' }),
    ]) {
      r.handle(event);
      expect(event.responded).toBeNull();
    }
  });

  it('§6.13 a cold `sw` route is left to the network and warms behind it', async () => {
    const h = harness();
    const r = router(h);
    const event = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(event);
    expect(event.responded).toBeNull();
    expect(event.waits).toHaveLength(1);
    await Promise.all(event.waits);
    // Deps first, then the chunk: `require` is synchronous, so order is the contract.
    expect(h.network).toEqual([`${ORIGIN}sw/c/dep-b1.js`, `${ORIGIN}sw/c/blog-slug-b1.js`]);
  });

  it('§6.14/§6.15 a warm `sw` route renders locally, once, with a fresh nonce', async () => {
    const h = harness();
    const r = router(h);
    await r.warm('/blog/x');

    const first = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(first);
    expect(first.responded).not.toBeNull();
    const response = await first.responded!;
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('content-security-policy')).toContain("'nonce-nonce1'");
    // §6.15: the ctx the chunk received carries params, data and THAT nonce — and, since
    // SDD-40, the layout props out of the SAME response the data came in.
    expect(await readAll(response.body!)).toBe(
      '<!DOCTYPE html><html lang="gl"><p nonce="nonce1">x:42</p></html>',
    );

    const second = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(second);
    expect((await second.responded!).headers.get('content-security-policy')).toContain(
      "'nonce-nonce2'",
    );
  });

  it('SDD-40 §6.10 — ONE request brings data and the layout props together', async () => {
    const h = harness();
    const r = router(h);
    await r.warm('/blog/x');

    const event = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(event);
    await readAll((await event.responded!).body!);

    // One fetch of the endpoint, not two: they are one request, and the two come out of the
    // same instant of it (§3.3).
    const hits = h.network.filter((url) => url.endsWith('_fudic/data/blog/x'));
    expect(hits).toHaveLength(1);
  });

  it('SDD-40 — a route that resolves no layout props leaves `ctx.layout` absent', async () => {
    const h = harness();
    // The endpoint answers with `data` alone: the layout declares only props with defaults,
    // so the route resolves none. `layout` is ABSENT, never `undefined` — with
    // `exactOptionalPropertyTypes` those are two different things.
    h.data.set(`${ORIGIN}_fudic/data/blog/x`, '{"data":{"n":7}}');
    const r = router(h);
    await r.warm('/blog/x');

    const event = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(event);
    const html = await readAll((await event.responded!).body!);
    expect(html).toContain('<html lang="">');
    expect(html).toContain('x:7');
  });

  it('§6.16 a link failure rescues once and then stops retrying that route', async () => {
    const h = harness();
    h.sources.set(`${ORIGIN}sw/c/blog-slug-b1.js`, 'require("./absent.js");');
    const dead: string[] = [];
    const errors: unknown[] = [];
    const r = router(h, { onDead: (p: string) => dead.push(p), onError: (_p: string, e: unknown) => errors.push(e) });
    await r.warm('/blog/x');

    const first = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(first);
    const response = await first.responded!;
    expect(response.headers.get('x-fudic-fallback')).toBe('link-error');
    expect(dead).toEqual(['/blog/:slug']);
    expect(errors).toHaveLength(1);

    const second = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(second);
    expect(second.responded).toBeNull(); // dead: straight to the network
  });

  it('§6.17 a rendered page carries a fresh nonce, in the body and in the CSP', async () => {
    const h = harness();
    const r = router(h);
    const cold = fetchEvent(`${ORIGIN}about`);
    r.handle(cold);
    expect(cold.responded).toBeNull(); // cold: the network serves it, the template warms
    await Promise.all(cold.waits);

    const warm = fetchEvent(`${ORIGIN}about`);
    r.handle(warm);
    const response = await warm.responded!;
    const html = await response.text();
    expect(html).not.toContain(NONCE_TOKEN);
    expect(html).toContain('nonce="nonce2"');
    expect(response.headers.get('content-security-policy')).toContain("'nonce-nonce2'");
  });

  it('SDD-84 criterion 23: a page it paints carries page.headers but HSTS', async () => {
    const h = harness();
    const r = router(h);
    await r.warm('/blog/x');
    const event = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(event);
    const response = await event.responded!;
    expect(response.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(response.headers.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(response.headers.get('strict-transport-security')).toBeNull();
  });

  it('SDD-84 criterion 15: without {nonce} in page.headers no nonce is made nor written', async () => {
    const h = harness();
    const nonce = vi.fn(() => 'never');
    const headers = { ...HEADERS, page: { 'Content-Security-Policy': "script-src 'self' 'unsafe-inline'" } };
    const routes = FILE.routes.map((route) =>
      route.pattern === '/blog/:slug' ? { ...route, page: { cache: 'persist' as const, ttl: null } } : route,
    );
    const r = router(h, { nonce, table: compileManifest({ ...FILE, headers, routes }) });
    await r.warm('/blog/x');
    for (let i = 0; i < 2; i += 1) {
      // The first one renders and persists; the second is served from the page cache.
      const event = fetchEvent(`${ORIGIN}blog/x`);
      r.handle(event);
      const response = await event.responded!;
      expect(response.headers.get('content-security-policy')).toBe("script-src 'self' 'unsafe-inline'");
      const html = await readAll(response.body!);
      expect(html).toContain('<p nonce="">');
      expect(html).not.toContain(NONCE_TOKEN);
      await settle();
    }
    expect(await h.stores.pages.keys()).toEqual([`${ORIGIN}blog/x`]);
    expect(nonce).not.toHaveBeenCalled();
  });

  it('persists the render only when the route asks for it, under the NAVIGATION url', async () => {
    const h = harness();
    const r = persistRouter(h);
    await r.warm('/blog/x');
    const event = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(event);
    await readAll((await event.responded!).body!);
    await settle();
    // §6.9: `/blog/x`, never `/blog/x/index.html`. The key is the URL the user visits.
    expect(await h.stores.pages.keys()).toEqual([`${ORIGIN}blog/x`]);
  });

  it('a persisted page expires with its data: past its ttl it is dropped and the network serves it (finding 14)', async () => {
    const h = harness();
    const routes = FILE.routes.map((route) =>
      route.pattern === '/blog/:slug' ? { ...route, page: { cache: 'persist' as const, ttl: 1000 } } : route,
    );
    let later = 0;
    const r = router(h, { table: compileManifest({ ...FILE, routes }), now: () => Date.now() + later });
    await r.warm('/blog/x');
    const first = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(first);
    await readAll((await first.responded!).body!);
    await settle();
    // Within its ttl: from the page cache, no request.
    const kept = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(kept);
    await readAll((await kept.responded!).body!);
    expect(h.network.filter((url) => url === `${ORIGIN}blog/x`)).toEqual([]);
    // Past it: the network, and the page is gone.
    later = 2000;
    const expired = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(expired);
    await expired.responded;
    expect(h.network.filter((url) => url === `${ORIGIN}blog/x`)).toEqual([`${ORIGIN}blog/x`]);
    expect(await h.stores.pages.keys()).toEqual([]);
  });

  it('data that does not arrive (offline) leaves the navigation to the network, and the route alive (finding 17)', async () => {
    const h = harness();
    let offline = true;
    const net = async (request: Request): Promise<Response> => {
      if (offline && request.url.includes('/_fudic/data/')) throw new TypeError('Failed to fetch');
      return h.net(request);
    };
    const dead: string[] = [];
    const r = router(h, { onDead: (p: string) => dead.push(p), stores: { ...h.stores, data: createStore({ cache: fakeCache().cache, net }) } });
    await r.warm('/blog/x');
    const failed = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(failed);
    const rescued = await failed.responded!;
    expect(rescued.headers.get('x-fudic-fallback')).toBeNull();
    expect(dead).toEqual([]);
    // Back online, the worker still renders the route.
    offline = false;
    const next = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(next);
    expect(await readAll((await next.responded!).body!)).toContain('x:42');
  });

  it('SDD-69 criterion 16: a page painted with data that came private is served and not persisted', async () => {
    const h = harness();
    const net = async (request: Request): Promise<Response> =>
      request.url.includes('/_fudic/data/')
        ? framedData('{"data":{"n":7}}', 200, { 'cache-control': 'private, no-store' })
        : h.net(request);
    const r = persistRouter(h, { net, stores: { ...h.stores, data: createStore({ cache: fakeCache().cache, net }) } });
    await r.warm('/blog/x');
    const event = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(event);
    expect(await readAll((await event.responded!).body!)).toContain('x:7');
    await settle();
    expect(await h.stores.pages.keys()).toEqual([]);
    expect(await h.stores.data.keys()).toEqual([]);
  });
});

/**
 * BUG-02 §6.9–§6.12: `pages` holds RENDERS, keyed by the navigation URL. Nothing enters
 * it by download, and what comes out of it gets a nonce of its own.
 */
describe('createRouter — the page cache holds renders, not documents (BUG-02)', () => {
  /** Render `/blog/x` once so it is persisted, and return the router that did it. */
  async function withPersistedPage(h: ReturnType<typeof harness>): Promise<Router> {
    const r = persistRouter(h);
    await r.warm('/blog/x');
    const event = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(event);
    await readAll((await event.responded!).body!);
    await settle();
    return r;
  }

  it('§6.10/§6.11 two hits on a persisted page get two different nonces', async () => {
    const h = harness();
    const nonces = (function* () {
      let n = 0;
      while (true) yield `n${(n += 1)}`;
    })();
    const r = persistRouter(h, { nonce: () => nonces.next().value });
    await r.warm('/blog/x');
    const rendered = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(rendered);
    await readAll((await rendered.responded!).body!);
    await settle();

    const bodies: string[] = [];
    const policies: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const event = fetchEvent(`${ORIGIN}blog/x`);
      r.handle(event);
      const response = await event.responded!;
      policies.push(response.headers.get('content-security-policy') ?? '');
      bodies.push(await response.text());
    }
    expect(bodies[0]).not.toEqual(bodies[1]);
    // §6.11: the substitution happened on the way out, not on the way in.
    expect(bodies.join('')).not.toContain(NONCE_TOKEN);
    for (const [i, body] of bodies.entries()) {
      const nonce = /nonce="([^"]+)"/u.exec(body)?.[1] ?? '';
      expect(nonce).not.toBe('');
      expect(policies[i]).toContain(`'nonce-${nonce}'`);
    }
  });

  it('§6.12 invalidate drops the page of that navigation URL and its data', async () => {
    const h = harness();
    const r = await withPersistedPage(h);
    expect(await h.stores.pages.match(`${ORIGIN}blog/x`)).toBeDefined();
    await r.invalidate('/blog/x');
    expect(await h.stores.pages.match(`${ORIGIN}blog/x`)).toBeUndefined();
    expect(await h.stores.data.match(`${ORIGIN}_fudic/data/blog/x`)).toBeUndefined();
    await r.invalidate('/nope'); // unknown route: no-op
  });

  it('each query string is a page of its own, with its own data, and invalidate drops them all (finding 81)', async () => {
    const h = harness();
    h.data.set(`${ORIGIN}_fudic/data/blog/x?tag=a`, '{"data":{"n":1}}');
    h.data.set(`${ORIGIN}_fudic/data/blog/x?tag=b`, '{"data":{"n":2}}');
    const r = persistRouter(h);
    await r.warm('/blog/x');
    const painted: string[] = [];
    for (const url of ['blog/x?tag=a', 'blog/x?tag=b', 'blog/x', 'blog/x?tag=a']) {
      const event = fetchEvent(`${ORIGIN}${url}`);
      r.handle(event);
      painted.push(await readAll((await event.responded!).body!));
      await settle();
    }
    expect(painted.map((html) => /x:(\d+)/u.exec(html)?.[1])).toEqual(['1', '2', '42', '1']);
    expect([...(await h.stores.pages.keys())].sort()).toEqual([`${ORIGIN}blog/x`, `${ORIGIN}blog/x?tag=a`, `${ORIGIN}blog/x?tag=b`]);
    await r.invalidate('/blog/x');
    expect(await h.stores.pages.keys()).toEqual([]);
    expect(await h.stores.data.keys()).toEqual([]);
    await r.invalidate('/about'); // a route without data: only its page
  });

  it('falls back to the network if the page was evicted after the decision', async () => {
    const h = harness();
    const r = await withPersistedPage(h);
    // Evicted behind the router's back: the in-memory index still says it is there.
    await h.stores.pages.delete(`${ORIGIN}blog/x`);
    h.sources.delete(`${ORIGIN}blog/x`);
    const event = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(event);
    expect((await event.responded!).status).toBe(404);
  });
});

/**
 * BUG-02 §6.1–§6.12: one shell and one chunk per route, never one HTML per route. The
 * prerendered document exists for the FIRST visit and nothing else; once the Service
 * Worker is in control it renders every navigation from chunk + data.
 */
describe('createRouter — the SW renders, it does not cache documents (BUG-02)', () => {
  it('§6.1 warming a prerendered route downloads its chunk and deps, never a document', async () => {
    const h = harness();
    await router(h).warm('/about');
    expect(h.network).toEqual([`${ORIGIN}sw/c/about-b1.js`]);
  });

  it('§6.2 no URL ending in .html is ever requested, in a whole install→warm→nav→nav cycle', async () => {
    const h = harness();
    const r = router(h);
    await r.ready(); // the recycled-SW rehydration
    await r.warm('/about');
    for (let i = 0; i < 2; i += 1) {
      const event = fetchEvent(`${ORIGIN}about`);
      r.handle(event);
      await Promise.all(event.waits);
      if (event.responded !== null) {
        await (await event.responded).text();
      }
    }
    expect(h.network.filter((url) => url.endsWith('.html'))).toEqual([]);
  });

  it('§6.5 a warm prerendered route is RENDERED by the SW, with its own mode and origin', async () => {
    const h = harness();
    const r = router(h);
    await r.warm('/about');
    const event = fetchEvent(`${ORIGIN}about`);
    r.handle(event);
    expect(event.responded).not.toBeNull();
    // The context the chunk received: the SW is the origin, `ssg` is only the build fact.
    expect(await (await event.responded!).text()).toContain('sw:ssg');
  });

  it('§6.6 a cold prerendered route is left to the network and warms behind it', async () => {
    const h = harness();
    const r = router(h);
    const event = fetchEvent(`${ORIGIN}about`);
    r.handle(event);
    expect(event.responded).toBeNull();
    expect(event.waits).toHaveLength(1);
    await Promise.all(event.waits);
    expect(h.network).toEqual([`${ORIGIN}sw/c/about-b1.js`]);
  });

  it('§6.7 an `ssr` route is never intercepted and its chunk is never downloaded', async () => {
    const h = harness();
    const r = router(h);
    const event = fetchEvent(`${ORIGIN}account`);
    r.handle(event);
    expect(event.responded).toBeNull();
    await r.warm('/account');
    expect(h.network).toEqual([]);
  });

  it('§6.8 a record with no chunk falls to the network without throwing', async () => {
    const h = harness();
    const r = router(h);
    await r.warm('/orphan'); // nothing to warm: there is no chunk
    const event = fetchEvent(`${ORIGIN}orphan`);
    r.handle(event);
    expect(event.responded).toBeNull();
    await Promise.all(event.waits);
    expect(h.network).toEqual([]);
  });
});

/**
 * BUG-01 §6.1–§6.8: what `install` precaches, `fetch` serves. The shell is IDENTITY —
 * exact URLs, evaluated before any resource class — and it has exactly one policy.
 */
describe('createRouter — the shell has a policy (BUG-01)', () => {
  const SHELL = ['/fudic-main.js', '/fudic-routes.json'];
  const ASSETS = [{ pattern: '/assets/**', policy: 'cache-first' as const, ttl: null }];

  /** A router that knows the shell, plus one ordinary resource class. */
  const shellRouter = (h: ReturnType<typeof harness>, extra: Record<string, unknown> = {}) =>
    router(h, { shell: SHELL, resources: ASSETS, ...extra });

  /** Simulate the `install` precache: the entry lands in `shell-<build>`. */
  const precache = (h: ReturnType<typeof harness>, path: string, body: string): Promise<void> =>
    h.stores.shell.put(`${ORIGIN}${path}`, new Response(body));

  it('§6.1 serves a precached shell entry from `shell`, without touching the network', async () => {
    const h = harness();
    await precache(h, 'fudic-main.js', 'main()');
    const event = fetchEvent(`${ORIGIN}fudic-main.js`, { mode: 'no-cors' });
    shellRouter(h).handle(event);
    expect(event.responded).not.toBeNull();
    expect(await (await event.responded!).text()).toBe('main()');
    expect(h.network).toEqual([]);
  });

  it('§6.2 does not depend on there being resource classes at all', async () => {
    const h = harness();
    await precache(h, 'fudic-main.js', 'main()');
    const event = fetchEvent(`${ORIGIN}fudic-main.js`, { mode: 'no-cors' });
    router(h, { shell: SHELL, resources: [] }).handle(event);
    expect(await (await event.responded!).text()).toBe('main()');
    expect(h.network).toEqual([]);
  });

  it('§6.3 identity beats class: a `/**` rule never captures a shell entry', async () => {
    const h = harness();
    await precache(h, 'fudic-main.js', 'main()');
    const event = fetchEvent(`${ORIGIN}fudic-main.js`, { mode: 'no-cors' });
    shellRouter(h, { resources: [{ pattern: '/**', policy: 'cache-first', ttl: null }] }).handle(event);
    expect(await (await event.responded!).text()).toBe('main()');
    // One cache, one reader: the shell copy is the only copy.
    expect(await h.stores.data.keys()).toEqual([]);
  });

  it('§6.4 a shell entry that is not cached degrades to the network and seals into `shell`', async () => {
    const h = harness();
    h.sources.set(`${ORIGIN}fudic-main.js`, 'main()');
    const event = fetchEvent(`${ORIGIN}fudic-main.js`, { mode: 'no-cors' });
    shellRouter(h).handle(event);
    expect(await (await event.responded!).text()).toBe('main()');
    expect(h.network).toEqual([`${ORIGIN}fudic-main.js`]);
    expect(await h.stores.shell.keys()).toEqual([`${ORIGIN}fudic-main.js`]);
    expect(await h.stores.data.keys()).toEqual([]);
  });

  it('§6.6 leaves a URL alone when it is neither in the shell nor in a class', () => {
    const h = harness();
    const event = fetchEvent(`${ORIGIN}img/a.png`, { mode: 'no-cors' });
    shellRouter(h).handle(event);
    expect(event.responded).toBeNull();
  });

  it('§6.8 the manifest is a shell entry too: from cache, never from the network', async () => {
    const h = harness();
    await precache(h, 'fudic-routes.json', '{"build":"b1"}');
    const event = fetchEvent(`${ORIGIN}fudic-routes.json`, { mode: 'cors' });
    shellRouter(h).handle(event);
    expect(await (await event.responded!).text()).toBe('{"build":"b1"}');
    expect(h.network).toEqual([]);
  });

  it('§6.5 wiring audit: every store of RouterStores has at least one reader', async () => {
    const network: string[] = [];
    const net = async (request: Request): Promise<Response> => {
      network.push(request.url);
      if (request.url.endsWith('sw/c/blog-slug-b1.js')) return new Response(CHUNK_SOURCE);
      if (request.url.endsWith('sw/c/dep-b1.js')) return new Response('exports.v = 1;');
      if (request.url.endsWith('_fudic/data/blog/x')) {
        return framedData('{"data":{"n":42},"layout":{"culture":"gl"}}');
      }
      return new Response('[]');
    };
    const doubles = {
      shell: countingCache(),
      routes: countingCache(),
      pages: countingCache(),
      data: countingCache(),
    };
    const stores: RouterStores = {
      shell: createStore({ cache: doubles.shell.cache, net }),
      routes: createStore({ cache: doubles.routes.cache, net }),
      pages: createStore({ cache: doubles.pages.cache, net }),
      data: createStore({ cache: doubles.data.cache, net }),
    };
    const persisted: ManifestFile = {
      ...FILE,
      routes: FILE.routes.map((route) =>
        route.pattern === '/blog/:slug'
          ? { ...route, page: { cache: 'persist' as const, ttl: null } }
          : route,
      ),
    };
    const r = createRouter({
      table: compileManifest(persisted),
      linker: linkerOver(stores.routes),
      stores,
      origin: ORIGIN,
      net,
      nonce: () => 'n',
      shell: SHELL,
      resources: [{ pattern: '/api/**', policy: 'cache-first', ttl: null }],
    });

    // install → warm → render (persists) → second navigation (serves the persisted page)
    await stores.shell.put(`${ORIGIN}fudic-main.js`, new Response('main()'));
    await r.warm('/blog/x');
    const first = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(first);
    await readAll((await first.responded!).body!);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const second = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(second);
    await (await second.responded!).text();
    // …then a shell resource and a class resource.
    for (const url of [`${ORIGIN}fudic-main.js`, `${ORIGIN}api/items`]) {
      const event = fetchEvent(url, { mode: 'no-cors' });
      r.handle(event);
      await (await event.responded!).text();
    }

    expect(doubles.shell.matches()).toBeGreaterThan(0);
    expect(doubles.routes.matches()).toBeGreaterThan(0);
    expect(doubles.pages.matches()).toBeGreaterThan(0);
    expect(doubles.data.matches()).toBeGreaterThan(0);
  });
});

describe('createRouter — resources, ready and invalidate', () => {
  it('a sw.json pattern is written without the base: /assets/** of an app under /admin/ (finding 20)', async () => {
    const h = harness();
    h.data.set(`${ORIGIN}admin/assets/app.js`, 'app');
    const r = router(h, {
      table: compileManifest({ ...FILE, base: '/admin/' }),
      resources: [{ pattern: '/assets/**', policy: 'cache-first', ttl: null }],
    });
    const inside = fetchEvent(`${ORIGIN}admin/assets/app.js`, { mode: 'no-cors' });
    r.handle(inside);
    expect(await (await inside.responded!).text()).toBe('app');
    // Outside the app, and the base written in the pattern, claim nothing.
    const outside = fetchEvent(`${ORIGIN}assets/app.js`, { mode: 'no-cors' });
    r.handle(outside);
    expect(outside.responded).toBeNull();
    const withBase = router(h, {
      table: compileManifest({ ...FILE, base: '/admin/' }),
      resources: [{ pattern: '/admin/assets/**', policy: 'cache-first', ttl: null }],
    });
    const twice = fetchEvent(`${ORIGIN}admin/assets/app.js`, { mode: 'no-cors' });
    withBase.handle(twice);
    expect(twice.responded).toBeNull();
  });

  it('applies a sw.json resource rule to a non-navigation request', async () => {
    const h = harness();
    h.data.set(`${ORIGIN}api/items`, '[]');
    const r = router(h, {
      resources: [{ pattern: '/api/**', policy: 'cache-first', ttl: null, maxEntries: 10 }],
    });
    const event = fetchEvent(`${ORIGIN}api/items`, { mode: 'cors' });
    r.handle(event);
    expect(await (await event.responded!).text()).toBe('[]');
  });

  it('leaves a non-navigation request alone when no rule matches', () => {
    const h = harness();
    const r = router(h, { resources: [{ pattern: '/api/**', policy: 'cache-first', ttl: null }] });
    const event = fetchEvent(`${ORIGIN}img/a.png`, { mode: 'cors' });
    r.handle(event);
    expect(event.responded).toBeNull();
  });

  it('ready() seeds the page index from the cache, so a recycled SW serves at once', async () => {
    const h = harness();
    // Keyed by the navigation URL, because that is what a render was stored under.
    await h.stores.pages.put(`${ORIGIN}about`, new Response('<html></html>'));
    const r = router(h);
    await r.ready();
    const event = fetchEvent(`${ORIGIN}about`);
    r.handle(event);
    expect(event.responded).not.toBeNull();
  });

  it('ready() also seeds the warmed templates, so a recycled SW renders a route it already holds', async () => {
    const h = harness();
    const first = router(h);
    await first.warm('/about');
    await first.warm('/blog/x'); // a template with a dep: the dep must be on disk too
    // A new worker over the same caches: nothing warmed in THIS session, the chunks on disk.
    const r = router(h);
    await r.ready();
    for (const path of ['about', 'blog/x']) {
      const event = fetchEvent(`${ORIGIN}${path}`);
      r.handle(event);
      expect(event.responded).not.toBeNull();
    }
  });

  it("defaults its base to the Service Worker's own location", async () => {
    const h = harness();
    // Without `origin` the router resolves manifest paths against `location.href` — the
    // SW script URL. Node has no `location`, hence the fallback the other tests exercise.
    vi.stubGlobal('location', { href: 'https://stub.test/fudic-sw.js' });
    try {
      const r = createRouter({
        table: compileManifest(FILE),
        linker: linkerOver(h.stores.routes),
        stores: h.stores,
        net: h.net,
      });
      await r.warm('/about');
      expect(h.network).toEqual(['https://stub.test/sw/c/about-b1.js']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a page that cannot be persisted still gets served', async () => {
    // `persist` is memoization. If the write fails — quota, a cache deleted underneath —
    // the render the user is waiting for must not be affected.
    const h = harness();
    const failing: RouterStores = {
      ...h.stores,
      pages: createStore({
        cache: {
          match: async () => undefined,
          put: async () => {
            throw new Error('QuotaExceededError');
          },
          delete: async () => false,
          keys: async () => [],
        } as unknown as Cache,
        net: h.net,
      }),
    };
    const r = persistRouter({ ...h, stores: failing });
    await r.warm('/blog/x');
    const event = fetchEvent(`${ORIGIN}blog/x`);
    r.handle(event);
    expect(await readAll((await event.responded!).body!)).toContain('x:42');
    await settle();
  });

  it('warm is idempotent and ignores routes it does not own', async () => {
    const h = harness();
    const r = router(h);
    await r.warm('/blog/x');
    await r.warm('/blog/y');
    await r.warm('/account');
    await r.warm('/nope');
    expect(h.network.filter((u) => u.endsWith('blog-slug-b1.js'))).toHaveLength(1);
  });
});

/** SDD-17 §4.7: the page orders BY TAG, and the manifest says what that tag drags along. */
describe('createRouter.warmHydration — the hydration chunks', () => {
  const ASSETS = [{ pattern: '/assets/**', policy: 'cache-first' as const, ttl: null }];
  const CHUNK = `${ORIGIN}assets/h/app-counter-b1.js`;
  const SHARED = `${ORIGIN}assets/element-DUSE73WP.js`;
  /** The same build, with the client pass having shared code between components. */
  const HYDRATING: ManifestFile = {
    ...FILE,
    hydrate: { 'app-counter': ['assets/element-DUSE73WP.js'] },
  };

  function withChunks(): ReturnType<typeof harness> {
    const h = harness();
    h.sources.set(CHUNK, 'import "../element-DUSE73WP.js";');
    h.sources.set(SHARED, 'export const t = 1;');
    return h;
  }

  function hydratingRouter(h: ReturnType<typeof harness>, extra: Record<string, unknown> = {}): Router {
    return createRouter({
      table: compileManifest(HYDRATING),
      linker: linkerOver(h.stores.routes),
      stores: h.stores,
      origin: ORIGIN,
      net: h.net,
      resources: ASSETS,
      ...extra,
    });
  }

  it('warms a locale’s chunk by the name its URL carries (SDD-58 §4.6)', async () => {
    const h = harness();
    const enChunk = `${ORIGIN}assets/h/en/app-counter-b1.js`;
    h.sources.set(enChunk, 'import "../../element-DUSE73WP.js";');
    h.sources.set(SHARED, 'export const t = 1;');
    const r = createRouter({
      table: compileManifest({ ...FILE, hydrate: { 'en/app-counter': ['assets/element-DUSE73WP.js'] } }),
      linker: linkerOver(h.stores.routes),
      stores: h.stores,
      origin: ORIGIN,
      net: h.net,
      resources: ASSETS,
    });

    expect(await r.warmHydration(['app-counter'], ['/assets/h/en/app-counter-b1.js'])).toEqual(['app-counter']);
    expect(h.network).toEqual([enChunk, SHARED]);
  });

  it('a URL that is no hydration chunk warms by the tag', async () => {
    const h = withChunks();
    expect(await hydratingRouter(h).warmHydration(['app-counter'], ['/elsewhere.js'])).toEqual(['app-counter']);
    expect(h.network).toEqual([CHUNK, SHARED]);
  });

  it('deposits the chunk AND what it imports, where the fetch handler will read them', async () => {
    const h = withChunks();
    const r = hydratingRouter(h);

    expect(await r.warmHydration(['app-counter'])).toEqual(['app-counter']);
    expect(h.network).toEqual([CHUNK, SHARED]);

    // The point of the whole function: the first interaction pays no network, for the
    // component's chunk NOR for the framework code it imports.
    for (const url of [CHUNK, SHARED]) {
      const event = fetchEvent(url, { mode: 'cors' });
      r.handle(event);
      await event.responded;
    }
    expect(h.network).toEqual([CHUNK, SHARED]);
  });

  it('is the second layer of idempotence: a repeated order costs no network', async () => {
    const h = withChunks();
    const r = hydratingRouter(h);

    await r.warmHydration(['app-counter']);
    expect(await r.warmHydration(['app-counter'])).toEqual(['app-counter']);

    expect(h.network).toHaveLength(2);
  });

  it('a tag the manifest knows nothing about is just its own chunk', async () => {
    const h = harness();
    h.sources.set(`${ORIGIN}assets/h/app-toggle-b1.js`, 'export {};');
    const r = hydratingRouter(h);

    expect(await r.warmHydration(['app-toggle'])).toEqual(['app-toggle']);
    expect(h.network).toEqual([`${ORIGIN}assets/h/app-toggle-b1.js`]);
  });

  it('does not warm what it would not serve either', async () => {
    const h = withChunks();
    const r = hydratingRouter(h, {
      resources: [{ pattern: '/api/**', policy: 'cache-first', ttl: null }],
    });

    expect(await r.warmHydration(['app-counter'])).toEqual([]);
    expect(h.network).toEqual([]);
  });

  describe('the published runtime the chunk imports (SDD-45 §4.3, BUG-53 §4.2)', () => {
    const ELEMENT = `${ORIGIN}_fudic/0.0.1/core/element.js`;
    const EFFECT = `${ORIGIN}_fudic/0.0.1/core/effect.js`;
    /** The build lists the pieces after the shared chunks, by their published URL. */
    const WITH_PIECES: ManifestFile = {
      ...FILE,
      hydrate: { 'app-counter': ['/_fudic/0.0.1/core/element.js', '/_fudic/0.0.1/core/effect.js'] },
    };

    function withRuntime(h: ReturnType<typeof harness>, net = h.net) {
      const { cache, fake } = fakeCache();
      const runtime = { prefix: '/_fudic/', store: createStore({ cache, net }) };
      const r = createRouter({
        table: compileManifest(WITH_PIECES),
        linker: linkerOver(h.stores.routes),
        stores: h.stores,
        origin: ORIGIN,
        net: h.net,
        resources: ASSETS,
        runtime,
      });
      return { r, fake };
    }

    it('deposits the pieces the manifest lists into the runtime cache, reading no bytes', async () => {
      const h = harness();
      // The chunk's bytes name a piece the manifest does not: it is NOT followed. The worker
      // asks for what the build listed and reads the code of nothing it deposits.
      h.sources.set(CHUNK, 'import{x}from"/_fudic/0.0.1/core/live.js";');
      h.sources.set(ELEMENT, 'export const E=1;');
      h.sources.set(EFFECT, 'export const effect = 1;');
      const { r, fake } = withRuntime(h);

      expect(await r.warmHydration(['app-counter'])).toEqual(['app-counter']);
      expect([...fake.entries.keys()].toSorted()).toEqual([EFFECT, ELEMENT]);

      // And the gesture then pays nothing for them.
      for (const url of [ELEMENT, EFFECT]) {
        const event = fetchEvent(url, { mode: 'cors' });
        r.handle(event);
        await event.responded;
      }
      expect(h.network.toSorted()).toEqual([CHUNK, EFFECT, ELEMENT].toSorted());
    });

    it('asks for every file of the graph before any of them has landed', async () => {
      const h = harness();
      h.sources.set(CHUNK, 'export {};');
      h.sources.set(ELEMENT, 'export const E=1;');
      h.sources.set(EFFECT, 'export const effect = 1;');
      // Nothing answers until all three have been asked for: a warm that waited for one file
      // before asking for the next would never finish.
      const asked: string[] = [];
      let release = (): void => {};
      const all = new Promise<void>((resolve) => {
        release = resolve;
      });
      const gated = async (request: Request): Promise<Response> => {
        asked.push(request.url);
        if (asked.length === 3) release();
        await all;
        return h.net(request);
      };
      const { cache } = fakeCache();
      const r = createRouter({
        table: compileManifest(WITH_PIECES),
        linker: linkerOver(h.stores.routes),
        stores: { ...h.stores, data: createStore({ cache: fakeCache().cache, net: gated }) },
        origin: ORIGIN,
        net: h.net,
        resources: ASSETS,
        runtime: { prefix: '/_fudic/', store: createStore({ cache, net: gated }) },
      });

      expect(await r.warmHydration(['app-counter'])).toEqual(['app-counter']);
      expect(asked.toSorted()).toEqual([CHUNK, EFFECT, ELEMENT].toSorted());
    });

    it('a piece that did not land leaves the tag unwarmed', async () => {
      const h = harness();
      h.sources.set(CHUNK, 'export {};');
      h.sources.set(EFFECT, 'export const effect = 1;');
      const { r } = withRuntime(h);
      // `element.js` has no source: a 404, which the Store refuses to keep.
      expect(await r.warmHydration(['app-counter'])).toEqual([]);
    });
  });

  it('reports nothing for a tag whose graph did not land whole', async () => {
    const h = harness(); // the chunk is there, its shared import is not
    h.sources.set(CHUNK, 'import "../element-DUSE73WP.js";');
    const offline: RouterStores = {
      ...h.stores,
      data: createStore({
        cache: fakeCache().cache,
        net: async (request: Request): Promise<Response> => {
          if (request.url === SHARED) throw new Error('offline');
          return h.net(request);
        },
      }),
    };
    const r = hydratingRouter(h, { stores: offline });

    // Half a graph in cache still pays network on the first interaction, so it is not a
    // warm and it is not reported as one. And nothing here throws: warm is optimization.
    expect(await r.warmHydration(['app-counter'])).toEqual([]);
  });
});

/**
 * SDD-45 §4.5.1: the published runtime is cached AS IT IS ASKED FOR, and never up front.
 *
 * Everything under the prefix is immutable by construction — the URL carries the framework
 * version — so the policy is `cache-first` with no TTL and the entry is written the first
 * time a page asks for it. The store is the origin's SHARED one, `fudic-runtime-<version>`,
 * which is the whole point of the SDD: two applications of an origin download the framework
 * once between them.
 */
describe('createRouter — the published runtime (SDD-45)', () => {
  const PREFIX = '/_fudic/';
  const PIECE = `${ORIGIN}_fudic/0.0.1/core/hydrate.js`;

  /** The shared runtime cache of the origin, and a handle on what landed in it. */
  function runtimeStore(h: ReturnType<typeof harness>): {
    readonly runtime: { readonly prefix: string; readonly store: Store };
    readonly fake: ReturnType<typeof fakeCache>['fake'];
  } {
    const { cache, fake } = fakeCache();
    return {
      runtime: { prefix: PREFIX, store: createStore({ cache, net: h.net }) },
      fake,
    };
  }

  it('serves a piece cache-first from ITS cache, and writes the entry on the first ask', async () => {
    const h = harness();
    h.sources.set(PIECE, 'export const hydrate = 1;');
    const { runtime, fake } = runtimeStore(h);
    const r = router(h, { runtime });

    // First ask: nothing cached, so it costs the network once and seals.
    const first = fetchEvent(PIECE, { mode: 'no-cors' });
    r.handle(first);
    expect(await (await first.responded!).text()).toBe('export const hydrate = 1;');
    expect(h.network).toEqual([PIECE]);
    expect([...fake.entries.keys()]).toEqual([PIECE]);

    // Second ask: read from the cache, and no TTL to make it expire. The version is in the
    // URL, so the bytes behind it never change.
    const second = fetchEvent(PIECE, { mode: 'no-cors' });
    r.handle(second);
    expect(await (await second.responded!).text()).toBe('export const hydrate = 1;');
    expect(h.network).toEqual([PIECE]);
  });

  it('goes BEFORE the resource classes, so a deploy cannot purge the runtime', async () => {
    const h = harness();
    h.sources.set(PIECE, 'export const hydrate = 1;');
    const { runtime, fake } = runtimeStore(h);
    // A `/**` class written by hand in `sw.json` would send these to `data-<app>-<build>`,
    // which is purged on every deploy — and the one property this cache has is that it is
    // not. So the prefix is answered first, and the class never sees the request.
    const r = router(h, {
      runtime,
      resources: [{ pattern: '/**', policy: 'cache-first' as const, ttl: null }],
    });

    const event = fetchEvent(PIECE, { mode: 'no-cors' });
    r.handle(event);
    await event.responded;

    expect([...fake.entries.keys()]).toEqual([PIECE]);
    expect(await h.stores.data.keys()).toEqual([]);
  });

  it('leaves alone what lives under the prefix and is not a piece: data, calls, the marker (BUG-56)', async () => {
    const h = harness();
    const { runtime, fake } = runtimeStore(h);
    const r = router(h, { runtime });
    // The same `/_fudic/` and nothing versioned after it: a page's data and a GET call answer
    // something new each time, and the runtime cache never expires anything.
    for (const url of [`${ORIGIN}_fudic/data/usuarios`, `${ORIGIN}_fudic/fn/routes/usuarios/search`, `${ORIGIN}_fudic/marker/app`]) {
      const event = fetchEvent(url, { mode: 'cors' });
      r.handle(event);
      expect(event.responded).toBeNull();
    }
    await r.keepRuntime([`${ORIGIN}_fudic/data/usuarios`]);
    expect([...fake.entries.keys()]).toEqual([]);
    expect(h.network).toEqual([]);
  });

  it('is the router of before for an application that links no published runtime', () => {
    const h = harness();
    // Dev, or a project without one. Nothing here changes: the piece URL is just a resource
    // with no rule, and the router does not touch it.
    const event = fetchEvent(PIECE, { mode: 'no-cors' });
    router(h).handle(event);
    expect(event.responded).toBeNull();
  });
});

/**
 * SDD-45 §4.5.1: the one load a Service Worker cannot intercept — its own first one.
 *
 * A worker installs during that load and claims at the end of it, so everything the page
 * fetched went past it. The page reports what it used and the worker keeps it, which costs a
 * read of the browser's own HTTP cache. It is a KEEP and not a warm: these bytes are already
 * on the machine.
 */
describe('createRouter.keepRuntime (SDD-45)', () => {
  const PREFIX = '/_fudic/';
  const PIECE = `${ORIGIN}_fudic/0.0.1/core/hydrate.js`;

  function runtimeStore(h: ReturnType<typeof harness>, net = h.net): {
    readonly runtime: { readonly prefix: string; readonly store: Store };
    readonly fake: ReturnType<typeof fakeCache>['fake'];
  } {
    const { cache, fake } = fakeCache();
    return { runtime: { prefix: PREFIX, store: createStore({ cache, net }) }, fake };
  }

  it('keeps the pieces the page reports, and is idempotent', async () => {
    const h = harness();
    h.sources.set(PIECE, 'export const hydrate = 1;');
    const { runtime, fake } = runtimeStore(h);
    const r = router(h, { runtime });

    await r.keepRuntime([PIECE]);
    expect([...fake.entries.keys()]).toEqual([PIECE]);
    expect(h.network).toEqual([PIECE]);

    // Said twice, kept once: the second notice reads the cache it just wrote.
    await r.keepRuntime([PIECE]);
    expect(h.network).toEqual([PIECE]);
  });

  it('with no origin and no `location`, resolves what it is told against a placeholder origin', async () => {
    const h = harness();
    const { runtime } = runtimeStore(h);
    vi.stubGlobal('location', undefined);
    try {
      const r = createRouter({ table: compileManifest(FILE), linker: linkerOver(h.stores.routes), stores: h.stores, net: h.net, runtime });
      await r.keepRuntime(['/_fudic/0.0.1/core/hydrate.js']);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(h.network).toEqual(['http://fudic.invalid/_fudic/0.0.1/core/hydrate.js']);
  });

  it('checks the page word against the prefix instead of taking it', async () => {
    const h = harness();
    const { runtime, fake } = runtimeStore(h);
    const r = router(h, { runtime });

    // A message can name any URL, and this cache is shared by the whole origin: what a
    // worker writes into it must be a piece of the published runtime and nothing else.
    await r.keepRuntime([`${ORIGIN}assets/app-abc123.js`, 'https://elsewhere.test/evil.js']);

    expect([...fake.entries.keys()]).toEqual([]);
    expect(h.network).toEqual([]);
  });

  it('resolves a relative URL before checking it', async () => {
    const h = harness();
    h.sources.set(PIECE, 'export const hydrate = 1;');
    const { runtime, fake } = runtimeStore(h);
    const r = router(h, { runtime });

    await r.keepRuntime(['/_fudic/0.0.1/core/hydrate.js']);
    expect([...fake.entries.keys()]).toEqual([PIECE]);
  });

  it('a piece that did not land is not an error: keeping is an optimisation', async () => {
    const h = harness();
    const { runtime, fake } = runtimeStore(h, async (request: Request): Promise<Response> => {
      if (request.url === PIECE) throw new Error('offline');
      return h.net(request);
    });
    const r = router(h, { runtime });

    // It is fetched on demand later, exactly the way it would have been if this notice had
    // never arrived.
    await expect(r.keepRuntime([PIECE])).resolves.toBeUndefined();
    expect([...fake.entries.keys()]).toEqual([]);
  });

  it('is a no-op for an application that links no published runtime', async () => {
    const h = harness();
    await expect(router(h).keepRuntime([PIECE])).resolves.toBeUndefined();
    expect(h.network).toEqual([]);
  });

  it('keeps a file a cache-first rule of sw.json claims, where that rule reads it; not one of another policy', async () => {
    const h = harness();
    const SHEET = `${ORIGIN}assets/tokens-abc.css`;
    const API = `${ORIGIN}api/people`;
    h.sources.set(SHEET, ':root{}');
    h.sources.set(API, '[]');
    const r = router(h, {
      resources: [
        { pattern: '/assets/**', policy: 'cache-first', ttl: null },
        { pattern: '/api/**', policy: 'network-first', ttl: null },
      ],
    });

    // The page loaded both while the worker was installing: the stylesheet is kept, so the next
    // visit asks nobody for it; what network-first serves would be asked for again anyway.
    await r.keepRuntime([SHEET, API, `${ORIGIN}elsewhere.js`]);
    expect(h.network).toEqual([SHEET]);
    expect((await h.stores.data.keys()).map((key) => new URL(key).pathname)).toEqual(['/assets/tokens-abc.css']);
  });
});

/**
 * SDD-93 §4.2: a route whose render requires a library's render chunk, published under
 * `/_fudic/` and named by its URL in `deps`. Warming the route writes that chunk to the origin's
 * runtime cache, where the next application finds it, and the route's own chunk to `routes`.
 */
describe('createRouter.warm — a library render among the deps (SDD-93)', () => {
  const LIB = `${ORIGIN}_fudic/0.0.0-3f2a91c0/ui/r/ui-card.js`;
  const CARD: ManifestFile = {
    ...FILE,
    routes: [{ pattern: '/card', mode: 'sw', deps: ['dep', '/_fudic/0.0.0-3f2a91c0/ui/r/ui-card.js'] }],
  };

  function setup(net?: (request: Request) => Promise<Response>): {
    readonly h: ReturnType<typeof harness>;
    readonly r: Router;
    readonly shared: ReturnType<typeof fakeCache>['fake'];
  } {
    const h = harness();
    h.sources.set(LIB, 'exports.card = 1;');
    h.sources.set(`${ORIGIN}sw/c/card-b1.js`, CHUNK_SOURCE);
    const { cache, fake } = fakeCache();
    const r = createRouter({
      table: compileManifest(CARD),
      linker: linkerOver(h.stores.routes),
      stores: h.stores,
      origin: ORIGIN,
      net: h.net,
      nonce: () => 'n',
      runtime: { prefix: '/_fudic/', store: createStore({ cache, net: net ?? h.net }) },
    });
    return { h, r, shared: fake };
  }

  it('writes the library chunk to the shared runtime cache, and the app’s own to routes', async () => {
    const { h, r, shared } = setup();
    await r.warm('/card');
    expect([...shared.entries.keys()]).toEqual([LIB]);
    expect(h.network.toSorted()).toEqual([`${ORIGIN}sw/c/card-b1.js`, `${ORIGIN}sw/c/dep-b1.js`, LIB].toSorted());
    // Warm: the next navigation is the worker's.
    const navigation = fetchEvent(`${ORIGIN}card`);
    r.handle(navigation);
    expect(navigation.responded).not.toBeNull();
  });

  it('a second notice while the first is still downloading waits for it: each file once', async () => {
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const { h, r } = setup(async (request) => {
      await gate;
      return h.net(request);
    });
    const one = r.warm('/card');
    const two = r.warm('/card');
    open();
    await Promise.all([one, two]);
    // The library chunk went out once, and so did every file of the template.
    expect(h.network.filter((url) => url === LIB)).toHaveLength(1);
    expect(h.network.filter((url) => url.endsWith('/sw/c/card-b1.js'))).toHaveLength(1);
    // And once it is warm, a third notice asks for nothing.
    const before = h.network.length;
    await r.warm('/card');
    expect(h.network).toHaveLength(before);
  });
});
