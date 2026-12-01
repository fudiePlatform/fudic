/**
 * @vitest-environment node
 *
 * The entry point has to be importable where there is NO DOM.
 *
 A server render imports signals and pipes from the same module as `FudicElement`, whose
 * `extends HTMLElement` is evaluated when the module is. On a server that threw before anything
 * could use it, and it took the whole of `@fudic/core` down: every route that imported from
 * `@fudic/core` failed to render.
 *
 * A production build never showed it, because Rollup drops a class the server render does
 * not mention. This file runs in `node`, where there is no bundler and no `HTMLElement`,
 * which is exactly the shape of the dev server that did show it.
 */
import { describe, expect, it } from 'vitest';

describe('@fudic/core on a server', () => {
  it('imports with no DOM at all', async () => {
    expect(globalThis.HTMLElement).toBeUndefined();
    const core = await import('../src/index.js');
    expect(typeof core.signal).toBe('function');
  });

  it('no longer exports `strategy()`: a route declares its mode on its `load` line', async () => {
    const core = await import('../src/index.js');
    expect('strategy' in core).toBe(false);
  });

  it('carries the element class, inert and unregistrable', async () => {
    const { FudicElement } = await import('../src/index.js');
    // It exists, which is the whole requirement: a class nobody can register, because
    // `customElements` is not there either. Its entry points are unreachable by
    // construction — the runtime that would call them is the browser's.
    expect(typeof FudicElement).toBe('function');
    expect(globalThis.customElements).toBeUndefined();
  });
});
