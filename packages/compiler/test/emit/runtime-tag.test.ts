/**
 * BUG-35 — the runtime tag answers for the ROUTE too, not only for the component tags.
 *
 * The page loads the hydration runtime only when it has something to hydrate, which is BUG-31
 * §T1 and stays. What SDD-39 added and nobody told this question is that a route now hydrates
 * on its own: the `<body>` carries a `data-fud-id`, the page publishes `fud-route`, and the
 * build emits a chunk. A page whose ONLY reactive thing is its route therefore shipped the
 * claim and not the reader.
 *
 * The assertions are on the emitted module and not on rendered HTML because the tags are the
 * renderer's (`io.head`, written once in `@fudic/ssr`, SDD-95 §4.8): the compiler decides
 * WHETHER, and that decision is exactly the `hydrates` argument the route passes.
 */

import { describe, expect, it } from 'vitest';
import { resolveDocument } from '../../src/emit/resolve.js';
import { emitRouteModule } from '../../src/emit/index.js';
import { needsRuntime } from '../../src/emit/maps.js';
import { memoryIo } from './_support.js';

const LAYOUT = [
  '<!DOCTYPE html><html><head>@RenderHead()</head>',
  '<body><main>@RenderBody()</main></body></html>',
].join('\n');

/** A hydratable component: browser code and a hookup, so it claims an id of its own. */
const COUNTER = [
  '@code { let n = 0; function mas() { n += 1; } }',
  '<app-counter><template shadowrootmode="open">',
  '<button @click=@mas>+1</button>',
  '</template></app-counter>',
].join('\n');

/** The emitted ROUTE module of `route`, with its layout resolved. */
function routeModule(route: string, routeName?: string, extra: Record<string, string> = {}): string {
  const io = memoryIo({ '/r.fud': route, '/l.fud': LAYOUT, ...extra });
  const graph = resolveDocument('/r.fud', io).value;
  return emitRouteModule(graph, routeName === undefined ? {} : { routeName });
}

/** What the route answers the layout's marker with: `io.head($inline, hydrates, parted)`. */
const headCall = (module: string): RegExpExecArray | null => /return io\.head\(\$inline, (true|false), (true|false)\);/.exec(module);

/** Whether the module loads the hydration runtime. `boot` rides every page and is not it. */
const loadsRuntime = (module: string): boolean => headCall(module)?.[1] === 'true';

describe('a route with no components still carries the runtime (BUG-35)', () => {
  it('a signal in the route and not one hydratable tag on the page', () => {
    const route = [
      '<link rel="layout" href="./l.fud">',
      '@code { const n = signal(1); }',
      '<output>@n()</output>',
    ].join('\n');
    const module = routeModule(route, 'ruta-reactiva');
    // The claim and its reader travel together: the `<body>` takes an id here.
    expect(module).toContain('"fud-route"');
    expect(loadsRuntime(module)).toBe(true);
  });

  it('a handler and nothing else — the route that has JavaScript before it has reactivity', () => {
    const route = [
      '<link rel="layout" href="./l.fud">',
      '@code { function sube() { document.title = "x"; } }',
      '<button @click=@sube>Súmame</button>',
    ].join('\n');
    const module = routeModule(route, 'ruta-evento');
    expect(loadsRuntime(module)).toBe(true);
  });
});

describe('and a page with nothing to hydrate still carries none (BUG-31 §T1)', () => {
  it('a route with no client half at all', () => {
    const route = '<link rel="layout" href="./l.fud">\n<p>estática</p>';
    const module = routeModule(route, 'about');
    // The route still answers the marker: `io.head` writes the boot entry, which always rides
    // (offline-first), and nothing else.
    expect(headCall(module)).not.toBeNull();
    expect(loadsRuntime(module)).toBe(false);
  });

  it('a route that IS reactive but whose name the build does not know', () => {
    // No name, no `fud-route`, no claimed id — so there is nothing for a runtime to read,
    // and the tag follows the claim rather than the browser code (§4.7).
    const route = [
      '<link rel="layout" href="./l.fud">',
      '@code { const n = signal(1); }',
      '<output>@n()</output>',
    ].join('\n');
    const module = routeModule(route);
    expect(module).not.toContain('"fud-route"');
    expect(loadsRuntime(module)).toBe(false);
  });
});

describe('what already worked keeps working', () => {
  it('a hydratable component and a route with no client half', () => {
    const route = [
      '<link rel="layout" href="./l.fud">',
      '<link rel="component" href="./c.fud">',
      '<app-counter></app-counter>',
    ].join('\n');
    expect(loadsRuntime(routeModule(route, 'ruta', { '/c.fud': COUNTER }))).toBe(true);
  });
});

/**
 * The marker is written by the layout and answered by the ROUTE, and this used to be the one
 * place where the two could fail to meet: across a NESTED link the slot object the inner
 * layout built for its parent carried `head`, `body`, `section` and `blocks` but no
 * `runtime`, so `route.runtime()` called a function nobody had put there. BUG-31 §T1 added
 * the missing line; `FUD0439` removed the link that made the gap possible, and with it the
 * only shape of this defect. What is left to check is that the two still meet in the one
 * arrangement there is — which is what the tests above this comment already do.
 */

describe('needsRuntime, at its three doors', () => {
  it('opens on any one of them and on nothing else', () => {
    expect(needsRuntime(new Set(), false, false)).toBe(false);
    expect(needsRuntime(new Set(['app-counter']), false, false)).toBe(true);
    expect(needsRuntime(new Set(), true, false)).toBe(true);
    expect(needsRuntime(new Set(), false, true)).toBe(true);
  });
});
