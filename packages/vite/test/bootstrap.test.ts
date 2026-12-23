/**
 * SDD-20 §4.4/§4.6/§4.10: the two bootstraps. There is no Web Worker one any more —
 * a WW cannot render during a navigation, which is the whole point of SDD-20.
 */

import { describe, it, expect } from 'vitest';
import { emitSwBootstrap, emitBootBootstrap } from '../src/bootstrap.js';
import { BUILD_TOKEN } from '../src/constants.js';

describe('emitSwBootstrap', () => {
  const code = emitSwBootstrap({
    manifestUrlExpr: '"/fudic-routes.json"',
    shell: ['/style.css'],
    resources: [{ pattern: '/api/**', policy: 'network-first', ttl: 300_000 }],
    app: 'shop',
    // The published runtime of this origin, cached as it is used (SDD-45 §4.5.1), and the
    // names its §4.9 sweep walks: the family of runtime caches, and this app's mark.
    runtimePrefix: '/_fudic/',
    runtimeCache: 'fudic-runtime-0.0.1',
    runtimeCachePrefix: 'fudic-runtime-',
    runtimeMarker: '/_fudic/marker/shop',
    // Linked, not bundled (§4.10): the worker asks its own cache for the renderer and
    // evaluates it with the linker it already has.
    renderer: '/_fudic/0.0.1/ssr/index.js',
  });

  it('SDD-93 §4.2: the linker reads a /_fudic/ URL from the shared runtime cache, the rest from routes', () => {
    // A library's render chunk lives where the runtime does: the next app of the origin finds it.
    // That it really paints from there is examples/workspace's libreria-publicada.spec.ts.
    expect(code).toContain(
      'runtime !== null && new URL(url, self.location.href).pathname.startsWith(RUNTIME_PREFIX) ? runtime : stores.routes',
    );
    expect(code).toContain("fetchSource: (url) => sourceStore(url).get(url, 'cache-first', null)");
  });

  it('says in its console which page it could not paint, and why', () => {
    expect(code).toMatch(/onError: \(pathname, error\) => console\.error\(`fudic: the Service Worker could not paint \$\{pathname\}[^`]*`, error\)/u);
  });

  it('renders in the Service Worker itself: linker, stores and router', () => {
    expect(code).toContain('createLinker');
    expect(code).toContain('createRouter({');
    expect(code).toContain('resources: RESOURCES,');
    expect(code).toContain("addEventListener('fetch'");
  });

  it('BUG-01 §6.7 hands the router exactly what install precached, manifest included', () => {
    // The shell cache is opened once and used for BOTH: reading the manifest and
    // serving. Without the store there is no reader, and the precache is decoration.
    expect(code).toContain('shell: createStore({ cache: shell })');
    // The precached list, and only it. The published runtime is NOT in here and is not
    // precached either: it goes in its own cache, written as each page asks for a piece
    // (SDD-45 §4.5.1).
    expect(code).toContain('shell: PRECACHE');
    expect(code).toContain('runtime: { prefix: RUNTIME_PREFIX,');
    // The very list the install loop iterates: the two cannot drift.
    const install = code.slice(code.indexOf("addEventListener('install'"), code.indexOf("addEventListener('activate'"));
    expect(install).toContain('for (const url of PRECACHE)');
  });

  it('never constructs a Worker or a MessageChannel: nothing streams between threads', () => {
    expect(code).not.toContain('new Worker');
    expect(code).not.toContain('new MessageChannel');
  });

  it('hands the renderer to chunks as a linker builtin, linked or bundled', () => {
    // The property that does not move: a chunk resolves `@fudic/ssr` against ONE object the
    // worker already holds, so the renderer is neither downloaded nor evaluated per chunk.
    // What SDD-45 §4.10 changes is where that object comes from.
    expect(code).toContain("builtins: { '@fudic/ssr': ssr }");

    // Linked: no static import at all — it is the import that drags `@fudic/ssr` into the
    // nested build, so leaving it would link the renderer AND ship it — and the renderer is
    // read from the SHARED cache with a linker of its own, never from this app's routes.
    expect(code).not.toContain("import * as ssr from '@fudic/ssr';");
    expect(code).toContain('const RENDERER = "/_fudic/0.0.1/ssr/index.js";');
    expect(code).toContain('}).link(RENDERER)');

    // Bundled, which is what an empty URL means: exactly the worker of before.
    const bundled = emitSwBootstrap({
      manifestUrlExpr: '"/fudic-routes.json"',
      shell: [],
      resources: [],
      app: 'shop',
      runtimePrefix: '',
      runtimeCache: '',
      runtimeCachePrefix: '',
      runtimeMarker: '',
      renderer: '',
    });
    expect(bundled).toContain("import * as ssr from '@fudic/ssr';");
    expect(bundled).not.toContain('RENDERER');
  });

  it('brings the renderer at install, because it is the WORKER’s own dependency', () => {
    // Not the page's runtime, which is cached as a page asks for it (§4.5.1): without the
    // renderer in the cache, a first boot offline has nothing to render with. Cache-first, so
    // the second application of the origin finds it there and asks the network for nothing.
    const install = code.slice(
      code.indexOf("addEventListener('install'"),
      code.indexOf("addEventListener('activate'"),
    );
    expect(install).toContain("get(RENDERER, 'cache-first', null)");
    // And still nothing else of the runtime: the pieces a PAGE uses are not brought here.
    expect(install).not.toContain('RUNTIME_PREFIX');
  });

  it('precaches the shell and the manifest, and nothing else', () => {
    expect(code).toContain('const SHELL = ["/style.css"];');
    // ONE list, absolute, shared by the install and the router: they cannot drift.
    expect(code).toContain('const PRECACHE = [...SHELL, MANIFEST_URL].map(');
    expect(code).toContain('new URL(url, self.location.href).href');
    // Not one route chunk is fetched at install time: warming is a separate trigger.
    const install = code.slice(code.indexOf("addEventListener('install'"), code.indexOf("addEventListener('activate'"));
    expect(install).toContain('for (const url of PRECACHE)');
    expect(install).not.toContain('warm');
  });

  it('BUG-04 §6.11 the install writes through the Store, and bypasses the HTTP cache', () => {
    const install = code.slice(code.indexOf("addEventListener('install'"), code.indexOf("addEventListener('activate'"));
    // `cache.add` is what wrote an entry the page's own request could not match.
    expect(install).not.toContain('cache.add');
    expect(install).toContain('await caches.open(NAMES.shell)');
    expect(install).toContain('createStore({ cache })');
    expect(install).toContain('shell.put(url, response)');
    // A fixed unhashed name plus a long max-age would let a new build precache the OLD
    // bytes, and cache-first with no TTL would serve them forever.
    expect(install).toContain("fetch(url, { cache: 'reload' })");
    // The safety net stays: a missing entry is a build diagnostic (FUD0391), not a crash.
    expect(install).toContain('catch');
  });

  it('serves from the router the moment it is ready (the decision is synchronous)', () => {
    expect(code).toContain('if (router !== null) { router.handle(e); return; }');
  });

  it('a woken worker TAKES the navigation and waits for its own boot (BUG-31 T7)', () => {
    // The listener is synchronous, so a worker the browser just woke — `router` null again,
    // `boot()` only just started — used to let the navigation fall through to the network.
    // Online that is invisible; offline it is the whole app failing to open.
    expect(code).toContain("if (e.request.mode === 'navigate' && e.request.method === 'GET') {");
    expect(code).toContain('e.respondWith(boot().then((r) => (r === null ? fetch(e.request) : r.respond(e))));');
  });

  it('checks the safety valve before anything else', () => {
    expect(code).toContain('if (!canLink()) return null;');
  });

  it('retries the boot after activate: on a first install the shell is not there yet', () => {
    // The router reads the manifest from the SHELL CACHE, which `install` fills. At
    // module-evaluation time on a brand-new registration that cache is still empty, so
    // the first attempt legitimately fails and `activate` is the one that succeeds.
    expect(code).toContain('booting = null;');
    expect(code.slice(code.indexOf("addEventListener('activate'"))).toContain('await boot();');
    expect(code).toContain('void boot();');
  });

  it('has exactly one ROUTE warm trigger: the location notice, never activate', () => {
    expect(code).toContain('LOCATION_MESSAGE');
    expect(code).toContain('r.warm(new URL(msg.url).pathname)');
    expect(code.slice(code.indexOf("addEventListener('activate'"), code.indexOf('let router'))).not.toContain(
      'warm',
    );
  });

  it('SDD-17 §4.7 warms the tags the page asks for, and confirms what landed', () => {
    expect(code).toContain('WARM_MESSAGE');
    // BY TAG: what a tag's chunk imports is in the manifest, which is this side's to read.
    expect(code).toContain('await r.warmHydration(msg.tags, msg.urls)');
    // Only what is really in the cache is confirmed: `fud:warmed` for a chunk that then
    // pays network would be worse than no warm at all.
    expect(code).toContain('const landed = new Set(');
    expect(code).toContain('type: WARMED_MESSAGE');
    expect(code).toContain('tags: msg.tags.filter((tag) => landed.has(tag))');
    // The reply goes to the client that ordered it, not broadcast to every page.
    expect(code).toContain('e.source.postMessage(');
  });

  it('names every cache with the app and the build, and purges only its own', () => {
    expect(code).toContain(`const BUILD = "${BUILD_TOKEN}";`);
    expect(code).toContain('cacheNames(APP, BUILD)');
    // Both constants, or a worker could purge a cache it never wrote (BUG-33).
    expect(code).toContain('isStaleCache(name, APP, BUILD)');
  });

  it('wires the control channel to invalidation and version purges', () => {
    expect(code).toContain('controlBus().on(');
    expect(code).toContain('linker.reset()');
    expect(code).toContain('r.invalidate(msg.route)');
  });
});

describe('emitBootBootstrap — the always-on half (BUG-31 T2)', () => {
  it('registers the Service Worker and tells it where the user is', () => {
    const code = emitBootBootstrap('import.meta.ROLLUP_FILE_URL_sw');
    expect(code).toContain(
      "import { registerRenderServiceWorker, notifyLocation } from '@fudic/transport';",
    );
    expect(code).toContain("'serviceWorker' in navigator");
    expect(code).toContain("import { trustedScriptUrlOf } from '@fudic/dom';");
    expect(code).toContain('registerRenderServiceWorker(trustedScriptUrlOf(import.meta.ROLLUP_FILE_URL_sw))');
    expect(code).toContain('notifyLocation()');
    expect(code).not.toContain('new Worker'); // the WW is gone for good
    // The registration and the hydration runtime are different tags now: this half carries
    // nothing of the second, so a page that hydrates nothing still gets its worker.
    expect(code).not.toContain('installHydration');
  });

  it('in a build, tells the worker after the load what the page loaded from its origin', () => {
    const code = emitBootBootstrap('import.meta.ROLLUP_FILE_URL_sw', true);
    expect(code).toContain("import { registerRenderServiceWorker, notifyLocation, notifyRuntimeUsed } from '@fudic/transport';");
    expect(code).toContain("void notifyRuntimeUsed('/');");
    expect(code).toContain("addEventListener('load', report, { once: true });");
    // In dev, nothing: the files are the dev server's.
    expect(emitBootBootstrap('import.meta.ROLLUP_FILE_URL_sw')).not.toContain('notifyRuntimeUsed');
  });

  it('is an empty module when the page has no worker, so the tag can stay in the head', () => {
    // `export {};` and not an absent file: the layout's markup must not depend on a decision
    // taken in `sw.json`.
    expect(emitBootBootstrap(null)).toBe('export {};\n');
  });
});

// The `emitMainBootstrap` block moved to `coordinator.test.ts`: SDD-45 §4.4 replaced the
// app-wide bootstrap with one coordinator per route, and the four properties it checked —
// hydration always installed, one warm channel, the derived chunk URL, dev without a build
// id — are that generator's now.
