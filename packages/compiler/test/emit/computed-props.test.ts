/**
 * A `computed` that reads a prop handed by value follows it: a prop is a `let` that `u` reassigns,
 * so the emit gives the `computed` a source of its own, `$in`, that `u` moves.
 */
import { describe, expect, it } from 'vitest';
import { emitComponentClientModule, resolveComponents } from '../../src/emit/index.js';
import { memoryIo } from './_support.js';

const CHILD = `@code {
  const { value } = props<{ value: Signal<number> }>();
}

<x-child>
  <template shadowrootmode="open"><p>@value()</p></template>
</x-child>
`;

/** The browser module of a component with this `@code` and this view. */
function emitted(code: string, view: string): string {
  const source = `<link rel="component" href="./x-child.fud">

@code {
${code}
}

<x-one>
  <template shadowrootmode="open">${view}</template>
</x-one>
`;
  const page = '<link rel="component" href="./x-one.fud">\n<x-one></x-one>\n';
  const graph = resolveComponents('/page.fud', memoryIo({ '/page.fud': page, '/x-one.fud': source, '/x-child.fud': CHILD }));
  return emitComponentClientModule(graph, graph.components.get('x-one')!);
}

const FOLLOWS = '() => ($in(), (';

describe('a computed over the props', () => {
  it('reads the source that the update moves, before the view is painted again', () => {
    const js = emitted('  const { value = 0 } = props<{ value?: number }>();\n  const twice = computed(() => value * 2);', '<p>@twice()</p>');
    expect(js).toContain('const $in = $signal({});');
    expect(js).toContain('const twice = computed(() => ($in(), (() => value * 2)()));');
    expect(js).toMatch(/u: \(\$p\) => \{ if \(2 in \$p\) value = [^;]+; \$in\.set\(\{\}\); \$a\(\);/u);
    expect(js).toMatch(/import \{[^}]*signal as \$signal[^}]*\} from '@fudic\/core'/u);
  });

  it('is followed by the update and by nothing else: no subscription repaints the same twice', () => {
    const js = emitted('  const { kind } = props<{ kind: "a" | "b" | undefined }>();\n  const big = computed(() => kind === "a");', '<p>@big()</p>');
    expect(js).toContain(FOLLOWS);
    expect(js).not.toContain('$subIf');
  });

  it('a prop that may hold a source is watched too', () => {
    const js = emitted('  const { ctrl } = props<{ ctrl: Control<string> }>();\n  const text = computed(() => ctrl());', '<p>@text()</p>');
    expect(js).toContain(FOLLOWS);
    expect(js).toContain('$subIf(text, $u)');
  });

  it('reads it through a function, and over several in one line', () => {
    const js = emitted(
      '  const { a, b } = props<{ a: number; b: number }>();\n  function sum() { return a + b; }\n  const one = computed(() => sum()), two = computed(() => b);',
      '<p>@one() @two()</p>',
    );
    expect(js).toContain('one = computed(() => ($in(), (() => sum())()))');
    expect(js).toContain('two = computed(() => ($in(), (() => b)()))');
  });

  it('a function given by name, and one that only the browser has', () => {
    const js = emitted(
      '  const { a } = props<{ a: number }>();\n  const more = () => a + 1;\n  const shown = computed(more);\n  const late = computed(() => a * 3);\n  function tell() { console.log(late()); }',
      '<button @click=@tell>@shown()</button>',
    );
    expect(js).toContain('shown = computed(() => ($in(), (more)()))');
    expect(js).toContain('late = computed(() => ($in(), (() => a * 3)()))');
  });

  it('one that a child follows keeps its cell', () => {
    const js = emitted('  const { a } = props<{ a: number }>();\n  const more = computed(() => a + 1);', '<x-child .value=@more></x-child>');
    expect(js).toMatch(/more = (?:\$p\d+ \?\? )?computed\(\(\) => \(\$in\(\), \(\(\) => a \+ 1\)\(\)\)\)/u);
  });

  it('one that reads an injected service too', () => {
    const js = emitted(
      '  import { inject } from "@fudic/di";\n  const { a } = props<{ a: number }>();\n  const cart = inject(Cart);\n  const total = computed(() => cart.items().length * a);',
      '<p>@total()</p>',
    );
    expect(js).toContain('const total = computed(() => ($in(), (() => cart.items().length * a)()))');
  });
});

describe('nobody else pays for it', () => {
  it.each([
    ['a computed over a signal', '  const { a } = props<{ a: number }>();\n  const n = signal(1);\n  const twice = computed(() => n() * 2);', '<p>@twice() @a</p>'],
    ['a prop that is a signal', '  const { a } = props<{ a: Signal<number> }>();\n  const twice = computed(() => a() * 2);', '<p>@twice()</p>'],
    ['no props', '  const n = signal(1);\n  const k = 2;\n  const twice = computed(() => n() * k);', '<p>@twice()</p>'],
    ['a computed of nothing, that does not run', '  const { a } = props<{ a: number }>();\n  const none = computed();', '<p>@none() @a</p>'],
  ])('%s', (_what, code, view) => {
    expect(emitted(code, view)).not.toContain('$in');
  });
});

describe('a declaration that shares its line', () => {
  const INJECT = '  import { inject } from "@fudic/di";\n';
  it.each([
    ['with an injected service', `${INJECT}  const cart = inject(Cart), total = computed(() => cart.n() * 2);`, '@total()', ['cart = injectFrom($ioc, Cart)', 'total = computed(() => cart.n() * 2)']],
    ['with a constant', '  const k = 2, n = signal(1), twice = computed(() => n() * k);', '@twice() @k', ['k = 2', 'n = signal(1)', 'twice = computed(() => n() * k)']],
    ['with the props, first', '  const { a } = props<{ a: number }>(), twice = computed(() => a * 2);', '@twice()', ['twice = computed(() => ($in(), (() => a * 2)()))']],
    ['with the props, last', '  const n = signal(1), { a } = props<{ a: number }>();', '@n() @a', ['n = signal(1)']],
    ['with the props, in the middle', '  const k = 2, { a } = props<{ a: number }>(), n = signal(k);', '@n() @a', ['k = 2', 'n = signal(k)']],
  ])('%s, is whole in the browser, and once', (_what, code, view, declared) => {
    const js = emitted(code, `<p>${view}</p>`);
    for (const one of declared) expect(js.split(one)).toHaveLength(2);
    expect(js).not.toContain('props<');
  });
});
