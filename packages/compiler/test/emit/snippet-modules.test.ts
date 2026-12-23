/**
 * SDD-95 §4.7: the server function of a snippet, as a module of its own (what `@fudic/vite`
 * names by content) and as a declaration of the page; and when a `@render` cannot be a function
 * and stays where it is written.
 */
import { describe, expect, it } from 'vitest';
import { resolveDocument } from '../../src/emit/resolve.js';
import { emitRouteModule } from '../../src/emit/index.js';
import { receivedNames, unpad, type SnippetModule } from '../../src/emit/snippets.js';
import type { EmitMapping } from '../../src/emit/writer.js';
import { memoryIo, renderPageHtml, withLayout } from './_support.js';

/** A route of `body` that links `snippets` as `./ui.fud`. */
function graphOf(snippets: string, body: string, code = '') {
  const page = `<link rel="layout" href="./_layout.fud">\n<link rel="snippet" href="./ui.fud">\n${code}<head><title>t</title></head>\n${body}\n`;
  return resolveDocument('/home.fud', memoryIo(withLayout({ '/home.fud': page, '/ui.fud': snippets }))).value;
}

/** The modules a route asks the host for, and the route module. */
function modules(snippets: string, body: string, code = ''): { route: string; asked: { code: string; mappings: readonly EmitMapping[] }[] } {
  const asked: { code: string; mappings: readonly EmitMapping[] }[] = [];
  const snippetModule: SnippetModule = (text, mappings) => {
    asked.push({ code: text, mappings });
    return `fudic:snippet/${asked.length}`;
  };
  return { route: emitRouteModule(graphOf(snippets, body, code), { snippetModule }), asked };
}

describe('a function as a module of its own', () => {
  it('the route imports it by the name the host gives, once for two calls of the same code', () => {
    const { route, asked } = modules('@snippet badge(label: string) { <b class="badge">@label</b> }', '<p>@render badge("a") @render badge("b")</p>');
    expect(asked).toHaveLength(1);
    expect(route).toMatch(/^import \$markup0 from "fudic:snippet\/1";$/mu);
    expect(route).not.toMatch(/^function \$markup0/mu);
    const code = asked[0]!.code;
    // Its own pieces, and the writer's helper that encodes them.
    expect(code).toContain("import { statics } from '@fudic/ssr';");
    expect(code).toMatch(/^const \$S = statics\(/mu);
    expect(code).toMatch(/^export default function \(\$w, \S+\) \{$/mu);
  });

  it('a function with no piece of its own imports nothing to write one', () => {
    const { asked } = modules('@snippet bare(label: string) { @label }', '<p>@render bare("a")</p>');
    const code = asked[0]!.code;
    expect(code).not.toContain('@fudic/ssr');
    expect(code).not.toContain('$S');
    expect(code).toMatch(/^export default function \(\$w, \S+\) \{$/mu);
  });

  it('a start tag built when painting brings startTag', () => {
    const { asked } = modules('@snippet tagged(tone: string) { <b class="badge" class:on=@(tone === "on")>x</b> }', '<p>@render tagged("on")</p>');
    const code = asked[0]!.code;
    expect(code).toContain("import { statics, startTag } from '@fudic/ssr';");
  });

  it('a summary inside it brings summaryEntriesOf from @fudic/forms', () => {
    const { asked } = modules(
      '@snippet sum() { <div summary=@signupForm fields></div> }',
      '<form control=@signupForm>@render sum()</form>',
      "@code {\n  import { signupForm } from './signup.form';\n}\n",
    );
    const code = asked[0]!.code;
    expect(code).toContain("import { summaryEntriesOf } from '@fudic/forms';");
  });

  it('an argument longer than its parameter leaves no padding in the module, and its mappings follow', () => {
    const { asked } = modules(
      '@snippet card(title: string) { <h3>@title</h3><p>@(title instanceof Object ? "o" : "p")</p> }',
      '<main>@render card("a title much longer than its parameter")</main>',
    );
    const { code, mappings } = asked[0]!;
    expect(code).not.toMatch(/[\u1401-\u14ff] /u);
    expect(mappings.length).toBeGreaterThan(0);
    for (const m of mappings) expect(m.generatedOffset).toBeLessThanOrEqual(code.length);
  });
});

describe('a snippet whose body starts with another @render', () => {
  it('two regions that start together: the outer one is a function, and it paints what the copy painted', async () => {
    const graph = graphOf(
      '@snippet outer(x: string) {@render inner(x)<i>@x</i>}\n@snippet inner(y: string) { <b>@y</b> }',
      '<p>@render outer("a")</p>',
    );
    const route = emitRouteModule(graph);
    expect(route.match(/^function \$markup\d+/gmu)?.length).toBeGreaterThan(0);
    expect(await renderPageHtml(graph, {})).toContain('<p><b>a</b><i>a</i></p>');
  });
});

describe('when a @render stays where it is written', () => {
  it('receivedNames: the names read from the call site, or null when the body would not survive a function', () => {
    expect(receivedNames(['a'], '$w.text(a + b + Math.max(1, 2));')).toEqual(['b']);
    expect(receivedNames([], '$w.text(this.x);')).toBeNull();
    expect(receivedNames([], '$w.text(arguments[0]);')).toBeNull();
    expect(receivedNames([], "$w.text(eval('1'));")).toBeNull();
    expect(receivedNames([], 'count = count + 1;')).toBeNull();
    // A body that does not parse as a function's.
    expect(receivedNames([], '$w.text(')).toBeNull();
  });
});

describe('unpad: the padding an argument left after its parameter', () => {
  it('goes, but for one space before a word, and every offset after it moves back with it', () => {
    const { text, at } = unpad('f(\u1401    ) + \u1402   in x;');
    expect(text).toBe('f(\u1401) + \u1402 in x;');
    // Before the first cut, nothing moves; after it, four places; after the second, six.
    expect(at(1)).toBe(1);
    expect(at('f(\u1401    )'.length)).toBe('f(\u1401)'.length);
    expect(at('f(\u1401    ) + \u1402   in'.length)).toBe('f(\u1401) + \u1402 in'.length);
  });
});
