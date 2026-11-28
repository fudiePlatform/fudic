/**
 * What a page hands its children and its own elements, against what a component does (findings 7,
 * 8, 60 and 61): each of these worked in a component and failed in a page, or in a delegated row.
 */

import { describe, expect, it } from 'vitest';
import {
  emitComponentClientModule,
  emitRouteClientModule,
  emitRouteModule,
  eagerTags,
  hydratableTags,
  isReactiveRoute,
  resolveComponents,
  resolveDocument,
} from '../../src/emit/index.js';
import { memoryIo } from './_support.js';

const LAYOUT = '<!DOCTYPE html><html><head>@RenderHead()</head><body>@RenderBody()</body></html>';

const PICK = `@code {
  const { options, onPick } = props<{ options: string[]; onPick: (option: string) => void }>();
}
<app-pick><template shadowrootmode="open">
<div @click=@onPick(option)>
@foreach (const option of options) key (option) { <button delegate:option="click">@option</button> }
</div>
</template></app-pick>`;

const PRODUCT = `@code {
  const { name, price } = props<{ name: string; price: number }>();
}
<app-product><template shadowrootmode="open"><strong>@name</strong> @price</template></app-product>`;

function route(body: string, code = '') {
  const source = [
    '<link rel="layout" href="./l.fud">',
    '<link rel="component" href="./app-pick.fud">',
    '<link rel="component" href="./app-product.fud">',
    `@code {\n${code}\n}`,
    body,
  ].join('\n');
  return resolveDocument(
    '/r.fud',
    memoryIo({ '/r.fud': source, '/l.fud': LAYOUT, '/app-pick.fud': PICK, '/app-product.fud': PRODUCT }),
  ).value;
}

describe('finding 7 — a delegated handler that calls a prop callback', () => {
  it('reads the row into the arguments and the cell after the callee', () => {
    const home = '<link rel="component" href="./app-pick.fud"><app-pick></app-pick>';
    const graph = resolveComponents('/home.fud', memoryIo({ '/home.fud': home, '/app-pick.fud': PICK }));
    const client = emitComponentClientModule(graph, graph.components.get('app-pick')!);
    // It was `onPick($z0()on)`: the `()` of the cell went in first and shifted the row by two.
    expect(client).toContain('return onPick()($z0());');
  });
});

describe('finding 8 — a page hands a function to a child', () => {
  it('the server stubs it, as a component does: only its identity is needed there', () => {
    const code = emitRouteModule(
      route('<app-pick .options=@sizes .onPick=@chosen></app-pick>', '  const sizes = ["S"];\n  function chosen(option: string) { console.log(option); }'),
    );
    expect(code).toContain('const chosen = () => {}; // inert callback (SSR)');
    expect(code).toContain('"onPick": chosen');
  });
});

describe('finding 61 — a spread in a page', () => {
  it('hands the child the keys it declares, as in a component', () => {
    const code = emitRouteModule(
      route('<app-product ...keyboard></app-product>', '  const keyboard = { name: "Keyboard", price: 49, sku: "K-01" };'),
    );
    expect(code).toContain('{ "name": (keyboard).name, "price": (keyboard).price }');
  });
});

describe('finding 60 — a property of a native element', () => {
  const graph = route('<input type="checkbox" .indeterminate=@partial>', '  const partial = true;');

  it('makes the page hydrate, and on load', () => {
    expect(isReactiveRoute(graph)).toBe(true);
    expect(eagerTags(graph, hydratableTags(graph), 'index')).toContain('index');
  });

  it('is assigned when the page hydrates, and on every update', () => {
    const chunk = emitRouteClientModule(graph, { routeName: 'index' })!;
    expect(chunk).toMatch(/\$w\[0\] = \(?partial\)?; \$dom\.setProp\(\$n\d+, "indeterminate", \$w\[0\]\);/u);
    expect(chunk).toMatch(/\$dom\.setProp\(\$n\d+, "indeterminate", \$v\);/u);
  });

  it('a component prop is not one: it does not hydrate a static page', () => {
    const still = route('<app-product .name="Keyboard" .price=@price></app-product>', '  const price = 49;');
    expect(isReactiveRoute(still)).toBe(false);
  });

  it('a component with one hydrates on load too', () => {
    const box = `<x-box><template shadowrootmode="open"><input type="checkbox" .indeterminate=@(true)></template></x-box>`;
    const home = '<link rel="component" href="./x-box.fud"><x-box></x-box>';
    const g = resolveComponents('/home.fud', memoryIo({ '/home.fud': home, '/x-box.fud': box }));
    const hydratable = hydratableTags(g);
    expect(hydratable.has('x-box')).toBe(true);
    expect(eagerTags(g, hydratable)).toContain('x-box');
  });
});
