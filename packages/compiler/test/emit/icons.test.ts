/**
 * The icons of the guide in a page: which ones it uses, from its CSS and from its props of type
 * `Icon`, and the rule that declares them.
 */

import { describe, expect, it } from 'vitest';
import {
  declaredIconProps,
  emitLayoutModule,
  emitRouteModuleMapped,
  graphIconProps,
  iconDiagnostics,
  iconsReadBy,
  resolveDocument,
  sheetIconDiagnostics,
  type DocumentGraph,
  type EmitOptions,
} from '../../src/emit/index.js';
import { pageIcons, planIcons, type PageIcon } from '../../src/emit/icons.js';
import { parseStructured } from '../../src/document/index.js';
import { plainSheet } from '../../src/css/index.js';
import type { ElementNode } from '../../src/html/index.js';
import { memoryIo, parse } from './_support.js';

const LAYOUT = (head = ''): string =>
  `<!DOCTYPE html>\n<html>\n<head>\n${head}\n@RenderHead()\n</head>\n<body>@RenderBody()</body>\n</html>\n`;

/** A component `tag` with this `@code`, template and CSS. */
const comp = (tag: string, code = '', markup = '', css = '', links = ''): string =>
  `${links}${css === '' ? '' : `<head><style>${css}</style></head>\n`}<${tag}>\n  <template shadowrootmode="open">${markup}</template>\n</${tag}>\n${code === '' ? '' : `@code {\n${code}\n}\n`}`;

/** The component every case hands an icon to. */
const ICON = comp('x-icon', 'const { name, size } = props<{ name?: Icon; size?: string }>();', '<i>@size</i>');

const LINK = '<link rel="component" href="./x-icon.fud">\n';

function graphOf(files: Record<string, string>): DocumentGraph {
  return resolveDocument('/app/p.fud', memoryIo({ '/app/_layout.fud': LAYOUT(), '/app/x-icon.fud': ICON, ...files })).value;
}

const route = (markup: string, code = ''): string =>
  `<link rel="layout" href="./_layout.fud">\n${LINK}${markup}\n${code === '' ? '' : `@code {\n${code}\n}\n`}`;

const iconsOf = (graph: DocumentGraph, kept: readonly string[] = [], delivered: ReadonlySet<ElementNode> = new Set()): string[] => {
  const { read, given } = pageIcons(graph, kept, delivered);
  return [...new Set([...read, ...given])].sort();
};

/** The icons and the FUD1640 of a component `x-box` that holds `markup`, in a page that uses it. */
function box(markup: string, code = '') {
  const graph = graphOf({
    '/app/x-box.fud': comp('x-box', code, markup, '', LINK),
    '/app/p.fud': route('<x-box></x-box>').replace(LINK, `${LINK}<link rel="component" href="./x-box.fud">\n`),
  });
  const own = resolveDocument('/app/x-box.fud', memoryIo({ '/app/x-icon.fud': ICON, '/app/x-box.fud': comp('x-box', code, markup, '', LINK) })).value;
  const found = iconDiagnostics(own.entrySource, own.entry, graphIconProps(own), undefined);
  return { icons: iconsOf(graph), said: found.map((d) => own.entrySource.slice(d.span.start, d.span.end)), found };
}

describe('the value of a prop of type Icon', () => {
  const ICONS = 'const ICONS: Record<string, Icon> = { ok: "check", "ko": "error" };';

  it.each([
    ['a name', '<x-icon .name="trash"></x-icon>', '', ['trash']],
    ['a name in an expression', '<x-icon .name=@("trash")></x-icon>', '', ['trash']],
    ['either of two', '<x-icon .name=@(open ? "up" : "down")></x-icon>', 'const { open } = props<{ open?: boolean }>();', ['down', 'up']],
    ['one of two, or none', '<x-icon .name=@(open ? "up" : undefined)></x-icon>', 'const { open } = props<{ open?: boolean }>();', ['up']],
    ['a constant object, by a key that is data', '<x-icon .name=@ICONS[state]></x-icon>', `${ICONS}\nconst { state } = props<{ state: "ok" | "ko" }>();`, ['check', 'error']],
    ['a constant object, and the one for any other key', '<x-icon .name=@(ICONS[state] ?? "help")></x-icon>', `${ICONS}\nconst { state } = props<{ state: string }>();`, ['check', 'error', 'help']],
    ['a constant object, by its key', '<x-icon .name=@ICONS.ok></x-icon>', ICONS, ['check']],
    ['no value', '<x-icon></x-icon>', '', []],
    ['another prop', '<x-icon .size="trash" name="up"></x-icon>', '', []],
    ['two parts, which is another error', '<x-icon .name="@(1)-a"></x-icon>', '', []],
    ['an expression that does not parse', '<x-icon .name=@(1 +)></x-icon>', '', []],
    ['a bare prop, which is another error', '<x-icon .name></x-icon>', '', []],
    ['the constant object spread', '<x-icon ...GIVEN></x-icon>', 'const GIVEN = { name: "check" } as const;', ['check']],
    ['a spread with no icon, after a name', '<x-icon .name="up" ...GIVEN></x-icon>', 'const GIVEN = { size: "1" } as const;', ['up']],
    ['a name after any spread', '<x-icon ...thing .name="up"></x-icon>', 'const { thing } = props<{ thing: object }>();', ['up']],
    ['a spread that is another error', '<x-icon ...a.1></x-icon>', '', []],
    ['the rest of the props, with no icon', '<x-icon ...rest></x-icon>', 'const { ...rest } = props<{ size: string }>();', []],
    ['a spread that does not parse', '<x-icon ...new></x-icon>', '', []],
    ['a name or null', '<x-icon .name=@(1 ? "up" : null)></x-icon>', '', ['up']],
  ])('%s', (_what, markup, code, icons) => {
    expect(box(markup, code)).toMatchObject({ icons, said: [] });
  });

  it('is found in every block, painted or not', () => {
    const { icons, said } = box(
      `@if (n > 1) { <x-icon .name="a"></x-icon> } else { <x-icon .name="b"></x-icon> }
       @foreach (const x of xs) key (x) { <x-icon .name="c"></x-icon> }
       @switch (n) { case 1: { <p><x-icon .name="d"></x-icon></p> } }`,
      'const { n, xs } = props<{ n: number; xs: string[] }>();',
    );
    expect(icons).toEqual(['a', 'b', 'c', 'd']);
    expect(said).toEqual([]);
  });

  it('a prop of type Icon handed on is read where the component is used, and its default here', () => {
    const files = {
      '/app/x-box.fud': comp('x-box', 'const { icon = "plus", ...rest } = props<{ icon?: Icon; name?: Icon }>();', '<x-icon .name=@icon></x-icon><x-icon ...rest></x-icon><x-icon .name=@rest.name></x-icon>', '', LINK),
    };
    const page = (markup: string) => graphOf({ ...files, '/app/p.fud': route(markup).replace(LINK, `${LINK}<link rel="component" href="./x-box.fud">\n`) });
    expect(iconsOf(page('<x-box .icon="up"></x-box>'))).toEqual(['plus', 'up']);
    expect(iconsOf(page('<x-box .name="down"></x-box>'))).toEqual(['down', 'plus']);
    const own = resolveDocument('/app/x-box.fud', memoryIo({ '/app/x-icon.fud': ICON, ...files })).value;
    expect(iconDiagnostics(own.entrySource, own.entry, graphIconProps(own), [])).toEqual([]);
  });

  it.each([
    ['a prop that is no icon', '<x-icon .name=@text></x-icon>', 'const { text } = props<{ text: string }>();', 'text'],
    ['a call', '<x-icon .name=@pick()></x-icon>', 'const pick = signal("up");', 'pick()'],
    ['another operator', '<x-icon .name=@(n || "up")></x-icon>', 'const { n } = props<{ n: Icon }>();', 'n || "up"'],
    ['a number', '<x-icon .name=@(1)></x-icon>', '', '1'],
    ['one of the two', '<x-icon .name=@(n ? "up" : n)></x-icon>', 'const { n } = props<{ n: string }>();', 'n ? "up" : n'],
    ['an object that is not constant', '<x-icon .name=@O.a></x-icon>', 'let O = { a: "up" };', 'O.a'],
    ['a key the object has not', '<x-icon .name=@O.b></x-icon>', 'const O = { a: "up" };', 'O.b'],
    ['an object with a computed key', '<x-icon .name=@O[k]></x-icon>', 'const k = "a"; const O = { [k]: "up" };', 'O[k]'],
    ['an object with a spread', '<x-icon .name=@O.a></x-icon>', 'const P = { a: "up" }; const O = { ...P };', 'O.a'],
    ['an object inside another', '<x-icon .name=@O.a.b></x-icon>', 'const O = { a: { b: "up" } };', 'O.a.b'],
    ['a key of the rest that is no icon', '<x-icon .name=@rest.b></x-icon>', 'const { ...rest } = props<{ a: string }>();', 'rest.b'],
    ['a key the rest has not', '<x-icon .name=@rest.c></x-icon>', 'const { ...rest } = props<{ a: Icon }>();', 'rest.c'],
    ['a key of the rest of another type', '<x-icon ...rest></x-icon>', 'const { ...rest } = props<{ name: string }>();', '...rest'],
    ['a spread of anything', '<x-icon ...thing></x-icon>', 'const { thing } = props<{ thing: object }>();', '...thing'],
    ['the variable of a loop, though a prop has its name', '@foreach (const icon of xs) key (icon) { <x-icon .name=@icon></x-icon> }', 'const { icon, xs } = props<{ icon: Icon; xs: Icon[] }>();', 'icon'],
    ['a variable of the view, though an object has its name', '@{ go(); const O = xs; }<x-icon .name=@O.a></x-icon>', 'const O = { a: "up" };\nconst { xs } = props<{ xs: { a: Icon } }>();', 'O.a'],
  ])('%s is FUD1640 over it', (_what, markup, code, said) => {
    const result = box(markup, code);
    expect(result.said).toEqual([said]);
    expect(result.found[0]).toMatchObject({ code: 'FUD1640', severity: 'error' });
    expect(result.found[0]!.message).toContain('"name" of <x-icon>');
  });

  it('a default that cannot be read is FUD1640 too', () => {
    const source = comp('x-a', 'const { icon = pick() } = props<{ icon?: Icon }>();');
    expect(iconDiagnostics(source, parse(source), () => [], undefined).map((d) => source.slice(d.span.start, d.span.end))).toEqual(['pick()']);
  });

  it('a file of bare markup, with no host, is read without one', () => {
    const source = '<p>x</p>\n@code { const { a = "up" } = props<{ a?: Icon }>(); }\n';
    expect(iconDiagnostics(source, parse(source), () => [], undefined)).toEqual([]);
  });

  it('a layout and a route have nobody to read their props for them', () => {
    const layout = LAYOUT(LINK).replace('@RenderBody()', '<x-icon .name=@icon></x-icon>@RenderBody()') + '@code { const { icon } = props<{ icon: Icon }>(); }\n';
    const propsOf = (tag: string): string[] => (tag === 'x-icon' ? ['name'] : []);
    expect(iconDiagnostics(layout, parse(layout), propsOf, undefined).map((d) => d.code)).toEqual(['FUD1640']);
  });
});

describe('which props are icons', () => {
  const propsOf = (code: string): readonly string[] => {
    const source = comp('x-a', code);
    return declaredIconProps(source, parse(source));
  };

  it.each([
    ['Icon', 'const { a } = props<{ a: Icon }>();', ['a']],
    ['a union with it', 'const { a, b } = props<{ a: Icon | null; b?: (undefined | Icon) }>();', ['a', 'b']],
    ['an alias of the file', 'type Name = Icon | "";\nconst { a } = props<{ a: Name }>();', ['a']],
    ['an alias of itself', 'type A = B; type B = A;\nconst { a } = props<{ a: A }>();', []],
    ['an Icon of the file', 'interface Icon { x: 1 }\nconst { a } = props<{ a: Icon }>();', []],
    ['an Icon somebody else exports', 'import type { Icon } from "./x.js";\nconst { a } = props<{ a: Icon }>();', []],
    ['a list of them, a signal of one, no type', 'const { a, b, c } = props<{ a: Icon[]; b: Signal<Icon>; c }>();', []],
    ['gathered by a rest', 'const { ...rest } = props<{ a: Icon; b: string }>();', ['a']],
    ['nothing', 'export { x };\nconst [x] = [1];\nlet y;', []],
    ['a default of another prop', 'const { a, b = "x", ["c"]: d } = props<{ a: Icon; b: string }>();', ['a']],
  ])('%s', (_what, code, names) => {
    expect(propsOf(code)).toEqual(names);
  });

  it('only a component has props to give', () => {
    const layout = LAYOUT();
    expect(declaredIconProps(layout, parse(layout))).toEqual([]);
    expect(graphIconProps(graphOf({ '/app/p.fud': route('') }))('x-nope')).toEqual([]);
  });
});

describe('the icons a CSS reads', () => {
  it('are its var(), with or without a fallback; a comment and half a name read none', () => {
    expect(iconsReadBy('a{mask:var(--guide-icon-a)}b{mask:VAR( --guide-icon-b-2 , none)}/* var(--guide-icon-c) */')).toEqual(['a', 'b-2']);
    expect(iconsReadBy('a{x:var(--guide-icon-@(name));y:var(--guide-ink)}')).toEqual([]);
  });

  it('come from the <style> and the style attributes of every file, and from the sheets the page kept', () => {
    const graph = graphOf({
      '/app/_layout.fud': LAYOUT('<style>a{mask:var(--guide-icon-layout)}</style>').replace('<body>', '<body style="mask:var(--guide-icon-body)">'),
      '/app/x-icon.fud': comp('x-icon', '', '<i style:mask=@(1 ? "var(--guide-icon-prop)" : "none")></i>', 'i{mask:var(--guide-icon-own)}'),
      '/app/p.fud': route('<x-icon style="mask:var(--guide-icon-attr)"></x-icon>'),
    });
    expect(iconsOf(graph, ['p{mask:var(--guide-icon-kept)}'])).toEqual(['attr', 'body', 'kept', 'layout', 'own', 'prop']);
    // A <style> the page delivers pruned is among the kept ones, and is not read twice.
    const style = graph.layouts[0]!.doc.head.children.find((n) => n.type === 'element' && n.name === 'style');
    expect(iconsOf(graph, [], new Set([style as ElementNode]))).toEqual(['attr', 'body', 'own', 'prop']);
  });

  it('one that does not exist is FUD1642 over its name, in a .fud and in a sheet', () => {
    const css = '.a { mask: var(--guide-icon-nope) }';
    const source = `<link rel="component" href="x">\n${comp('x-a', '', '<i style="mask:var(--guide-icon-no)"></i>', css)}`;
    const found = iconDiagnostics(source, parse(source), () => [], ['close']);
    expect(found.map((d) => [d.code, source.slice(d.span.start, d.span.end)])).toEqual([['FUD1642', 'nope'], ['FUD1642', 'no']]);
    expect(iconDiagnostics(source, parse(source), () => [], undefined)).toEqual([]);
    expect(iconDiagnostics(source, parse(source), () => [], ['no', 'nope'])).toEqual([]);
    const [said, ...more] = sheetIconDiagnostics(`/* x */${css}.b{mask:var(--guide-icon-close)}`, ['close']);
    expect(more).toEqual([]);
    expect(`/* x */${css}`.slice(said!.span.start, said!.span.end)).toBe('nope');
  });

  it('a file of snippets has no page to say it of, and an empty <style> reads nothing', () => {
    const snippets = '@snippet a() { <i style="mask:var(--guide-icon-no)"></i> }\n';
    expect(iconDiagnostics(snippets, parseStructured(snippets).value, () => [], [])).toEqual([]);
    const empty = '<head><style></style><meta name="a"></head>\n<x-a><template shadowrootmode="open"></template></x-a>\n';
    expect(iconDiagnostics(empty, parse(empty), () => [], [])).toEqual([]);
  });

  it('is read again when a child it uses declares other props', () => {
    const source = route('<x-icon .name=@(1)></x-icon>');
    const doc = parse(source);
    expect(iconDiagnostics(source, doc, () => [], undefined)).toEqual([]);
    expect(iconDiagnostics(source, doc, () => ['name'], undefined)).toHaveLength(1);
    expect(iconDiagnostics(source, doc, () => ['name'], undefined)).toHaveLength(1);
  });
});

describe('the rule that declares them', () => {
  const icon = (n: string, colours: PageIcon['colours'] = 'text'): PageIcon => ({
    value: `url("data:image/svg+xml,${n}")`,
    symbol: `<symbol id="${n}"/>`,
    colours,
  });
  const ICONS = new Map(['up', 'close', 'guide', ...Array.from({ length: 200 }, (_, i) => `i${i}`)].map((n) => [n, icon(n)] as const));

  it('has each once, in alphabetical order, and none that is not there', () => {
    const read = (...names: string[]) => ({ read: new Set(names), given: new Set<string>() });
    expect(planIcons(read('up', 'close', 'nope'), ICONS, 'inline').css).toBe(
      ':root{--guide-icon-close:url("data:image/svg+xml,close");--guide-icon-up:url("data:image/svg+xml,up")}',
    );
    expect(planIcons(read('nope'), ICONS, 'inline').css).toBe('');
    expect(planIcons(read('up'), undefined, 'inline')).toEqual({ css: '', unfit: [] });
  });

  it('says how to draw one given by its name: in the colour of the text, or in its own', () => {
    const icons = new Map([['up', icon('up')], ['logo', icon('logo', 'own')], ['mix', icon('mix', 'both')]]);
    const { css, unfit, sprite } = planIcons({ read: new Set(['up']), given: new Set(['up', 'logo', 'mix']) }, icons, 'inline');
    expect(css).toContain('--guide-icon-up--mask:var(--guide-icon-up) center/contain no-repeat;--guide-icon-up--paint:var(--guide-icon--ink)');
    expect(css).toContain('--guide-icon-logo--paint:var(--guide-icon-logo) center/contain no-repeat');
    expect(css).not.toContain('logo--mask');
    expect(css).toMatch(/--guide-icon--ink:currentColor\}@media \(forced-colors:active\)\{:root\{--guide-icon--ink:CanvasText\}\}$/u);
    expect(css.match(/data:image/gu)).toHaveLength(3);
    expect(unfit).toEqual(['mix']);
    expect(sprite).toBeUndefined();
  });

  it('with a sprite, has only the ones a CSS reads', () => {
    const icons = new Map([['up', icon('up')], ['mix', icon('mix', 'both')], ['arrow', icon('arrow')]]);
    expect(planIcons({ read: new Set(['arrow']), given: new Set(['up', 'mix']) }, icons, 'file')).toEqual({
      css: `:root{--guide-icon-arrow:${icon('arrow').value}}`,
      sprite: '<svg xmlns="http://www.w3.org/2000/svg"><symbol id="mix"/><symbol id="up"/></svg>',
      unfit: [],
    });
    expect(planIcons({ read: new Set(), given: new Set() }, icons, 'file')).toEqual({ css: '', unfit: [] });
  });

  /** The page over `head`, with a guide that uses an icon in a rule the page may not keep. */
  function page(markup: string, options: Partial<EmitOptions> = {}, head = '', own = '') {
    const copies: string[] = [];
    const graph = graphOf({ '/app/_layout.fud': LAYOUT(head), '/app/p.fud': route(`${own === '' ? '' : `<head>${own}</head>\n`}${markup}`) });
    const guides = [{ spec: './guide.css', sheet: plainSheet('./guide.css', 'select{mask:var(--guide-icon-guide)} p{color:red}') }];
    const all: EmitOptions = {
      linkAssets: true,
      pruneStyles: true,
      assetUrl: (spec) => spec,
      assetSheet: (spec, css) => `/${spec.replace(/\W+/gu, '-')}${copies.push(css)}.css`,
      icons: ICONS,
      guides,
      ...options,
    };
    const layout = graph.layouts[0]!;
    return {
      out: emitRouteModuleMapped(graph, all),
      copies,
      layout: emitLayoutModule(resolveDocument(layout.path, memoryIo({ '/app/_layout.fud': LAYOUT(head) })).value, { ...layout, doc: layout.doc }, all),
    };
  }

  const USED = '<p>x</p><x-icon .name="up"></x-icon>';
  const RULE =
    ':root{--guide-icon-up:url("data:image/svg+xml,up");--guide-icon-up--mask:var(--guide-icon-up) center/contain no-repeat;' +
    '--guide-icon-up--paint:var(--guide-icon--ink);--guide-icon--ink:currentColor}' +
    '@media (forced-colors:active){:root{--guide-icon--ink:CanvasText}}';

  describe('in a sprite', () => {
    const FILE = '<link rel="preload" as="image" type="image/svg+xml" href="fudic:icons">';
    const INLINE = '<link rel="preload" as="image" type="image/svg+xml" href="fudic:icons?inline">';
    const WRITTEN = '<link data-fud-icons rel="preload" as="image" type="image/svg+xml" href="/s.svg">';
    const sprites: string[] = [];
    const published: Partial<EmitOptions> = {
      iconSprite: (svg) => {
        sprites.push(svg);
        return { href: '/s.svg', url: '/base/s.svg' };
      },
    };

    it('the layout asks for it, and the page gives it its own', () => {
      sprites.length = 0;
      const { out, copies, layout } = page(USED, published, FILE);
      expect(sprites).toEqual(['<svg xmlns="http://www.w3.org/2000/svg"><symbol id="up"/></svg>']);
      expect(copies).toEqual(['p{color:red}']);
      expect(out.code).toContain('$w.sprite("/base/s.svg");');
      expect(out.code).toContain(`return ${JSON.stringify(WRITTEN)};`);
      expect(layout).toContain(`.icons?.() ?? ''`);
      expect(layout).not.toContain('fudic:icons');
      expect(out.needs.some((n) => n.loads === 'data-image')).toBe(false);
      expect(out.diagnostics).toEqual([]);
    });

    it('the page asks for it, with a layout that says nothing or the opposite', () => {
      for (const head of ['', INLINE, FILE]) {
        const { out } = page(USED, published, head, FILE);
        expect(out.code, head).toContain(`head += ${JSON.stringify(WRITTEN)};`);
        expect(out.code, head).toContain('$w.sprite("/base/s.svg");');
        // Written once: the slot of the layout's marker is not there to answer.
        expect(out.code.split('data-fud-icons'), head).toHaveLength(2);
      }
    });

    it('the page that wants them inline wins over its layout', () => {
      const { out, copies } = page(USED, published, FILE, INLINE);
      expect(out.code).not.toContain('sprite');
      expect(out.code).not.toContain('fudic:icons');
      expect(copies[0]).toContain(RULE);
    });

    it('a page that draws none asks for nothing, and one nobody publishes for keeps them', () => {
      const none = page('<p>x</p>', published, '', FILE);
      expect(none.out.code).not.toMatch(/sprite|icons/u);
      expect(page(USED, {}, FILE).copies[0]).toContain(RULE);
    });

    it('with fudic:css, and in a page whose sheets go whole', () => {
      const css = page(USED, published, `<link rel="stylesheet" href="fudic:css">${FILE}`);
      expect(css.copies).toEqual(['p{color:red}']);
      expect(css.out.code).toContain('$w.sprite(');
      expect(page(USED, { ...published, pruneStyles: false }, FILE).out.code).toContain('$w.sprite(');
    });

    it('a page a harness wrote carries all of them when it is given one nobody can read, and only then', () => {
      const UNREAD = '<x-icon .name=@(data["name"])></x-icon>';
      const icons = new Map([['up', icon('up')], ['down', icon('down')]]);
      sprites.length = 0;
      page(UNREAD, { ...published, icons, anyIcon: true }, FILE);
      page(USED, { ...published, icons, anyIcon: true }, FILE);
      page(UNREAD, { ...published, icons }, FILE);
      expect(sprites.map((svg) => [...svg.matchAll(/id="(\w+)"/gu)].map((m) => m[1]))).toEqual([['down', 'up'], ['up']]);
      const { icons: _all, ...noIcons } = { icons, ...published };
      expect(emitRouteModuleMapped(graphOf({ '/app/p.fud': route(UNREAD) }), { ...noIcons, anyIcon: true }).code).not.toContain('sprite');
    });

    it('is what an icon that mixes its colours with the text needs: FUD1644 without it', () => {
      const icons = new Map([['up', icon('up', 'both')]]);
      const [said, ...more] = page(USED, { ...published, icons }).out.diagnostics;
      expect(more).toEqual([]);
      expect(said).toMatchObject({ code: 'FUD1644', message: expect.stringContaining('"up"') });
      expect(page(USED, { ...published, icons }, FILE).out.diagnostics).toEqual([]);
    });
  });


  it('goes with the guide, and a page that uses none gains nothing', () => {
    const { out, copies } = page(USED);
    expect(copies).toEqual([`${RULE}\np{color:red}`]);
    expect(out.needs).toContainEqual({ loads: 'data-image', piece: 'the icons of the guide' });
    const none = page('<p>x</p>');
    expect(none.copies).toEqual(['p{color:red}']);
    expect(none.out.needs.some((n) => n.loads === 'data-image')).toBe(false);
  });

  it('has the icon of a rule of the guide only where the rule stays', () => {
    expect(page('<select></select>').copies[0]).toMatch(/^:root\{--guide-icon-guide:/u);
  });

  it('is a sheet of its own where the page kept nothing of a guide, or has none', () => {
    expect(page('<x-icon .name="up"></x-icon>').copies).toEqual([RULE]);
    const { guides: _none, ...bare } = { guides: 1 };
    const alone = page(USED, { ...bare, guides: [] });
    expect(alone.copies).toEqual([RULE]);
    expect(alone.layout).toContain('.guide?.()');
  });

  it('goes in the page’s one sheet: a file with fudic:css, in the HTML with ?inline', () => {
    const file = page(USED, {}, '<link rel="stylesheet" href="fudic:css">');
    expect(file.copies).toEqual([`${RULE}\np{color:red}`]);
    expect(file.out.needs).toContainEqual({ loads: 'data-image', piece: 'the icons of the guide' });
    const inline = page(USED, {}, '<link rel="stylesheet" href="fudic:css?inline">');
    expect(inline.copies).toEqual([]);
    expect(inline.out.code).toContain('--guide-icon-up:url(');
    expect(page('<p>x</p>', {}, '<link rel="stylesheet" href="fudic:css">').out.needs.some((n) => n.loads === 'data-image')).toBe(false);
  });

  it('a linked sheet that reads one there is not says it in the file that reads it', () => {
    const texts: Record<string, string> = {
      './a.css': '@import "./b.css";\np { mask: var(--guide-icon-up) }',
      './b.css': 'p { mask: var(--guide-icon-nope) }',
    };
    const { out } = page('<p>x</p>', { assetText: (spec) => texts[spec] ?? null }, '<link rel="stylesheet" href="./a.css">');
    const said = out.sheets!.flatMap((use) => ('spec' in use ? use.diagnostics : []));
    expect(said.map(({ file, diagnostic }) => [file, diagnostic.code, texts[file]!.slice(diagnostic.span.start, diagnostic.span.end)])).toEqual([
      ['./b.css', 'FUD1642', 'nope'],
    ]);
  });

  it('is there too in a page whose sheets go whole', () => {
    const { copies } = page('<x-icon .name="up"></x-icon>', { pruneStyles: false, projectStyles: [{ specifier: 's', css: 'a{mask:var(--guide-icon-close)}' }] });
    expect(copies[0]).toMatch(/^:root\{--guide-icon-close:.*--guide-icon-guide:.*--guide-icon-up:/u);
    const { guides, ...rest } = { guides: undefined, pruneStyles: false };
    expect(guides).toBeUndefined();
    expect(page('<x-icon .name="up"></x-icon>', rest).copies).toHaveLength(1);
  });
});
