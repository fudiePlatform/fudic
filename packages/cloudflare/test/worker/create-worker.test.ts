/**
 * SDD-92 §4.5, criterion 30: the Worker of a group, in `workerd`. Each request goes to the app whose
 * `base` is the longest that starts its path; the servers and their modules are made at start; a
 * page that kept its nonce token is read from `ASSETS`; the secret comes from `process.env`; uploads
 * wait in R2; and `FUD1604` is never said, since in a Worker `request.url` is already the public one.
 */

import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FunctionsOptions, RenderModule, ServerApp } from '@fudic/server';
import { createWorker, type AppModule, type AssetsLike, type R2BucketLike } from '../../src/worker/index.js';

const bucket = env['FUDIC_UPLOADS'] as R2BucketLike;

const HEADERS = { page: { 'Referrer-Policy': 'no-referrer' }, sw: {}, assets: [] };

const streamOf = (text: string): ReadableStream<Uint8Array> => new Blob([text]).stream();

/** A page module that paints `text`. */
const painting = (text: string): RenderModule => ({ render: () => streamOf(`<p>${text}</p>`) }) as unknown as RenderModule;

interface Spec {
  readonly base: string;
  readonly routes?: readonly { readonly pattern: string; readonly renders: boolean; readonly text?: string }[];
  readonly locales?: readonly string[];
  readonly uploads?: boolean;
  readonly config?: AppModule['config'];
}

/** An app module as `server.mjs` gives it, with what it is asked written down. */
function appModule(spec: Spec, seen: { modules: string[]; errorPages: (string | undefined)[]; functions: FunctionsOptions[]; prerendered: ((p: string) => Promise<string | null>)[] }): AppModule {
  return {
    base: spec.base,
    config: spec.config ?? {},
    ...(spec.uploads === undefined ? {} : { uploads: spec.uploads }),
    createApp: (io) => {
      seen.prerendered.push(io.prerendered);
      const routes = (spec.routes ?? []).map((r) => ({ pattern: r.pattern, renders: r.renders, hints: async () => [] }));
      const app: ServerApp = {
        base: spec.base,
        locales: spec.locales ?? [],
        headers: HEADERS,
        routes: () => routes,
        module: async (pattern) => {
          seen.modules.push(`${spec.base}${pattern}`);
          return painting(spec.routes!.find((r) => r.pattern === pattern)!.text ?? pattern);
        },
        errorPage: async (locale) => {
          seen.errorPages.push(locale);
          return null;
        },
        prerendered: io.prerendered,
        functions: (options) => {
          seen.functions.push(options);
          return async (request) => (new URL(request.url).pathname.endsWith('/_fudic/csrf') ? new Response('csrf') : null);
        },
      };
      return app;
    },
  };
}

const fresh = () => ({ modules: [] as string[], errorPages: [] as (string | undefined)[], functions: [] as FunctionsOptions[], prerendered: [] as ((p: string) => Promise<string | null>)[] });

const page = (url: string, headers: Record<string, string> = {}): Request => new Request(url, { headers: { accept: 'text/html', ...headers } });

afterEach(() => {
  vi.restoreAllMocks();
  delete (globalThis as { process?: { env?: Record<string, string> } }).process!.env!['FUDIC_SECRET'];
});

describe('createWorker', () => {
  it('each request to the app of the longest base; what none answers, its 404', async () => {
    const seen = fresh();
    const worker = createWorker(
      [
        appModule({ base: '/', routes: [{ pattern: '/', renders: true, text: 'site' }] }, seen),
        appModule({ base: '/admin/', routes: [{ pattern: '/', renders: true, text: 'admin' }] }, seen),
      ],
      {},
    );
    await worker.ready;
    expect(await (await worker.fetch(page('https://x.dev/'))).text()).toContain('<p>site</p>');
    expect(await (await worker.fetch(page('https://x.dev/admin/'))).text()).toContain('<p>admin</p>');
    // `/admin` is the admin app's too.
    const bare = await worker.fetch(page('https://x.dev/admin'));
    expect(bare.status).not.toBe(200);
    expect(await (await worker.fetch(page('https://x.dev/admin/_fudic/csrf'))).text()).toBe('csrf');
    const missing = await worker.fetch(page('https://x.dev/nada'));
    expect(missing.status).toBe(404);
  });

  it('a path under no base: a plain 404', async () => {
    const worker = createWorker([appModule({ base: '/shop/' }, fresh())], {});
    const response = await worker.fetch(page('https://x.dev/other'));
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await response.text()).toBe('Not Found');
  });

  it('not a page and nothing of the app: the server’s notFound, else the plain 404', async () => {
    const worker = createWorker([appModule({ base: '/' }, fresh())], {});
    const asset = await worker.fetch(new Request('https://x.dev/missing.js'));
    expect(asset.status).toBe(404);
  });

  it('ready: every route it paints, its error page and one per locale, loaded at start', async () => {
    const seen = fresh();
    const worker = createWorker(
      [
        appModule(
          {
            base: '/',
            locales: ['es', 'en'],
            routes: [
              { pattern: '/', renders: true },
              { pattern: '/written', renders: false },
              { pattern: '/live', renders: true },
            ],
          },
          seen,
        ),
      ],
      {},
    );
    await worker.ready;
    expect(seen.modules.sort()).toEqual(['//', '//live']);
    expect(seen.errorPages).toEqual([undefined, 'es', 'en']);
  });

  it('ready also waits for the server code of each route, of the error page and of the functions; a failure of it is not the start’s', async () => {
    const loaded: string[] = [];
    const later = (name: string): Promise<unknown> =>
      new Promise((resolve) => setTimeout(() => resolve(loaded.push(name)), 5));
    const app: ServerApp = {
      base: '/',
      locales: [],
      headers: HEADERS,
      routes: () => [
        { pattern: '/a', renders: true, hints: async () => [] },
        { pattern: '/b', renders: true, hints: async () => [] },
      ],
      module: async (pattern) =>
        pattern === '/a'
          ? ({ ...painting('a'), ready: later('route') } as RenderModule)
          : ({ ...painting('b'), ready: Promise.reject(new Error('a duplicate implementation')) } as RenderModule),
      errorPage: async () => ({ module: { ...painting('error'), ready: later('error page') } as RenderModule, hints: [] }),
      prerendered: async () => null,
      ready: later('functions'),
    };
    const worker = createWorker([{ base: '/', config: {}, createApp: () => app }], {});
    await worker.ready;
    expect(loaded.sort()).toEqual(['error page', 'functions', 'route']);
  });

  it('a page that kept its nonce token is read from ASSETS, under its base; none, or not ok, is null', async () => {
    const asked: string[] = [];
    const assets: AssetsLike = {
      fetch: async (request) => {
        asked.push(request.url);
        return request.url.endsWith('/ok') ? new Response('<p>file</p>') : new Response('no', { status: 404 });
      },
    };
    const seen = fresh();
    createWorker([appModule({ base: '/admin/' }, seen)], { ASSETS: assets });
    const read = seen.prerendered[0]!;
    expect(await read('/ok')).toBe('<p>file</p>');
    expect(await read('/missing')).toBeNull();
    expect(asked).toEqual(['https://assets.invalid/admin/ok', 'https://assets.invalid/admin/missing']);
    const without = fresh();
    createWorker([appModule({ base: '/' }, without)], {});
    expect(await without.prerendered[0]!('/ok')).toBeNull();
  });

  it('the secret from process.env, and R2 only for an app that receives files and a bucket that is there', () => {
    (globalThis as { process: { env: Record<string, string> } }).process.env['FUDIC_SECRET'] = 's3cret';
    const seen = fresh();
    createWorker(
      [appModule({ base: '/', uploads: true }, seen), appModule({ base: '/b/', uploads: false }, seen), appModule({ base: '/c/' }, seen)],
      { FUDIC_UPLOADS: bucket },
    );
    expect(seen.functions.map((f) => f.secret)).toEqual(['s3cret', 's3cret', 's3cret']);
    expect(seen.functions.map((f) => typeof f.spool)).toEqual(['function', 'undefined', 'undefined']);
    expect(seen.functions[0]!.spool!()).toHaveProperty('release');
    delete (globalThis as { process: { env: Record<string, string> } }).process.env['FUDIC_SECRET'];
    const noBucket = fresh();
    createWorker([appModule({ base: '/', uploads: true }, noBucket)], {});
    expect(noBucket.functions[0]).not.toHaveProperty('spool');
    expect(noBucket.functions[0]).not.toHaveProperty('secret');
  });

  it('cookies are Secure, unless FUDIC_SECURE_COOKIES is "false" (fudic preview, over http)', () => {
    const env = (globalThis as { process: { env: Record<string, string> } }).process.env;
    const secure = fresh();
    createWorker([appModule({ base: '/' }, secure)], {});
    expect(secure.functions[0]!.secureCookies).toBe(true);
    env['FUDIC_SECURE_COOKIES'] = 'false';
    try {
      const preview = fresh();
      createWorker([appModule({ base: '/' }, preview)], {});
      expect(preview.functions[0]!.secureCookies).toBe(false);
    } finally {
      delete env['FUDIC_SECURE_COOKIES'];
    }
  });

  it('criterion 30: proxy headers without trustProxy say nothing in a Worker', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const worker = createWorker([appModule({ base: '/', routes: [{ pattern: '/', renders: true }] }, fresh())], {});
    await worker.fetch(page('https://x.dev/', { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'x.dev' }));
    expect(warn).not.toHaveBeenCalled();
  });

  it('the app’s serve config goes to its server', async () => {
    const worker = createWorker([appModule({ base: '/', routes: [{ pattern: '/', renders: true }], config: { trustProxy: true } }, fresh())], {});
    const response = await worker.fetch(page('http://internal/', { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'public.dev' }));
    expect(response.status).toBe(200);
  });
});
