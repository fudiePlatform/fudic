/**
 * SDD-95 §4.1–§4.3, §4.7: the corners of the server emitter that writes bytes — a start tag built
 * when painting with the attributes the compiler adds, the host of a component in a layout's
 * slotted hole, the source stamp, and the `@render` calls that stay written in place.
 */
import { describe, expect, it } from 'vitest';
import { resolveDocument } from '../../src/emit/resolve.js';
import { emitComponentClientModule, emitComponentModule, emitLayoutModule, emitRouteModule } from '../../src/emit/index.js';
import { inParts, renderName } from '../../src/emit/markup.js';
import { parse, memoryIo, renderPageHtml, withLayout } from './_support.js';

const COMPONENT = (tag: string, inner: string): string =>
  `<${tag}>\n  <template shadowrootmode="open">${inner}</template>\n</${tag}>\n`;

describe('names and predicates', () => {
  it('renderName skips an empty segment of a tag', () => {
    expect(renderName('app-button')).toBe('renderAppButton');
    expect(renderName('app--x')).toBe('renderAppX');
  });

  it('only a route goes out in parts', () => {
    expect(inParts(parse(COMPONENT('app-x', '@await (p) { <i>x</i> }')))).toBe(false);
  });
});

describe('the source stamp, on the start tags built when painting', () => {
  it('a component host and an element with a class: carry data-fud-src', () => {
    const files = withLayout({
      '/home.fud':
        '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./app-x.fud">\n<head><title>t</title></head>\n' +
        '<app-x></app-x>\n<p class="a" class:b=@data.on>p</p>\n',
      '/app-x.fud': COMPONENT('app-x', '<i>x</i>'),
    });
    const graph = resolveDocument('/home.fud', memoryIo(files)).value;
    const code = emitRouteModule(graph, { sourceLocations: (file, offset) => `${file}#${offset}` });
    expect(code).toMatch(/\$h\d*\.set\('data-fud-src', "\/home\.fud#\d+"\);/u);
    expect(code).toMatch(/\$t\d*\.set\('data-fud-src', "\/home\.fud#\d+"\);/u);
  });
});

describe('a hole a slot seals, in a layout', () => {
  const LAYOUT =
    '<!DOCTYPE html>\n<html><head>\n<link rel="component" href="./x-frame.fud">\n@RenderHead()\n</head>\n' +
    '<body><x-frame>@RenderBody(slot: "main")</x-frame></body>\n</html>\n';

  it('a component host at its root is named by the slot, after what the child writes', async () => {
    const files = withLayout(
      {
        '/home.fud': '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./app-x.fud">\n<app-x></app-x>\n',
        '/app-x.fud': COMPONENT('app-x', '<i>x</i>'),
        '/x-frame.fud': COMPONENT('x-frame', '<slot name="main"></slot>'),
      },
      LAYOUT,
    );
    const graph = resolveDocument('/home.fud', memoryIo(files)).value;
    expect(emitRouteModule(graph)).toMatch(/\$h\d*\.last\('slot', "main"\);/u);
    expect(await renderPageHtml(graph, {})).toContain('<app-x slot="main">');
  });

  it('an element built when painting at its root is named by the slot too', async () => {
    const files = withLayout(
      {
        '/home.fud': '<link rel="layout" href="./_layout.fud">\n<p class="a" class:b=@data.on>p</p>\n',
        '/x-frame.fud': COMPONENT('x-frame', '<slot name="main"></slot>'),
      },
      LAYOUT,
    );
    const graph = resolveDocument('/home.fud', memoryIo(files)).value;
    expect(emitRouteModule(graph)).toMatch(/\$t\d*\.set\('slot', "main"\);/u);
    expect(await renderPageHtml(graph, { on: true })).toContain('<p class="a b" slot="main">p</p>');
  });
});

describe('a <script> of the layout built when painting', () => {
  it('takes the nonce from io, as one written in place does', () => {
    const layout =
      '<!DOCTYPE html>\n<html><head>@RenderHead()</head>\n' +
      '<body>@RenderBody()<script data-x="1" data-x="2">console.log(1)</script></body>\n</html>\n';
    const graph = resolveDocument(
      '/home.fud',
      memoryIo(withLayout({ '/home.fud': '<link rel="layout" href="./_layout.fud">\n<p>x</p>\n' }, layout)),
    ).value;
    const layoutModule = emitLayoutModule(graph, graph.layouts[0]!);
    expect(layoutModule).toMatch(/if \(io\.nonce\) \$t\d*\.set\('nonce', io\.nonce\);/u);
  });
});

describe('a @render that stays written in place', () => {
  /** The route module and the page of `body`, linking `snippets`. */
  function routeOf(snippets: string, body: string) {
    const page = `<link rel="layout" href="./_layout.fud">\n<link rel="snippet" href="./ui.fud">\n<head><title>t</title></head>\n${body}\n`;
    const graph = resolveDocument('/home.fud', memoryIo(withLayout({ '/home.fud': page, '/ui.fud': snippets }))).value;
    return { graph, code: emitRouteModule(graph) };
  }

  it('a body that reads eval: no function, and the page paints the same', async () => {
    const { graph, code } = routeOf('@snippet s(n: number) { <p>@(eval("1 + 1") + n)</p> }', '<main>@render s(2)</main>');
    expect(code).not.toMatch(/^function \$markup/mu);
    expect(await renderPageHtml(graph, {})).toContain('<main><p>4</p></main>');
  });

  it('a body with a block of code: no function', () => {
    const { code } = routeOf('@snippet s(n: number) { @{ const twice = n * 2; } <p>@twice</p> }', '<main>@render s(2)</main>');
    expect(code).not.toMatch(/^function \$markup/mu);
  });
});

describe('a bound field built when painting', () => {
  it('keeps its aria-invalid behind the condition that decides it', () => {
    const page =
      '<link rel="layout" href="./_layout.fud">\n@code {\n  import { signupForm } from \'./signup.form\';\n}\n' +
      '<form control=@signupForm><input control=@signupForm.email class:on=@data.on></form>\n';
    const graph = resolveDocument('/home.fud', memoryIo(withLayout({ '/home.fud': page }))).value;
    expect(emitRouteModule(graph)).toMatch(/if \([^)]*\.touched\(\) && [^)]*\.errors\(\)\) \$t\d*\.set\("aria-invalid", "true"\);/u);
  });
});

describe('a snippet whose markup has blocks side by side', () => {
  it('the function writes the separator between them, as the copy did', async () => {
    const page = '<link rel="layout" href="./_layout.fud">\n<link rel="snippet" href="./ui.fud">\n<main>@render m(true) @render m(false)</main>\n';
    const ui = '@snippet m(a: boolean) {@if (a) {<i>1</i>}@if (!a) {<b>2</b>}<u>u</u>}';
    const graph = resolveDocument('/home.fud', memoryIo(withLayout({ '/home.fud': page, '/ui.fud': ui }))).value;
    expect(emitRouteModule(graph)).toMatch(/^function \$markup\d+/mu);
    expect(await renderPageHtml(graph, {})).toContain('<main>');
  });
});

describe('a snippet in a component that hydrates', () => {
  const COMP =
    `<link rel="snippet" href="./ui.fud">\n@code {\n  import { signal } from '@fudic/core';\n  const on = signal(false);\n  const n = signal(1);\n  function flip() { on.set(!on()); }\n}\n` +
    `<app-x>\n  <template shadowrootmode="open"><button @click=@flip>b</button><p>@render m("x", "y")</p></template>\n</app-x>\n`;
  const UI = '@snippet m(a: string, b: string) {<i>@a</i>@n()@n()@if (true) {<b>@b</b>}@n()}';
  const files = withLayout({
    '/home.fud': '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./app-x.fud">\n<app-x></app-x>\n',
    '/app-x.fud': COMP,
    '/ui.fud': UI,
  });

  it('the server function writes the separator a block needs after a text, as the copy did', async () => {
    const graph = resolveDocument('/home.fud', memoryIo(files)).value;
    const module = emitComponentModule(graph, graph.components.get('app-x')!);
    // One function, which receives the component's signal from the call site.
    expect(module).toMatch(/^function \$markup0\(\$w, \S+, \S+, n\) \{$/mu);
    expect(await renderPageHtml(graph, {})).toContain('<p><i>x</i>11<!----><b>y</b>1</p>');
  });

  it('the client half names the markup of the call as one piece of its template', () => {
    const graph = resolveDocument('/home.fud', memoryIo(files)).value;
    const client = emitComponentClientModule(graph, graph.components.get('app-x')!);
    expect(client).toContain('$templatePart`');
  });
});
