// @vitest-environment happy-dom
/**
 * A signal prop written with `?`: whoever gives none gets a component that works, and whoever gives
 * one gets a view that follows it.
 */

import { describe, expect, it } from 'vitest';
import { FudicElement, live, owned, painted, signal, subscribe, subscribeIf, written, writtenIf, type FudicElementCtor, type Signal } from '@fudic/core';
import { browserDom } from '@fudic/dom';
import { emitComponentClientModule, resolveComponents } from '../../../src/emit/index.js';
import { memoryIo } from '../_support.js';

function chunk(prop: string): string {
  const graph = resolveComponents(
    '/page.fud',
    memoryIo({
      '/page.fud': '<link rel="component" href="./x-box.fud">\n<html><head></head><body><x-box></x-box></body></html>\n',
      '/x-box.fud':
        `@code {\n  import type { Signal } from '@fudic/core';\n  const { open } = props<{ ${prop}: Signal<boolean> }>();\n}\n` +
        '<x-box>\n  <template shadowrootmode="open"><p>@(open?.() ? "open" : "closed")</p></template>\n</x-box>\n',
    }),
  );
  return emitComponentClientModule(graph, graph.components.get('x-box')!);
}

/** What the component shows, created with `open` as its parent hands it over. */
function shown(open: Signal<boolean> | null | undefined): () => string {
  let ctor: FudicElementCtor | undefined;
  const registry = { define: (_: string, c: FudicElementCtor) => void (ctor = c) };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  new Function(
    'FudicElement', '$sub', '$subIf', '$written', '$writtenIf', '$live', '$owned', '$painted', 'customElements',
    chunk('open?').replace(/^import .*$/gmu, ''),
  )(FudicElement, subscribe, subscribeIf, written, writtenIf, live, owned, painted, registry);
  const host = document.createElement('x-box');
  const shadow = host.attachShadow({ mode: 'open' });
  document.body.append(host);
  ctor!.c([browserDom, shadow, open]).c();
  return () => shadow.querySelector('p')!.textContent;
}

describe('an optional signal prop', () => {
  it.each([undefined, null])('that nobody gives (%s) stops nothing', (none) => {
    expect(shown(none)()).toBe('closed');
  });

  it('that somebody gives is followed', () => {
    const open = signal(false);
    const text = shown(open);
    open.set(true);
    expect(text()).toBe('open');
  });

  it('is the only one that is asked: a required one is subscribed as it is', () => {
    expect(chunk('open?')).toContain('$subIf(open, $u)');
    expect(chunk('open')).toContain('$sub(open, $u)');
    expect(chunk('open')).not.toContain('$subIf');
  });
});
