/**
 * Dependency injection in the emit (SDD-38): what a `@code` says about it, what promotes a
 * component to N3 and what does not, and the rewrite that hands every call its container.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  emitComponentClientModule,
  emitComponentModule,
  emitLayoutModule,
  type DocumentGraph,
  emitRouteModule,
  hydratableTags,
  isIntrinsicallyHydratable,
  resolveComponents,
  resolveDocument,
} from '../../src/emit/index.js';
import {
  emitComponentIocModule,
  hasDependencyInjection,
  iocName,
  ownsContainer,
  usesDependencyInjection,
} from '../../src/emit/di.js';
import { extractCode } from '../../src/emit/oxc-code.js';
import { BARE_LAYOUT, memoryIo, parse } from './_support.js';

/** A route that links every component of `files` and instantiates `body`. */
function page(links: readonly string[], body: string): string {
  const head = links.map((t) => `<link rel="component" href="./${t}.fud">`).join('\n');
  return `<link rel="layout" href="./_layout.fud">
${head}
${body}
`;
}

/** A component file: its `@code` region and the markup of its own tag. */
function component(tag: string, code: string, markup: string): string {
  return `${code}
<${tag}>
  <template shadowrootmode="open">
${markup}
  </template>
</${tag}>
`;
}

/** The graph of the route `/app/home.fud`, with the bare layout it links beside it. */
const graphOf = (files: Record<string, string>): DocumentGraph =>
  resolveDocument('/app/home.fud', memoryIo({ '/app/_layout.fud': BARE_LAYOUT, ...files })).value;

/** The route module of a graph from {@link graphOf}: where the page's container opens. */
const routeModuleOf = (graph: DocumentGraph): string => emitRouteModule(graph);

const codeOfSource = (source: string): ReturnType<typeof extractCode> => {
  const doc = parse(source);
  if (doc.type !== 'component-document') throw new Error('expected a component document');
  return extractCode(source, doc);
};

const PROVIDER = `@code {
  import { provide } from '@fudic/di';
  import { Cart } from './services/cart.js';

  provide(Cart, () => new Cart());
}`;

const CONSUMER = `@code {
  import { inject } from '@fudic/di';
  import { Cart } from './services/cart.js';

  const cart = inject(Cart);
}`;

describe('extraction', () => {
  it('reads a call of each kind, with its zone and its provider verbatim', () => {
    // What the markup reads is the server's cut (`neutral`); what nobody paints with is the
    // browser's alone (SDD-60 §4.8).
    const source = component(
      'x-both',
      `@code {
  import { inject, provide } from '@fudic/di';
  import { Cart, LOCALE } from './services/cart.js';

  provide(Cart, () => new Cart());
  const cart = inject(Cart);
  const locale = inject(LOCALE, { optional: true });
}`,
      '<p>@(cart.total)</p>',
    );
    const code = codeOfSource(source);
    expect(code.di.map((d) => [d.kind, d.zone, d.provider])).toEqual([
      ['provide', 'neutral', 'Cart'],
      ['inject', 'neutral', 'Cart'],
      ['inject', 'client', 'LOCALE'],
    ]);
  });

  it('reads only inject and provide of what @fudic/di brings: a token is no call', () => {
    const source = component(
      'x-token',
      `@code {
  import { inject, token } from '@fudic/di';
  const LOCALE = token<string>('locale');
  const locale = inject(LOCALE);
}`,
      '<p>@locale</p>',
    );
    expect(codeOfSource(source).di.map((d) => [d.kind, d.provider])).toEqual([['inject', 'LOCALE']]);
  });

  it('reads nothing when the names did not come from @fudic/di', () => {
    const source = component(
      'x-own',
      `@code {
  const inject = (x) => x;
  const cart = inject(1);
}`,
      '<p>ok</p>',
    );
    expect(codeOfSource(source).di).toEqual([]);
  });

  it('follows the binding, not the word: `import { inject as ask }`', () => {
    const source = component(
      'x-alias',
      `@code {
  import { inject as ask } from '@fudic/di';
  import { Cart } from './services/cart.js';

  const cart = ask(Cart);
}`,
      '<p>@(cart.total)</p>',
    );
    const code = codeOfSource(source);
    expect(code.di.map((d) => d.kind)).toEqual(['inject']);
    expect(code.neutral.map((s) => s.text)).toContain('const cart = injectFrom($ioc, Cart);');
  });

  it('reads nothing from a default or namespace import: neither binds a NAME', () => {
    const source = component(
      'x-star',
      `@code {
  import di from '@fudic/di';
  import * as all from '@fudic/di';

  const cart = di.inject(1);
  const other = all.inject(2);
}`,
      '<p>ok</p>',
    );
    expect(codeOfSource(source).di).toEqual([]);
  });

  it('survives a call with no argument at all: the provider is simply empty', () => {
    const source = component(
      'x-empty',
      `@code {
  import { inject } from '@fudic/di';
  const nothing = inject();
}`,
      '<p>ok</p>',
    );
    expect(codeOfSource(source).di.map((d) => d.provider)).toEqual(['']);
  });

  it('leaves the rest of the server cut exactly as it was written', () => {
    // BUG-27 made the whole neutral zone travel, so a file with no DI is not a file with an
    // empty neutral list any more — it is a file whose neutral lines come out untouched, and
    // none of them REGISTERS, so the browser gets every one of them. Without regions that list
    // is the server cut: what the markup reads (SDD-60 §4.8).
    const source = component(
      'x-quiet',
      `@code {
  import { Cart } from './services/cart.js';
  const total = Cart.zero;
}`,
      '<p>@(total)</p>',
    );
    const code = codeOfSource(source);
    expect(code.di).toEqual([]);
    // `at` and `anchors` are the source-map half (BUG-31): the statement keeps the offset it
    // was written at, and a hoisted import anchors nothing — its text is rebuilt, not sliced.
    expect(code.neutral).toEqual([
      {
        text: "import { Cart } from './services/cart.js';",
        at: 10,
        anchors: [],
        hoisted: true,
        from: './services/cart.js',
        provides: false,
      },
      { text: 'const total = Cart.zero;', at: 55, anchors: [], hoisted: false, provides: false },
    ]);
  });
});

describe('the rewrite is by offset, never by text', () => {
  it('leaves an `inject(` inside a string and inside a comment alone', () => {
    const source = component(
      'x-text',
      `@code {
  import { inject } from '@fudic/di';
  import { Cart } from './services/cart.js';

  const label = "inject(Cart)";
  // inject(Cart) is written here on purpose
  const cart = inject(Cart);
}`,
      '<p>ok</p>',
    );
    const body = codeOfSource(source).client.body.map((s) => s.text);
    expect(body).toEqual([
      'const label = "inject(Cart)";',
      'const cart = injectFrom($ioc, Cart);',
    ]);
  });

  it('keeps the arguments intact, options and all', () => {
    const source = component(
      'x-opts',
      `@code {
  import { inject, provide } from '@fudic/di';
  import { Cart } from './services/cart.js';

  provide(Cart, () => new Cart(), { transient: true });
  const cart = inject(Cart, { optional: true });
}`,
      '<p>@(cart)</p>',
    );
    expect(
      codeOfSource(source)
        .neutral.filter((s) => !s.hoisted)
        .map((s) => s.text),
    ).toEqual([
      'provideIn($own, Cart, () => new Cart(), { transient: true });',
      'const cart = injectFrom($ioc, Cart, { optional: true });',
    ]);
  });
});

describe('the level: inject promotes, provide does not', () => {
  const files = {
    '/app/home.fud': page(['x-owner', 'x-user'], '<x-owner></x-owner><x-user></x-user>'),
    '/app/x-owner.fud': component('x-owner', PROVIDER, '<p>owner</p>'),
    '/app/x-user.fud': component('x-user', CONSUMER, '<p>@(cart.total)</p>'),
  };

  it('a component that only declares providers stays N1', () => {
    const graph = graphOf(files);
    const owner = graph.components.get('x-owner')!;
    expect(isIntrinsicallyHydratable(owner)).toBe(false);
    expect(hydratableTags(graph).has('x-owner')).toBe(false);
  });

  it('a component that injects in the neutral zone is N3', () => {
    const graph = graphOf(files);
    expect(isIntrinsicallyHydratable(graph.components.get('x-user')!)).toBe(true);
    expect(hydratableTags(graph).has('x-user')).toBe(true);
  });

  it('the provider-only component registers nothing in its chunk: the IoC module beside it does', () => {
    const graph = graphOf(files);
    const owner = graph.components.get('x-owner')!;
    expect(emitComponentClientModule(graph, owner)).not.toContain('provideIn');
    // An instance the browser creates opens its container with that module's `register` (SDD-85).
    expect(emitComponentClientModule(graph, owner)).toContain("import { register as $register } from './x-owner.fud?ioc';");
    expect(emitComponentModule(graph, graph.components.get('x-user')!)).toContain('injectFrom');
  });
});

describe('the server module', () => {
  it('opens a container for whoever declares a provider, and hands it to its children', () => {
    const graph = graphOf({
      '/app/home.fud': page(['x-owner', 'x-user'], '<x-owner></x-owner>'),
      '/app/x-owner.fud': component('x-owner', PROVIDER, '<x-user></x-user>'),
      '/app/x-user.fud': component('x-user', CONSUMER, '<p>@(cart.total)</p>'),
    });
    const mjs = emitComponentModule(graph, graph.components.get('x-owner')!);

    expect(mjs).toContain(`import { provideIn } from '@fudic/di';`);
    expect(mjs).toContain('const $own = $ioc.child("x-owner");');
    // From here down this component resolves from the container it owns, so a `provide` and
    // an `inject` of the same token in one `@code` meet.
    expect(mjs).toContain('$ioc = $own;');
    // And its node on its host, for what the browser creates inside its view later (SDD-85).
    expect(mjs).toContain("$host.set('data-fud-ioc', String($own.index));");
    // An instance the browser creates opens a container of its own, with its providers in it.
    expect(emitComponentClientModule(graph, graph.components.get('x-owner')!)).toContain(
      '$ownScope($dom.host($shadow), ($o) => { const $c = $createChild($container($o), "x-owner"); $register($c); return $c; });',
    );
    expect(mjs).toContain('provideIn($own, Cart, () => new Cart());');
    expect(mjs).toMatch(/renderXUser\(\$w, \$h\d+, \{ {2}\}, \$own\);/u);
  });

  it('forwards the container untouched when the component declares nothing', () => {
    const graph = graphOf({
      '/app/home.fud': page(['x-mid', 'x-user'], '<x-mid></x-mid>'),
      '/app/x-mid.fud': component('x-mid', '', '<x-user></x-user>'),
      '/app/x-user.fud': component('x-user', CONSUMER, '<p>@(cart.total)</p>'),
    });
    const mjs = emitComponentModule(graph, graph.components.get('x-mid')!);

    expect(mjs).not.toContain('$own');
    expect(mjs).toMatch(/renderXUser\(\$w, \$h\d+, \{ {2}\}, \$ioc\);/u);
  });

  it('writes the container node into the slice, and only for an instance that injects', () => {
    const graph = graphOf({
      '/app/home.fud': page(['x-user'], '<x-user></x-user>'),
      '/app/x-user.fud': component('x-user', CONSUMER, '<p>@(cart.total)</p>'),
    });
    expect(emitComponentModule(graph, graph.components.get('x-user')!)).toContain(
      "{ const $id = $host.get('data-fud-id'); $w.state($id && +$id, [], [], $ioc.index); }",
    );
  });

  it('leaves out an inject the markup does not read: it runs in the browser alone', () => {
    const source = component(
      'x-db',
      `@code {
  import { inject } from '@fudic/di';
  import { Db } from './services/db.js';

  const db = inject(Db);
  function load() { return db.all(); }
}`,
      '<button @onclick="load">db</button>',
    );
    const graph = graphOf({
      '/app/home.fud': page(['x-db'], '<x-db></x-db>'),
      '/app/x-db.fud': source,
    });
    const comp = graph.components.get('x-db')!;

    // A handler is a deferred binding: it seeds no cut, so neither `load` nor `db` is evaluated
    // on the server (SDD-60 §4.8).
    const mjs = emitComponentModule(graph, comp);
    expect(mjs).not.toContain('injectFrom($ioc, Db)');

    const chunk = emitComponentClientModule(graph, comp);
    expect(chunk).toContain('injectFrom($ioc, Db)');
  });

  it('imports no helper for a call the browser is the only one to make', () => {
    const graph = graphOf({
      '/app/home.fud': page(['x-c'], '<x-c></x-c>'),
      '/app/x-c.fud': component(
        'x-c',
        `@code {
  import { inject } from '@fudic/di';
  import { Cart } from './services/cart.js';

  const cart = inject(Cart);
}`,
        '<p>c</p>',
      ),
    });
    const mjs = emitComponentModule(graph, graph.components.get('x-c')!);
    expect(mjs).not.toContain('@fudic/di');
    expect(mjs).not.toContain('injectFrom');
  });

  it('opens the route container in the route module, and only when the page has DI', () => {
    const withDi = graphOf({
      '/app/home.fud': page(['x-user'], '<x-user></x-user>'),
      '/app/x-user.fud': component('x-user', CONSUMER, '<p>@(cart.total)</p>'),
    });
    const page1 = routeModuleOf(withDi);
    expect(page1).toContain('export async function page($w, data, io, $ioc, $props) {');
    expect(page1).toContain('const $root = $ioc ?? iocRoot();');
    expect(page1).toMatch(/renderXUser\(\$w, \$h\d+, \{ {2}\}, \$root\);/u);

    const without = graphOf({
      '/app/home.fud': page(['x-plain'], '<x-plain></x-plain>'),
      '/app/x-plain.fud': component('x-plain', '', '<p>plain</p>'),
    });
    const page2 = routeModuleOf(without);
    expect(page2).not.toContain('iocRoot');
    expect(page2).not.toContain('$root');
  });
});

describe('the emit never asks the DOM who a container hangs from', () => {
  /**
   * The owning ancestor can be N1 — it declares providers, injects nothing and runs not a
   * line in the browser — so climbing the element tree would find its host and find no
   * container. And the hydration cascade climbs by TAG, in post-order, so when a component
   * wakes up neither its parent nor its owning ancestor need be alive. The list of
   * exceptions is empty, and that is the point of writing it down.
   */
  const dir = fileURLToPath(new URL('../../src/emit', import.meta.url));
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));

  it('has sources to look at', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it('emits no container resolution that walks the tree', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const source = readFileSync(join(dir, file), 'utf8');
      // `$ioc`/`$own` are the only two names a container ever travels under, so a walker in
      // the same line as either of them is the whole of what this forbids.
      for (const line of source.split('\n')) {
        if (!/\$ioc|\$own|provideIn|injectFrom/u.test(line)) continue;
        if (/getRootNode|closest\(|parentElement/u.test(line)) offenders.push(line.trim());
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('the published blocks', () => {
  it('writes fud-ioc only when somebody owns a container, and fud-di only when something was published', () => {
    const withDi = graphOf({
      '/app/home.fud': page(['x-user'], '<x-user></x-user>'),
      '/app/x-user.fud': component('x-user', CONSUMER, '<p>@(cart.total)</p>'),
    });
    const code = routeModuleOf(withDi);

    // Guarded in the EMITTED code and not here: whether anything owns a container is a fact
    // about the render, not about the compilation — a `@foreach` decides how many owners
    // there are, and the compiler cannot know.
    expect(code).toContain('const $iocMap = $root.map();');
    expect(code).toContain(
      "if ($iocMap[0].length > 1) $w.raw(jsonScript('fud-ioc', $iocMap));",
    );
    // Asked of THIS response's container, never of the module: two responses rendered at
    // the same time publish into two containers, and a page must write its own.
    expect(code).toContain('const $seed = publishedSeed($root);');
    expect(code).toContain("if ($seed !== null) $w.raw(jsonScript('fud-di', $seed));");
  });

  it('writes neither on a page without a single DI call', () => {
    const without = graphOf({
      '/app/home.fud': page(['x-plain'], '<x-plain></x-plain>'),
      '/app/x-plain.fud': component(
        'x-plain',
        `@code {
  import { signal } from '@fudic/core';
  const n = signal(0);
}`,
        '<p>@(n())</p>',
      ),
    });
    const code = routeModuleOf(without);

    expect(code).not.toContain('fud-ioc');
    expect(code).not.toContain('fud-di');
    expect(code).not.toContain('publishedSeed');
  });
});

describe('a route with a layout', () => {
  it('opens the container in the route and forwards it down the chain', () => {
    const files = {
      '/app/r.fud': `<link rel="layout" href="./l.fud"><link rel="component" href="./x-user.fud"><x-user></x-user>`,
      '/app/l.fud':
        '<!DOCTYPE html><html><head>@RenderHead()</head><body>@RenderBody()</body></html>',
      '/app/x-user.fud': component('x-user', CONSUMER, '<p>@(cart.total)</p>'),
    };
    const graph = resolveDocument('/app/r.fud', memoryIo(files)).value;

    const route = emitRouteModule(graph);
    expect(route).toContain('const $root = $ioc ?? iocRoot();');
    expect(route).toMatch(/renderXUser\(\$w, \$h\d+, \{ {2}\}, \$root\);/u);
    // A layout owns no container: it hands on the one the route opened. The layout props
    // ride behind it (SDD-40 §3.4) and are as much not the layout's own.
    expect(route).toContain('}, $root, $props);');
    expect(emitLayoutModule(graph, graph.layouts[0]!)).toContain(
      'export async function layout($w, data, io, route, $ioc, $props) {',
    );
  });
});

describe('the client chunk', () => {
  const CONSUMER_WITH_PROPS = `@code {
  import { inject } from '@fudic/di';
  import { Cart } from './services/cart.js';

  const { label, variant = 'default' } = props<{ label: string; variant?: string }>();
  const cart = inject(Cart);
}`;

  const graph = (): ReturnType<typeof resolveComponents> =>
    graphOf({
      '/app/home.fud': page(['x-user'], '<x-user label="a"></x-user>'),
      '/app/x-user.fud': component('x-user', CONSUMER_WITH_PROPS, '<p>@(cart.total)@(label)</p>'),
    });

  it('destructures the node in the LAST hole, behind every prop', () => {
    const chunk = emitComponentClientModule(graph(), graph().components.get('x-user')!);
    expect(chunk).toContain("let [$dom, $shadow, label, variant, $p4] = $props; variant ??= ('default');");
    // No node — an instance the browser created — resolves from the view that created it (SDD-85).
    expect(chunk).toContain('const $ioc = $container($p4 ?? $scopeOf($dom.host($shadow)));');
    expect(chunk).toContain('const cart = injectFrom($ioc, Cart);');
  });

  it('does not move an index of updateGuards: the node is behind them', () => {
    const chunk = emitComponentClientModule(graph(), graph().components.get('x-user')!);
    expect(chunk).toContain('if (2 in $p) label = $p[2];');
    expect(chunk).toContain("if (3 in $p) variant = $p[3] ?? ('default')");
    expect(chunk).not.toContain('4 in $p');
  });

  it('imports the injector and the page tree, and nothing when nobody injects', () => {
    const chunk = emitComponentClientModule(graph(), graph().components.get('x-user')!);
    expect(chunk).toContain(`import { injectFrom } from '@fudic/di';`);
    expect(chunk).toContain(`import { containerOf as $container } from '@fudic/di/page';`);

    const plain = graphOf({
      '/app/home.fud': page(['x-plain'], '<x-plain></x-plain>'),
      '/app/x-plain.fud': component('x-plain', '', '<p>plain</p>'),
    });
    expect(emitComponentClientModule(plain, plain.components.get('x-plain')!)).not.toContain(
      '@fudic/di',
    );
  });
});

describe('the IoC module of a component', () => {
  const files = {
    '/app/home.fud': page(['x-owner', 'x-user'], '<x-owner></x-owner>'),
    '/app/x-owner.fud': component('x-owner', PROVIDER, '<x-user></x-user>'),
    '/app/x-user.fud': component('x-user', CONSUMER, '<p>@(cart.total)</p>'),
  };

  it('carries the registrations of the tag, into the container the map gives it', () => {
    const graph = graphOf(files);
    const code = emitComponentIocModule(graph.components.get('x-owner')!);

    expect(code?.split('\n')).toEqual([
      `import { provideIn } from '@fudic/di';`,
      `import { Cart } from './services/cart.js';`,
      '',
      'export function register($own) {',
      '  provideIn($own, Cart, () => new Cart());',
      '}',
    ]);
  });

  it('does not exist for a component that only injects', () => {
    const graph = graphOf(files);
    expect(emitComponentIocModule(graph.components.get('x-user')!)).toBeNull();
  });

  it('takes a provider the cut did not catch too: it is a registration like any other', () => {
    // Under another name the call is no top-level `provide` to the cut, so it stays the
    // browser's — and a registration there belongs to the IoC module all the same.
    const graph = graphOf({
      '/app/home.fud': page(['x-late'], '<x-late></x-late>'),
      '/app/x-late.fud': component(
        'x-late',
        `@code {
  import { provide as give } from '@fudic/di';
  import { Cart } from './services/cart.js';

  give(Cart, () => new Cart());
}`,
        '<p>late</p>',
      ),
    });
    const comp = graph.components.get('x-late')!;

    expect(emitComponentIocModule(comp)).toContain('provideIn($own, Cart, () => new Cart());');
    // And it is NOT in the chunk: `$own` does not exist on that side at all.
    expect(emitComponentClientModule(graph, comp)).not.toContain('provideIn');
  });

  it('hallazgo 87: a token declared in the @code comes with the registration that names it', () => {
    const graph = graphOf({
      '/app/home.fud': page(['x-token'], '<x-token></x-token>'),
      '/app/x-token.fud': component(
        'x-token',
        `@code {
  import { provide, token } from '@fudic/di';

  const BASE = 40;
  const NOTHING = token<number>("nothing");
  const unrelated = 1;
  provide(NOTHING, () => BASE + 2);
}`,
        '<p>token</p>',
      ),
    });
    const code = emitComponentIocModule(graph.components.get('x-token')!)!;

    expect(code).toContain(`import { provide, token } from '@fudic/di';`);
    expect(code).toContain('const NOTHING = token<number>("nothing");');
    expect(code).toContain('const BASE = 40;');
    // Declared before it is registered, as in the source; what nothing registered names stays out.
    expect(code.indexOf('const NOTHING')).toBeLessThan(code.indexOf('provideIn($own, NOTHING'));
    expect(code).not.toContain('unrelated');
  });

  it('carries every registration into one module, in source order', () => {
    const graph = graphOf({
      '/app/home.fud': page(['x-both'], '<x-both></x-both>'),
      '/app/x-both.fud': component(
        'x-both',
        `@code {
  import { provide } from '@fudic/di';
  import { Cart, Clock } from './services/cart.js';

  provide(Cart, () => new Cart());

  provide(Clock, () => new Clock());
}`,
        '<p>both</p>',
      ),
    });

    // One `register`, both registrations, and the order they were WRITTEN in: a registration
    // that overrides another has to lose or win the same way it does in the source.
    expect(emitComponentIocModule(graph.components.get('x-both')!)?.split('\n')).toEqual([
      `import { provideIn } from '@fudic/di';`,
      `import { Cart, Clock } from './services/cart.js';`,
      '',
      'export function register($own) {',
      '  provideIn($own, Cart, () => new Cart());',
      '  provideIn($own, Clock, () => new Clock());',
      '}',
    ]);
  });

  it('answers the three questions the plugin asks of a component', () => {
    const graph = graphOf(files);
    expect(ownsContainer(graph.components.get('x-owner')!)).toBe(true);
    expect(ownsContainer(graph.components.get('x-user')!)).toBe(false);
    expect(usesDependencyInjection(graph.components.get('x-user')!)).toBe(true);
    expect(hasDependencyInjection(graph)).toBe(true);
    expect(iocName('x-owner')).toBe('x-owner.ioc');
  });

  it('says no for a graph without a single DI call', () => {
    const graph = graphOf({
      '/app/home.fud': page(['x-plain'], '<x-plain></x-plain>'),
      '/app/x-plain.fud': component('x-plain', '', '<p>plain</p>'),
    });
    expect(hasDependencyInjection(graph)).toBe(false);
    expect(usesDependencyInjection(graph.components.get('x-plain')!)).toBe(false);
  });
});

describe('an owner that injects what it provides, created in the browser (SDD-85)', () => {
  it('resolves from the container it opens, as the server does from `$own`', () => {
    const BOTH = `@code {
  import { inject, provide } from '@fudic/di';
  import { Cart } from './services/cart.js';

  provide(Cart, () => new Cart());
  const cart = inject(Cart);
}`;
    const graph = graphOf({
      '/app/home.fud': page(['x-both'], '<x-both></x-both>'),
      '/app/x-both.fud': component('x-both', BOTH, '<p>@(cart.total)</p>'),
    });
    const chunk = emitComponentClientModule(graph, graph.components.get('x-both')!);
    expect(chunk).toContain(
      'const $ioc = $container($ownScope($dom.host($shadow), ($o) => { const $c = $createChild($container($o), "x-both"); $register($c); return $c; }));',
    );
    expect(chunk).toContain("import { injectFrom, createChild as $createChild } from '@fudic/di';");
    expect(chunk).toContain('const cart = injectFrom($ioc, Cart);');
  });
});
