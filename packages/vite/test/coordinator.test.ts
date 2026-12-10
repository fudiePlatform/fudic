/**
 * The coordinator (SDD-45 §4.4): one module per route, naming the pieces that route needs.
 *
 * These are the assertions that used to live on `emitMainBootstrap` — the app-wide bootstrap
 * the coordinator replaced — moved here rather than deleted, because what they check is not
 * about that function: it is that the startup installs hydration whatever the Service Worker
 * does, that it picks ONE warm channel and ships only that one, that a build derives the
 * chunk URL and a dev does not, and that the injector is not so much as named by a route that
 * does not inject. Four properties, the same four, now owned by this generator.
 */

import { describe, expect, it } from 'vitest';

import { coordinatorFor, GRAPH_TOKEN, GRAPH_TOKEN_RE, graphToken, type CoordinatorParams } from '../src/coordinator.js';
import { BUILD_TOKEN } from '../src/constants.js';
import { createUrlResolver, hydrateNameOf } from '@fudic/transport';

/**
 * The pieces as DEV names them: package specifiers and the names the source exports, which is
 * what §4.15 says the coordinator uses where nothing is published.
 */
const devPieces = (hasWorker: boolean): CoordinatorParams['pieces'] => ({
  hydrate: { from: '@fudic/core', name: 'installHydration' },
  warm: hasWorker
    ? { from: '@fudic/core', name: 'createServiceWorkerWarmChannel' }
    : { from: '@fudic/core', name: 'createPreloadWarmChannel' },
  di: { from: '@fudic/di/page', name: 'installPage' },
  urls: { from: '@fudic/transport', name: 'createUrlResolver' },
  parts: { from: '@fudic/core', name: 'readParts' },
});

const built = (opts: { base?: string; hasWorker?: boolean; injects?: boolean } = {}): string => {
  const coordinator = coordinatorFor(
    { hydrates: true, injects: opts.injects ?? false },
    {
      chunks: { mode: 'build', base: opts.base ?? '/' },
      pieces: devPieces(opts.hasWorker ?? false),
    },
  );
  return coordinator?.source ?? '';
};

const inDev = (opts: { hasWorker?: boolean; injects?: boolean } = {}): string => {
  const coordinator = coordinatorFor(
    { hydrates: true, injects: opts.injects ?? false },
    { chunks: { mode: 'dev', urlPrefix: '/@fudic/h/' }, pieces: devPieces(opts.hasWorker ?? false) },
  );
  return coordinator?.source ?? '';
};

describe('the coordinator', () => {
  it('no longer registers the worker: that half moved out (BUG-31 T2)', () => {
    const code = built({ hasWorker: true });
    expect(code).not.toContain('registerRenderServiceWorker');
    expect(code).not.toContain('notifyLocation');
    expect(code).not.toContain('new Worker'); // the WW is gone for good
    // What it still reads from the worker is the warm channel, and only that: the page that
    // knows how it was emitted is this one.
    expect(code).toContain(
      'import { installHydration as $hydrate, createServiceWorkerWarmChannel as $warm } from "@fudic/core";',
    );
  });

  it('SDD-17 §4.7.1 installs the hydration ALWAYS — the Service Worker is what is optional', () => {
    for (const code of [built({ hasWorker: true }), built({ hasWorker: false })]) {
      expect(code).toContain('$hydrate({');
      expect(code).toContain('root: document,');
      expect(code).toContain('resolveChunk: $chunk,');
    }
    // What used to be an `export {};` — and therefore no hydration at all — for three
    // quarters of the real cases: no `sw.json`, `pnpm dev`, an uncontrolled first load.
    const without = built({ hasWorker: false });
    expect(without).not.toContain('serviceWorker');
    expect(without).not.toContain('registerRenderServiceWorker');
  });

  it('in a build the chunk URL is derived, with the build id substituted like the worker’s', () => {
    const code = built({ base: '/app/' });
    expect(code).toContain(`$resolver("/app/", "${BUILD_TOKEN}")`);
    expect(code).toContain('const $chunk = (tag) => $urls.hydrateUrl(tag);');
    // No map from tag to URL, here or anywhere (SDD-17 §4.6).
    expect(code).not.toContain('fud-chunks');
  });

  it('SDD-17 §4.7.1 picks the warm channel here, once, and ships only that one', () => {
    const withWorker = built({ hasWorker: true });
    const without = inDev({ hasWorker: false });

    expect(withWorker).toContain('createServiceWorkerWarmChannel as $warm');
    expect(withWorker).toContain('warm: $warm(),');
    expect(withWorker).not.toContain('createPreloadWarmChannel');

    // No worker — no `sw.json`, `pnpm dev`, an insecure context — and the page still warms:
    // `modulepreload` fetches and parses without evaluating, so the invariant holds.
    expect(without).toContain('createPreloadWarmChannel as $warm');
    expect(without).toContain('warm: $warm(),');
    expect(without).not.toContain('createServiceWorkerWarmChannel');
  });

  it('in dev it is the dev server’s per-tag URL, and no build id exists at all', () => {
    const code = inDev();
    // Absolute: Vite's dev import analysis decorates a root-relative dynamic specifier with
    // `?import` and leaves an absolute URL alone, so this is what keeps the URL the warm
    // preloads and the URL the import asks for one and the same (SDD-17 §4.7.1).
    expect(code).toContain('const $prefix = new URL("/@fudic/h/", document.baseURI).href;');
    expect(code).toContain("const $chunk = (tag) => $prefix + tag + '.js';");
    expect(code).not.toContain(BUILD_TOKEN);
    // A dev page with no worker needs nothing from the transport package.
    expect(code).not.toContain('@fudic/transport');
  });

  it('rebuilds the container tree from the published map, handed to hydration as `inject`', () => {
    const code = built({ injects: true });

    expect(code).toContain('import { installPage as $di } from "@fudic/di/page";');
    // The map and the seed are read by the runtime, into memory with the rest of the blocks
    // (SDD-70 §4.4): the coordinator no longer reads the DOM. Handed over, never awaited in
    // front of the install — the capturer has to be listening from the first millisecond.
    expect(code).not.toContain('getElementById');
    expect(code).toContain('inject: (map, seed) => $di({ map, resolveChunk: $chunk, seed }),');
    expect(code).not.toMatch(/^await /mu);
  });

  it('names the reader of parts only for a route that goes out in parts (SDD-70 §4.5)', () => {
    const params: CoordinatorParams = { chunks: { mode: 'build', base: '/' }, pieces: devPieces(false) };
    const parted = coordinatorFor({ hydrates: true, injects: false, parted: true }, params)!.source;
    expect(parted).toContain('readParts as $parts');
    expect(parted).toContain('parts: $parts,');
    const whole = coordinatorFor({ hydrates: true, injects: false }, params)!.source;
    expect(whole).not.toContain('$parts');
  });

  it('does not so much as name the injector when the route does not inject', () => {
    const code = built({ injects: false });

    expect(code).not.toContain('@fudic/di');
    expect(code).not.toContain('fud-ioc');
    expect(code).not.toContain('$di');
  });

  it('a route with nothing to hydrate has no coordinator: no file and no tag', () => {
    expect(
      coordinatorFor(
        { hydrates: false, injects: false },
        { chunks: { mode: 'build', base: '/' }, pieces: devPieces(false) },
      ),
    ).toBeNull();
  });

  it('is named by its content: the same needs produce the same file', () => {
    const params: CoordinatorParams = {
      chunks: { mode: 'build', base: '/' },
      pieces: devPieces(true),
    };
    const one = coordinatorFor({ hydrates: true, injects: false }, params);
    const same = coordinatorFor({ hydrates: true, injects: false }, params);
    const other = coordinatorFor({ hydrates: true, injects: true }, params);

    expect(one?.name).toBe(same?.name);
    expect(one?.name).not.toBe(other?.name);
  });
});

/**
 * BUG-53 §4.3: with no worker the coordinator hands the preload channel the graph of each
 * chunk, read off the manifest. Run, not read: the generated module is evaluated against the
 * real resolver and graph reader, with `fetch` and the channel stood in for.
 */
describe('the graph of a build with no worker', () => {
  const PAGE = 'https://app.test/usuarios';
  const params = (embedsGraph?: boolean): CoordinatorParams => ({
    chunks: { mode: 'build', base: '/', ...(embedsGraph === undefined ? {} : { embedsGraph }) },
    pieces: devPieces(false),
  });

  /** Evaluate a coordinator and return the `graph` it handed the channel, if any. */
  function run(source: string, fetch: () => never): ((url: string) => Promise<readonly string[]>) | undefined {
    let handed: { graph?: (url: string) => Promise<readonly string[]> } | undefined;
    const body = source.replace(/^import .*$/gmu, '');
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    new Function('$hydrate', '$warm', '$resolver', '$nameOf', 'fetch', 'document', body)(
      () => undefined,
      (config?: typeof handed) => {
        handed = config;
        return {};
      },
      createUrlResolver,
      hydrateNameOf,
      fetch,
      { baseURI: PAGE },
    );
    return handed?.graph;
  }

  const chunk = (tag: string): string => `/assets/h/${tag}-${BUILD_TOKEN}.js`;
  const neverFetched = (): never => {
    throw new Error('the page never asks for the manifest');
  };

  it('carries the graph of the tags its route warms, and never asks for the manifest', async () => {
    const source = coordinatorFor({ hydrates: true, injects: false, warms: ['app-solo', 'user-form'] }, params(true))!.source;
    // The placeholder names the tags; the build replaces it with their graph.
    expect(source).toContain(graphToken(['app-solo', 'user-form']));
    expect(source).not.toContain('fudic-routes.json');
    const filled = source.replace(GRAPH_TOKEN_RE, () =>
      JSON.stringify(JSON.stringify({ 'user-form': ['/assets/fudic_http-x.js', '/_fudic/0.0.1-ab/forms/wiring.js'] })),
    );
    const graph = run(filled, neverFetched)!;

    expect(await graph(chunk('user-form'))).toEqual(['/assets/fudic_http-x.js', '/_fudic/0.0.1-ab/forms/wiring.js']);
    // A tag the graph has no entry for, and a URL that is no chunk at all.
    expect(await graph(chunk('app-solo'))).toEqual([]);
    expect(await graph('/elsewhere.js')).toEqual([]);
  });

  it('a different set of tags is a different coordinator', () => {
    const one = coordinatorFor({ hydrates: true, injects: false, warms: ['a-x'] }, params(true))!;
    const two = coordinatorFor({ hydrates: true, injects: false, warms: ['a-y'] }, params(true))!;
    expect(one.name).not.toBe(two.name);
  });

  it('criterion 10: nothing to warm, no table, no warm piece, no nameOf and no channel', () => {
    for (const facts of [
      { hydrates: true, injects: false },
      { hydrates: true, injects: false, warms: [] },
    ]) {
      const source = coordinatorFor(facts, params(true))!.source;
      expect(source).not.toContain(GRAPH_TOKEN);
      expect(source).not.toContain('$graphs');
      expect(source).not.toContain('$warm');
      expect(source).not.toContain('hydrateNameOf');
      expect(source).not.toContain('warm:');
      let handed: Record<string, unknown> | undefined;
      const body = source.replace(/^import .*$/gmu, '');
      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      new Function('$hydrate', '$resolver', 'document', body)(
        (options: Record<string, unknown>) => {
          handed = options;
        },
        createUrlResolver,
        { baseURI: PAGE },
      );
      // `install` gets the null channel: no `warm` at all.
      expect(handed).toBeDefined();
      expect(handed).not.toHaveProperty('warm');
    }
  });

  it('criterion 11: the runtime pieces under "*" reach the channel once, apart from each tag', async () => {
    const source = coordinatorFor({ hydrates: true, injects: false, warms: ['ui-nav'] }, params(true))!.source;
    let handed: { graph?: (url: string) => Promise<readonly string[]>; runtime?: readonly string[] } | undefined;
    const filled = source.replace(GRAPH_TOKEN_RE, () =>
      JSON.stringify(JSON.stringify({ '*': ['/_fudic/0.0.1-ab/core/element.js'], 'ui-nav': ['/assets/shared-x.js'] })),
    );
    const body = filled.replace(/^import .*$/gmu, '');
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    new Function('$hydrate', '$warm', '$resolver', '$nameOf', 'fetch', 'document', body)(
      () => undefined,
      (config?: typeof handed) => {
        handed = config;
        return {};
      },
      createUrlResolver,
      hydrateNameOf,
      neverFetched,
      { baseURI: PAGE },
    );
    expect(handed?.runtime).toEqual(['/_fudic/0.0.1-ab/core/element.js']);
    expect(await handed!.graph!(chunk('ui-nav'))).toEqual(['/assets/shared-x.js']);

    // A table with no "*" (no tag loads a piece) hands an empty list.
    const bare = source.replace(GRAPH_TOKEN_RE, () => JSON.stringify(JSON.stringify({})));
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    new Function('$hydrate', '$warm', '$resolver', '$nameOf', 'fetch', 'document', bare.replace(/^import .*$/gmu, ''))(
      () => undefined,
      (config?: typeof handed) => {
        handed = config;
        return {};
      },
      createUrlResolver,
      hydrateNameOf,
      neverFetched,
      { baseURI: PAGE },
    );
    expect(handed?.runtime).toEqual([]);
  });

  it('criterion 9: without a graph to carry — dev, or a worker — the channel gets none', () => {
    const source = coordinatorFor({ hydrates: true, injects: false, warms: ['a-x'] }, params())!.source;
    expect(source).not.toContain('$graph');
    expect(source).not.toContain(GRAPH_TOKEN);
    expect(run(source, neverFetched)).toBeUndefined();
  });
});
