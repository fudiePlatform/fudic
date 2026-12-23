// @vitest-environment happy-dom
/**
 * SDD-95 §4.7, criterion 7 on the client: a snippet called several times in a component that
 * hydrates is one piece of its template (`templatePart`), joined where each call goes
 * (`templateOf`). The tree that template creates has to be the tree the server painted, and the
 * hydration has to adopt the server's without building a node — the equivalence every other
 * piece of view already keeps (BUG-21 §6.14).
 */

import { describe, expect, it } from 'vitest';
import { browserDom } from '@fudic/dom';
import { emitComponentClientModule, resolveComponents } from '../../../src/emit/index.js';
import { memoryIo } from '../_support.js';
import { adoptOnly, clientFactory, controller, mountAsDsd, serverShadowHtml } from './_harness.js';

const BIG = '@snippet big(n: number) { <section class="big"><p>lorem</p><p>ipsum</p><output>@n</output></section> }';
const DOT = '@snippet dot(r: number) { <circle r="@r"></circle> }';

const graph = resolveComponents(
  '/p.fud',
  memoryIo({
    '/p.fud': '<link rel="component" href="./x-rep.fud">\n<html><head></head><body><x-rep></x-rep></body></html>\n',
    '/big.fud': `${BIG}\n${DOT}`,
    '/x-rep.fud': [
      '<link rel="snippet" href="./big.fud">',
      '@code {',
      "  import { signal } from '@fudic/core';",
      '  const n = signal(0);',
      '}',
      '<x-rep><template shadowrootmode="open"><button @click=@(() => n.set(n() + 1))>@n()</button>',
      '@render big(1)',
      '@render big(2)',
      '@render big(3)',
      '<svg viewBox="0 0 10 10">@render dot(1) @render dot(2)</svg>',
      '</template></x-rep>',
      '',
    ].join('\n'),
  }),
);
const comp = graph.components.get('x-rep')!;

/** The id of the server is the one attribute the two roads are meant to disagree on. */
const withoutIds = (html: string): string => html.replace(/ data-fud-id="\d+"/gu, '');

describe('a snippet called three times, one piece of the template (criterion 7)', () => {
  it('the client half writes its markup once', () => {
    const client = emitComponentClientModule(graph, comp);
    expect(client.match(/<p>lorem<\/p>/gu)).toHaveLength(1);
    expect(client).toMatch(/\$templatePart`/u);
    expect(client).toMatch(/\$templateOf\(/u);
  });

  it('created from the template, the tree the server painted; hydrated, nothing built', () => {
    const painted = mountAsDsd('x-rep', serverShadowHtml(graph, 'x-rep', {}));
    const paintedHtml = painted.shadow.innerHTML;
    expect(paintedHtml.match(/<section class="big">/gu)).toHaveLength(3);

    const fresh = document.createElement('x-rep');
    const shadow = fresh.attachShadow({ mode: 'open' });
    document.body.append(fresh);
    controller(clientFactory(graph, 'x-rep'), browserDom, shadow, []).c();
    expect(withoutIds(shadow.innerHTML)).toBe(withoutIds(paintedHtml));
    // Each call's hole is its own: the template is shared, the values are not.
    expect([...shadow.querySelectorAll('output')].map((o) => o.textContent)).toEqual(['1', '2', '3']);
    expect([...shadow.querySelectorAll('circle')].map((c) => c.getAttribute('r'))).toEqual(['1', '2']);

    // Construction forbidden: `h()` adopts what the server painted or it throws.
    controller(clientFactory(graph, 'x-rep'), adoptOnly(browserDom), painted.shadow, []).h();
    expect(painted.shadow.innerHTML).toBe(paintedHtml);
  });
});
