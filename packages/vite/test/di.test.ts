/**
 * SDD-38 in the plugin: the IoC module of a component, the container the wrapper opens per
 * request, and the half of the bootstrap that rebuilds the tree.
 *
 * Every one of them is written twice over — with DI and without — because the invariant is
 * not that DI works but that a route WITHOUT it does not download a line of it.
 */

import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { iocChunkName, iocId, routeUsesDi } from '../src/client.js';
import { nodeIo } from '../src/io.js';
import { transformFudIoc } from '../src/transform.js';
import { emitRenderChunk } from '../src/wrapper.js';
import { fudic } from '../src/index.js';
import { fakeDevServerParts } from './helpers/dev-server.js';

/** A project on disk: `resolveDocument` follows real `<link rel="component">` hrefs. */
function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'fudic-di-'));
  for (const [name, source] of Object.entries(files)) {
    const abs = join(root, name);
    mkdirSync(join(abs, '..'), { recursive: true });
    writeFileSync(abs, source);
  }
  return root;
}

const OWNER = `@code {
  import { provide } from '@fudic/di';
  import { Cart } from './cart.js';

  provide(Cart, () => new Cart());
}
<x-owner>
  <template shadowrootmode="open"><p>owner</p></template>
</x-owner>
`;

const PLAIN = `<x-plain>
  <template shadowrootmode="open"><p>plain</p></template>
</x-plain>
`;

describe('the IoC module of a component', () => {
  it('registers into the container the map attributes to this tag', () => {
    const root = project({ 'x-owner.fud': OWNER });
    const out = transformFudIoc(join(root, 'x-owner.fud'), nodeIo());

    expect(out?.code).toContain(`import { provideIn } from '@fudic/di';`);
    expect(out?.code).toContain(`import { Cart } from './cart.js';`);
    expect(out?.code).toContain('export function register($own) {');
    expect(out?.code).toContain('provideIn($own, Cart, () => new Cart());');
  });

  it('is not emitted for a component that registers nothing, nor for a page', () => {
    const root = project({
      'x-plain.fud': PLAIN,
      'home.fud': '<link rel="layout" href="./_layout.fud"><p>hi</p>',
      '_layout.fud': '<!DOCTYPE html><html><head>@RenderHead()</head><body>@RenderBody()</body></html>',
    });
    expect(transformFudIoc(join(root, 'x-plain.fud'), nodeIo())).toBeNull();
    expect(transformFudIoc(join(root, 'home.fud'), nodeIo())).toBeNull();
    expect(transformFudIoc(join(root, 'x-plain.ts'), nodeIo())).toBeNull();
  });

  it('is addressed by the tag plus one suffix, in the hydration chunks directory', () => {
    expect(iocId('/app/x-owner.fud')).toBe('/app/x-owner.fud?ioc');
    // The browser derives this URL with the very `resolveChunk` it already holds.
    expect(iocChunkName('x-owner')).toBe('h/x-owner.ioc');
  });
});

describe('routeUsesDi', () => {
  it('answers for the whole graph the route reaches, not for the route file', () => {
    const withDi = project({
      'r.fud': '<link rel="component" href="./x-owner.fud"><x-owner></x-owner>',
      'x-owner.fud': OWNER,
    });
    const without = project({
      'r.fud': '<link rel="component" href="./x-plain.fud"><x-plain></x-plain>',
      'x-plain.fud': PLAIN,
    });

    expect(routeUsesDi(join(withDi, 'r.fud'), nodeIo())).toBe(true);
    expect(routeUsesDi(join(without, 'r.fud'), nodeIo())).toBe(false);
  });
});

describe('the render wrapper', () => {
  const api = { id: 'routes/r', load: true, paths: false, layout: false, root: 'fudic:root', dev: false };
  const options = { pageModule: '/app/r.fud', withLoad: true, api };

  it('opens ONE container per request, before load, and hands it to the page', () => {
    const code = emitRenderChunk({ ...options, hasDi: true });

    expect(code).toContain('import { renderRoute, iocRoot } from "@fudic/ssr";');
    expect(code).not.toContain('withDi');
    // `load` and the components have to inject the same instances, or a root service would
    // be built twice for one response. `renderRoute` opens the route's `root` once and hands
    // it to `resolve` and, behind `ioc`, to the page. `load` runs inside the request of that
    // container (SDD-56 §4.6), so a bare `inject()` finds it: its ctx carries none.
    expect(code).toContain('  root: (ctx) => iocRoot(),\n  ioc: true,\n  async resolve(ctx, $root) {');
    expect(code).toContain('withRequest($root, () => $ready.then(() => $runLoad($load, $ctx, false, false)))');
  });

  it('names nothing of the injector on a route without a single DI call', () => {
    const code = emitRenderChunk({ ...options, api: { ...api, load: false } });

    expect(code).not.toContain('iocRoot');
    expect(code).not.toContain('withDi');
    expect(code).not.toContain('publishedSeed');
    // No container at all: `renderRoute` hands the page `undefined` in its place.
    expect(code).not.toContain('root:');
    expect(code).not.toContain('ioc: true');
  });

  it('with `load` and no DI call, opens the request container for `load` alone', () => {
    // `load` always runs as part of the request (SDD-56 §4.16), so `inject()` on its own finds
    // a container there; the page, which injects nothing, is not handed it.
    const code = emitRenderChunk(options);

    expect(code).toContain('  root: (ctx) => iocRoot(),\n');
    expect(code).not.toContain('withDi');
    expect(code).not.toContain('publishedSeed');
    expect(code).not.toContain('ioc: true');
  });
});

// The two bootstrap assertions moved to `coordinator.test.ts`: the injection is named by a
// ROUTE now and not by the application (SDD-45 §4.4), and the loading of the owners' modules
// moved into the `di/page` piece, where it is not compiled into every app.

/**
 * The dev server publishes an IoC module at the same per-tag URL shape as a hydration chunk,
 * because that is where `resolveChunk(tag + '.ioc')` will look for it. Driven through the
 * middleware with a fake server, so the dev branch is exercised without a running one.
 */
describe('the dev server', () => {
  interface Res {
    headers: Record<string, string>;
    body: string;
    setHeader(k: string, v: string): void;
    end(b?: string): void;
    /** A real `ServerResponse` has it: dev counts a script it serves as answered until it ends. */
    once(event: string, listener: () => void): Res;
  }
  const res = (): Res => ({
    headers: {},
    body: '',
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    end(b = '') {
      this.body = b;
    },
    once() {
      return this;
    },
  });

  async function serve(): Promise<{
    handler: (req: { url: string }, r: Res, next: () => void) => void;
    asked: string[];
  }> {
    const root = project({
      'components/x-owner.fud': OWNER,
      'components/x-plain.fud': PLAIN,
      // Every page links a layout (SDD-88).
      'routes/_layout.fud': '<!DOCTYPE html><html><head>@RenderHead()</head><body>@RenderBody()</body></html>',
      'routes/index.fud':
        '<link rel="layout" href="./_layout.fud"><link rel="component" href="../components/x-owner.fud"><link rel="component" href="../components/x-plain.fud"><x-owner></x-owner><x-plain></x-plain>',
    });
    const asked: string[] = [];
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const plugin = fudic({ routesDir: 'routes' }) as any;
    plugin.config({}, { command: 'serve', mode: 'development' });
    plugin.configResolved({ root, base: '/', command: 'serve', build: { outDir: 'dist' } });
    let handler!: (req: { url: string }, r: Res, next: () => void) => void;
    await plugin.configureServer({
      // What the live typecheck (SDD-35) talks to.
      ...fakeDevServerParts(),
      middlewares: { use: (fn: typeof handler) => (handler = fn) },
      transformRequest: async (id: string) => {
        asked.push(id);
        return { code: '' };
      },
    });
    /* eslint-enable @typescript-eslint/no-explicit-any */
    return { handler, asked };
  }

  it('resolves `<tag>.ioc` to the IoC module and a bare tag to the chunk', async () => {
    const { handler, asked } = await serve();
    handler({ url: '/@fudic/h/x-owner.ioc.js' }, res(), () => undefined);
    handler({ url: '/@fudic/h/x-owner.js' }, res(), () => undefined);
    await new Promise((r) => setImmediate(r));

    expect(asked.some((id) => id.endsWith('x-owner.fud?ioc'))).toBe(true);
    expect(asked.some((id) => id.endsWith('x-owner.fud?client'))).toBe(true);
  });

  it('transforms a ?ioc id to the module, and to nothing when there is none', async () => {
    const root = project({ 'x-owner.fud': OWNER, 'x-plain.fud': PLAIN });
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const plugin = fudic({ routesDir: '.' }) as any;
    plugin.config({}, { command: 'serve', mode: 'development' });
    plugin.configResolved({ root, base: '/', command: 'serve', build: { outDir: 'dist' } });

    const owner = await plugin.transform('', `${join(root, 'x-owner.fud')}?ioc`);
    expect(String(owner)).toContain('register');
    // A component that registers nothing has no IoC module, and the hook says so rather
    // than emitting an empty one nobody would ever fetch.
    expect(await plugin.transform('', `${join(root, 'x-plain.fud')}?ioc`)).toBeNull();
    /* eslint-enable @typescript-eslint/no-explicit-any */
  });

  it('leaves a tag nobody rendered to the rest of the middlewares', async () => {
    const { handler } = await serve();
    let nexted = false;
    handler({ url: '/@fudic/h/x-nobody.ioc.js' }, res(), () => {
      nexted = true;
    });
    expect(nexted).toBe(true);
  });
});
