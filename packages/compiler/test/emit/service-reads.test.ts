// @vitest-environment happy-dom
/**
 * Finding 84 — a view that read a signal through a service painted once and never again: the
 * client only subscribed the signals its own `@code` declares, and a service's are another
 * module's. Now what the view reads through a name of the `@code` the emit cannot see — the
 * service, an alias of one of its signals, a `computed` over it — repaints it.
 */

import { describe, expect, it } from 'vitest';
import { browserDom } from '@fudic/dom';
import { emitComponentClientModule, resolveComponents, type ComponentGraph } from '../../src/emit/index.js';
import { memoryIo } from './_support.js';
import { clientFactory, controller } from './hydrate/_harness.js';

const component = (tag: string, code: string, view: string): ComponentGraph =>
  resolveComponents(
    '/page.fud',
    memoryIo({
      '/page.fud': `<link rel="component" href="./${tag}.fud">\n<html><head></head><body><${tag}></${tag}></body></html>\n`,
      [`/${tag}.fud`]: `@code {\n${code}\n}\n<${tag}>\n  <template shadowrootmode="open">${view}</template>\n</${tag}>\n`,
    }),
  );

/** A service as `inject` hands it over: an object made somewhere the emit cannot see. */
const SERVICE = [
  '  import { computed, signal } from "@fudic/core";',
  '  function makeBasket() { return { items: signal([]) }; }',
  '  const basket = makeBasket();',
  '  const items = basket.items;',
  '  const total = computed(() => basket.items().length);',
  '  function add() { basket.items.set([...basket.items(), "tea " + basket.items().length]); }',
].join('\n');

const VIEW =
  '<p id="through">@basket.items().length</p><p id="alias">@items().length</p><p id="derived">@total()</p>' +
  '@if (total() > 1) { <b id="many">many</b> }' +
  '<ul>@foreach (const item of basket.items()) key (item) { <li>@item</li> }</ul>' +
  '<button @click=@add>add</button>';

describe('a view that reads through a service repaints with it', () => {
  it('the member, the alias, the computed, the @if and the @foreach', () => {
    const graph = component('x-svc', SERVICE, VIEW);
    const host = document.createElement('x-svc');
    const shadow = host.attachShadow({ mode: 'open' });
    document.body.append(host);
    controller(clientFactory(graph, 'x-svc'), browserDom, shadow, []).c();
    const text = (id: string) => shadow.getElementById(id)?.textContent;
    const button = shadow.querySelector('button')!;

    button.click();
    expect([text('through'), text('alias'), text('derived'), text('many')]).toEqual(['1', '1', '1', undefined]);
    button.click();
    expect([text('through'), text('alias'), text('derived'), text('many')]).toEqual(['2', '2', '2', 'many']);
    expect([...shadow.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['tea 0', 'tea 1']);
  });

  it('a computed over the file`s own signals stays subscribed through them alone', () => {
    const graph = component(
      'x-own',
      '  import { computed, signal } from "@fudic/core";\n  const n = signal(1);\n  const double = computed(() => n() * 2);',
      '<p>@double()</p>',
    );
    const client = emitComponentClientModule(graph, graph.components.get('x-own')!);
    expect(client).toContain('$d.push($sub(n, $u));');
    expect(client).not.toContain('$subIf(double');
  });

  it('a constant shown as it is, a `let` and a function are not watched', () => {
    const graph = component(
      'x-plain',
      '  const n = 1;\n  let el = null;\n  function f() {}',
      '<p ref="@el">@n</p><button @click=@f>f</button>',
    );
    const client = emitComponentClientModule(graph, graph.components.get('x-plain')!);
    expect(client).not.toContain('$subIf');
  });
});
