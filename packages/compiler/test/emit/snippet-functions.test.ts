/**
 * SDD-95 §4.7, criteria 7, 10 and 11: on the server a `@render` is a call to a function, and the
 * function is the code the page would have run in place.
 *
 * The documents are compared with what `main` rendered when every call was the snippet's markup
 * pasted in place (2026-12-20), byte for byte; the modules, with how many times the markup is in
 * them.
 */
import { describe, expect, it } from 'vitest';
import { resolveDocument } from '../../src/emit/resolve.js';
import { emitComponentClientModule, emitComponentModule, emitRouteModule, resolveComponents } from '../../src/emit/index.js';
import { memoryIo, renderPageHtml, withLayout } from './_support.js';

const UI = [
  "@snippet card(title: string, tone: string = 'info') { <article class=\"card @tone\"><h3>@title</h3>@render badge(tone)</article> }",
  '@snippet badge(label: string) { <b class="badge">@label</b> }',
  '@snippet row() { <li>@item.name: @item.qty</li> }',
].join('\n');

const PAGE =
  '<link rel="layout" href="./_layout.fud">\n<link rel="snippet" href="./ui.fud">\n<head><title>t</title></head>\n' +
  '<main>@render card("Uno") @render card("Dos", "warn")\n<ul>@foreach (const item of data.items) key (item.name) { @render row() }</ul></main>\n';

const graph = resolveDocument('/home.fud', memoryIo(withLayout({ '/home.fud': PAGE, '/ui.fud': UI }))).value;
const DATA = { items: [{ name: 'a', qty: 1 }, { name: 'b<', qty: 2 }] };

/** The functions a module declares, by name, with their parameters after `$w`. */
const functions = (module: string): Map<string, string[]> =>
  new Map(
    [...module.matchAll(/^function (\$markup\d+)\(\$w(?:, )?([^)]*)\) \{$/gmu)].map((m) => [m[1]!, m[2] === '' ? [] : m[2]!.split(', ')]),
  );

describe('the page paints what the markup pasted in place painted (criteria 10, 11)', () => {
  it('byte for byte the document of main', async () => {
    expect(await renderPageHtml(graph, DATA)).toBe(
      '<!DOCTYPE html><html><head><title>t</title></head><body><main>' +
        '<article class="card info"><h3>Uno</h3><b class="badge">info</b></article> ' +
        '<article class="card warn"><h3>Dos</h3><b class="badge">warn</b></article> ' +
        '<ul> <li>a: 1</li> <!----> <li>b&lt;: 2</li> <!----></ul></main></body></html>',
    );
  });
});

describe('each @render is a call (§4.7)', () => {
  const module = emitRouteModule(graph);
  const fns = functions(module);

  it('two calls of one snippet are one function, whatever they pass', () => {
    // `card` twice, `badge` inside it, `row` inside the loop: three functions.
    expect(fns.size).toBe(3);
    expect(module.match(/<article/gu) ?? []).toHaveLength(0); // built as a start tag: its class is computed
    expect(module.match(/<h3>/gu)).toHaveLength(1);
    expect(module.match(/class=\\"badge\\"/gu)).toHaveLength(1);
  });

  it('a parameter the call omits takes the default of the signature (criterion 11)', () => {
    expect(module).toMatch(/\$markup\d+\(\$w, "Uno", 'info', \$markup\d+\);/u);
    expect(module).toMatch(/\$markup\d+\(\$w, "Dos", "warn", \$markup\d+\);/u);
  });

  it('a snippet that renders another receives that function and calls it (criterion 11)', () => {
    const card = [...fns].find(([, params]) => params.length === 3)!;
    const badge = card[1][2]!;
    expect(fns.has(badge)).toBe(true);
    expect(module).toContain(`  ${badge}($w, `);
  });

  it('a name of the call site is a parameter, passed as the call sees it (criterion 10)', () => {
    // `row` reads `item`, the caller's loop variable: it is in the signature, and each call
    // passes the `item` of its own turn.
    const row = [...fns].find(([, params]) => params.includes('item'))!;
    expect(row[1]).toEqual(['item']);
    expect(module).toContain(`for (const item of data.items) {`);
    expect(module).toContain(`${row[0]}($w, item);`);
  });
});

/** About 10 KB of static markup, and one hole. */
const BIG_BODY = Array.from({ length: 250 }, (_, i) => `<p class="l${i % 7}">lorem ipsum dolor sit amet</p>`).join('');
const BIG = `@snippet big(n: number) { <section class="big">${BIG_BODY}<output>@n</output></section> }`;
const CALLS = Array.from({ length: 10 }, (_, i) => `@render big(${i + 1})`).join('\n');

describe('a snippet of 10 KB called 10 times (criterion 7)', () => {
  it('its markup is once in the server module of the page, which paints it ten times', async () => {
    const big = resolveDocument(
      '/home.fud',
      memoryIo(withLayout({
        '/home.fud': `<link rel="layout" href="./_layout.fud">\n<link rel="snippet" href="./big.fud">\n<head><title>t</title></head>\n<main>${CALLS}</main>\n`,
        '/big.fud': BIG,
      })),
    ).value;
    expect(BIG_BODY.length).toBeGreaterThan(10_000);
    const module = emitRouteModule(big);
    expect(module.match(/lorem ipsum/gu)).toHaveLength(250);
    expect(functions(module).size).toBe(1);
    const html = await renderPageHtml(big, {});
    expect(html.match(/lorem ipsum/gu)).toHaveLength(2500);
    for (let n = 1; n <= 10; n += 1) expect(html).toContain(`<output>${n}</output></section>`);
  });

  it('in a component that hydrates: once in its server module, and once in its client half', () => {
    const components = resolveComponents(
      '/p.fud',
      memoryIo({
        '/p.fud': '<link rel="component" href="./x-big.fud">\n<html><head></head><body><x-big></x-big></body></html>\n',
        '/big.fud': BIG,
        '/x-big.fud': [
          '<link rel="snippet" href="./big.fud">',
          '@code {',
          "  import { signal } from '@fudic/core';",
          '  const n = signal(0);',
          '}',
          '<x-big><template shadowrootmode="open"><button @click=@(() => n.set(n() + 1))>+</button>',
          CALLS,
          '</template></x-big>',
          '',
        ].join('\n'),
      }),
    );
    const comp = components.components.get('x-big')!;
    expect(emitComponentModule(components, comp).match(/lorem ipsum/gu)).toHaveLength(250);
    // The client half creates each call from one shared template (SDD-85 §4.1).
    expect(emitComponentClientModule(components, comp).match(/lorem ipsum/gu)).toHaveLength(250);
  });
});
