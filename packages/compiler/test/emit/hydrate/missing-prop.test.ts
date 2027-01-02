// @vitest-environment happy-dom
/**
 * A prop nobody gave is `undefined`, as its type says. The payload of the page is JSON, which has no
 * `undefined`: it arrives as `null`. The view takes the two as the same; a function of `@code` is plain
 * TypeScript, and there `label !== undefined` said that there was a label.
 */

import { describe, expect, it } from 'vitest';
import { FudicElement, live, owned, painted, subscribe, subscribeIf, written, writtenIf, type FudicElementCtor } from '@fudic/core';
import { browserDom } from '@fudic/dom';
import { emitComponentClientModule, resolveComponents } from '../../../src/emit/index.js';
import { memoryIo } from '../_support.js';

/** What a component says of its prop `label`, declared with `type`, when the payload brings `value`. */
function said(type: string, value: unknown, updated = value): string {
  const graph = resolveComponents(
    '/page.fud',
    memoryIo({
      '/page.fud': '<link rel="component" href="./x-box.fud">\n<html><head></head><body><x-box></x-box></body></html>\n',
      '/x-box.fud':
        `@code {\n  const { label } = props<{ ${type} }>();\n  function tell() {\n    heard(label === undefined ? "none" : label === null ? "null" : "some");\n  }\n}\n` +
        '<x-box>\n  <template shadowrootmode="open"><button @click=@tell>@label</button></template>\n</x-box>\n',
    }),
  );
  const source = emitComponentClientModule(graph, graph.components.get('x-box')!);
  let heard = '';
  let ctor: FudicElementCtor | undefined;
  const registry = { define: (_: string, c: FudicElementCtor) => void (ctor = c) };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  new Function(
    'FudicElement', '$sub', '$subIf', '$written', '$writtenIf', '$live', '$owned', '$painted', 'customElements', 'heard',
    source.replace(/^import .*$/gmu, ''),
  )(FudicElement, subscribe, subscribeIf, written, writtenIf, live, owned, painted, registry, (what: string) => void (heard = what));
  const host = document.createElement('x-box');
  const shadow = host.attachShadow({ mode: 'open' });
  document.body.append(host);
  const controller = ctor!.c([browserDom, shadow, value]) as unknown as { c(): void; u(props?: readonly unknown[]): void };
  controller.c();
  if (updated !== value) controller.u([undefined, undefined, updated]);
  shadow.querySelector('button')!.click();
  return heard;
}

describe('a prop nobody gave', () => {
  it.each(['label?: string', 'label?: "a" | "b"', 'label?: string[]', 'label?: number | undefined'])('is undefined: %s', (type) => {
    expect(said(type, null)).toBe('none');
  });

  it('is undefined too when its parent takes it away', () => {
    expect(said('label?: string', 'a', null)).toBe('none');
  });

  it('is what it was when it was given', () => {
    expect(said('label?: string', '')).toBe('some');
    expect(said('label?: number', 0)).toBe('some');
  });

  it('stays null when its type has a null, or a name that may hide one', () => {
    expect(said('label?: string | null', null)).toBe('null');
    expect(said('label?: Label', null)).toBe('null');
  });

  it('stays as it came when it has to be given', () => {
    expect(said('label: string', null)).toBe('null');
  });
});
