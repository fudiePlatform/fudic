/**
 * Finding 68 — a component that only shows a store never moved: it did not hydrate, and a write
 * from another component reached nobody. Now a view that reads an import that may hold state
 * hydrates, and the components that import the same module raise it first, as the bus raises its
 * receivers. Whether an import may hold state is the module's to say: a component that only shows
 * constants stays N1.
 */

import { describe, expect, it } from 'vitest';
import { hydratableTags, isIntrinsicallyHydratable, resolveComponents } from '../../src/emit/index.js';
import { fudBus } from '../../src/emit/maps.js';
import { exportsIn, storeImports, storeModules } from '../../src/emit/stores.js';
import { entryComponent, type ComponentGraph, type ResolvedComponent } from '../../src/emit/resolve.js';
import { memoryIo } from './_support.js';

const STORE = [
  'import { computed, signal } from "@fudic/core";',
  'export const items = signal([]);',
  'export const count = computed(() => items().length);',
  'export function add(name) { items.set([...items(), name]); }',
].join('\n');

const LABELS = 'export const labels = { title: "Price", sizes: ["S", "M"] };\nexport const CURRENCY = `EUR`;\n';

const component = (tag: string, code: string, view: string): string =>
  `@code {\n${code}\n}\n<${tag}>\n  <template shadowrootmode="open">${view}</template>\n</${tag}>\n`;

function graphOf(files: Record<string, string>, tags: readonly string[]): ComponentGraph {
  const links = tags.map((t) => `<link rel="component" href="./${t}.fud">`).join('\n');
  const body = tags.map((t) => `<${t}></${t}>`).join('');
  return resolveComponents(
    '/app/page.fud',
    memoryIo({ '/app/page.fud': `${links}\n<html><head></head><body>${body}</body></html>\n`, ...files }),
  );
}

const BADGE = component('x-badge', '  import { count } from "./store.js";', '<p>@count()</p>');
const PRODUCT = component(
  'x-product',
  '  import { add } from "./store";\n  function buy() { add("a"); }',
  '<button @click=@buy>add</button>',
);
const PRICE = component('x-price', '  import { labels, CURRENCY } from "./labels";', '<p>@labels.title @CURRENCY</p>');

describe('what may hold state, read off the module', () => {
  const exports = (text: string) => exportsIn('/m.ts', text);

  it('a function and a constant literal hold nothing; a signal, a computed and an object of them may', () => {
    const m = exports(STORE);
    expect(['items', 'count', 'add'].map(m)).toEqual([true, true, false]);
  });

  it('an object or an array of literals, a template with no hole and a function value hold nothing', () => {
    const m = exports(`${LABELS}export const f = () => 1;\nexport const g = function () {};\n`);
    expect(['labels', 'CURRENCY', 'f', 'g'].map(m)).toEqual([false, false, false, false]);
  });

  it('what may change, may: a `let`, a call, a class, a spread, a computed key, a method, a hole', () => {
    const m = exports(
      [
        'export let n = 1;',
        'export const made = make();',
        'export class Box {}',
        'const base = {};',
        'export const spread = { ...base };',
        'export const keyed = { ["a"]: 1 };',
        'export const method = { f() {} };',
        'export const hole = `${n}`;',
        'export const sparse = [1, , 2];',
        'export const nested = { a: [{ b: made }] };',
        'export const { destructured } = base;',
        'export const none;',
      ].join('\n'),
    );
    for (const name of ['n', 'made', 'Box', 'spread', 'keyed', 'method', 'hole', 'sparse', 'nested', 'destructured', 'none']) {
      expect(m(name), name).toBe(true);
    }
  });

  it('a list of exports and a default follow what they export', () => {
    const m = exports(
      'const a = 1;\nfunction b() {}\nconst c = make();\nexport { a, b as bee, c };\nexport default function () {}\n',
    );
    expect(['a', 'bee', 'c', 'default'].map(m)).toEqual([false, false, true, false]);
    expect(exports('export default make();\n')('default')).toBe(true);
    expect(exports('export default "x";\n')('default')).toBe(false);
    // A name written as a string, on either side of `as`.
    const quoted = exports('const a = 1;\nconst c = make();\nexport { a as "a-b", "c" as "c-d" };\n');
    expect(['a-b', 'c-d'].map(quoted)).toEqual([false, true]);
    expect(quoted('*')).toBe(true);
    expect(exports('const a = 1;\nexport { a as "a-b" };\n')('*')).toBe(false);
  });

  it('a re-export may hold anything, and a namespace holds state when any export may', () => {
    expect(exports('export { a } from "./other";\n')('a')).toBe(true);
    expect(exports('export * from "./other";\n')('*')).toBe(true);
    expect(exports('export { a } from "./other";\n')('*')).toBe(true);
    expect(exports(LABELS)('*')).toBe(false);
    expect(exports(STORE)('*')).toBe(true);
    // A name the module does not export is not one the emit can rule out.
    expect(exports(LABELS)('missing')).toBe(true);
  });
});

describe('the imports of a component that may hold state', () => {
  it('reads the module the import names: with its extension, as `.ts` for a `.js`, or as an index', () => {
    const graph = graphOf(
      {
        '/app/x-a.fud': component(
          'x-a',
          '  import { count } from "./store.js";\n  import { labels } from "./labels";\n  import * as all from "./lib";\n  import d from "./def.ts";',
          '<p>@count() @labels.title @all.x @d.y</p>',
        ),
        '/app/store.ts': STORE,
        '/app/labels.ts': LABELS,
        '/app/lib/index.js': LABELS,
        '/app/def.ts': 'export default { y: 1 };\n',
      },
      ['x-a'],
    );
    expect(storeImports(graph.components.get('x-a')!)).toEqual(['count']);
  });

  it('a module that cannot be read, or resolved, may hold anything', () => {
    const io = memoryIo({
      '/app/page.fud': '<link rel="component" href="./x-a.fud">\n<html><head></head><body><x-a></x-a></body></html>\n',
      '/app/x-a.fud': component('x-a', '  import { gone } from "./gone";', '<p>@gone()</p>'),
    });
    expect(storeImports(resolveComponents('/app/page.fud', io).components.get('x-a')!)).toEqual(['gone']);
    const throwing = { ...io, resolve: (from: string, href: string) => (href === './gone' ? fail() : io.resolve(from, href)) };
    expect(storeImports(resolveComponents('/app/page.fud', throwing).components.get('x-a')!)).toEqual(['gone']);
  });

  it('without the io of a graph, every import may', () => {
    const graph = graphOf({ '/app/x-price.fud': PRICE, '/app/labels.ts': LABELS }, ['x-price']);
    const loose: ResolvedComponent = { ...graph.components.get('x-price')! };
    expect(storeImports(loose)).toEqual(['labels', 'CURRENCY']);
    // And every module it imports, by its specifier joined to the file by hand.
    const io = memoryIo({
      '/app/sub/x-m.fud': component(
        'x-m',
        '  import { labels } from "../lib/./labels";\n  import { CURRENCY } from "@acme/money";',
        '<p>@labels.title</p>',
      ),
    });
    const mixed: ResolvedComponent = { ...entryComponent(resolveComponents('/app/sub/x-m.fud', io))! };
    expect(storeModules(mixed)).toEqual(['/app/lib/labels', '@acme/money']);
  });

  it('a component that is the entry of its graph reads with that graph`s io too', () => {
    const graph = resolveComponents('/app/x-price.fud', memoryIo({ '/app/x-price.fud': PRICE, '/app/labels.ts': LABELS }));
    expect(hydratableTags(graph).has('x-price')).toBe(false);
  });
});

describe('hydration and the bus of a store', () => {
  const files = {
    '/app/x-badge.fud': BADGE,
    '/app/x-product.fud': PRODUCT,
    '/app/x-price.fud': PRICE,
    '/app/store.ts': STORE,
    '/app/labels.ts': LABELS,
  };
  const graph = graphOf(files, ['x-badge', 'x-product', 'x-price']);

  it('a view that shows a store hydrates; one that shows constants does not', () => {
    expect(isIntrinsicallyHydratable(graph.components.get('x-badge')!)).toBe(true);
    expect(isIntrinsicallyHydratable(graph.components.get('x-price')!)).toBe(false);
  });

  it('a constant read as it is, with no call and no member, is no read of a store', () => {
    const plain = graphOf(
      { '/app/x-a.fud': component('x-a', '  import { count } from "./store";', '<p>@count</p>'), '/app/store.ts': STORE },
      ['x-a'],
    );
    expect(isIntrinsicallyHydratable(plain.components.get('x-a')!)).toBe(false);
  });

  it('whoever imports the store raises its readers first; a module of constants raises nobody', () => {
    expect(fudBus(graph)).toEqual({ 'x-product': ['x-badge'] });
  });

  it('two paths to one module are one store', () => {
    const nested = graphOf(
      {
        '/app/x-badge.fud': BADGE,
        '/app/x-product.fud': '<link rel="component" href="./sub/x-deep.fud">\n' + PRODUCT,
        '/app/sub/x-deep.fud': component('x-deep', '  import { items } from "../store.ts";', '<p>@items().length</p>'),
        '/app/store.ts': STORE,
      },
      ['x-badge', 'x-product'],
    );
    expect(fudBus(nested)).toEqual({
      'x-badge': ['x-deep'],
      'x-product': ['x-badge', 'x-deep'],
      'x-deep': ['x-badge'],
    });
  });

  it('a package specifier is its own key', () => {
    const io = memoryIo({
      '/app/page.fud': '<link rel="component" href="./x-a.fud">\n<link rel="component" href="./x-b.fud">\n<html><head></head><body><x-a></x-a><x-b></x-b></body></html>\n',
      '/app/x-a.fud': component('x-a', '  import { count } from "@acme/store";', '<p>@count()</p>'),
      '/app/x-b.fud': component('x-b', '  import { count } from "@acme/store";', '<p>@count()</p>'),
    });
    expect(fudBus(resolveComponents('/app/page.fud', io))).toEqual({ 'x-a': ['x-b'], 'x-b': ['x-a'] });
  });
});

function fail(): never {
  throw new Error('cannot resolve');
}
