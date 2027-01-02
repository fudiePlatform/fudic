/**
 * A page whose form arrives filled: with what its `load` returned for it, or with what its `@code`
 * gave it. The emitted modules are run, over the real `@fudic/forms`, as the server runs them.
 */

import { describe, expect, it } from 'vitest';
import { bool, form, group, str } from '@fudic/forms/contract';
import type { PageRender } from '@fudic/ssr';
import {
  emitComponentClientModule,
  emitComponentModule,
  emitLayoutModule,
  emitRouteClientModule,
  emitRouteModule,
  resolveDocument,
} from '../../src/emit/index.js';
import type { LinkedApi } from '../../src/types/io.js';
import { analyze } from '../../src/semantic/index.js';
import { viewInput } from '../semantic/_view.js';
import { componentHtml, drain, evalModule, pageFn, pageIo, type ComponentExports, type ServerRender } from './_render.js';
import { memoryIo } from './_support.js';

const LAYOUT = '<!DOCTYPE html><html><head>@RenderHead()</head><body>@RenderBody()</body></html>';
const API: LinkedApi = { id: 'routes/r', load: true, paths: false, layout: false, functions: ['save'], forms: ['personForm'] };
const LINK = '<link rel="layout" href="./l.fud">\n<link rel="server" href="./r.fudapi">\n<link rel="component" href="./x-f.fud">\n';
const FIELDS = '<form control=@personForm><input control=@personForm.name></form>';
const CHILD = `<link rel="server" href="./r.fudapi">\n<x-f><template shadowrootmode="open"><form control=@personForm><input type="checkbox" control=@personForm.active><input type="password" control=@personForm.access.key></form></template></x-f>\n`;

const personForm = form({ name: str('Nobody'), active: bool(true), access: group({ key: str('') }) });
const ANA = { name: 'Ana', active: false, access: { key: 'secret' } };

function graphOf(route: string, over: Partial<LinkedApi> = {}, child = CHILD) {
  const files = { '/l.fud': LAYOUT, '/r.fud': route, '/x-f.fud': child };
  return resolveDocument('/r.fud', { ...memoryIo(files), api: () => ({ ...API, ...over }) }).value;
}

/** The HTML of a route, its component painted with it. */
async function paint(route: string, data: unknown, over: Partial<LinkedApi> = {}, child = CHILD): Promise<string> {
  const graph = graphOf(route, over, child);
  const bindings = { $personForm: personForm, personForm, $mine: personForm, mine: personForm, save: () => {} };
  const comp = graph.components.get('x-f')!;
  const parts = evalModule(emitComponentModule(graph, comp), ['render', 'css'], new Map(), bindings) as unknown as ComponentExports;
  const layout = evalModule(emitLayoutModule(graph, graph.layouts[0]!), ['layout'])['layout'];
  const page = evalModule(emitRouteModule(graph, { routeName: 'r' }), ['page'], new Map([['x-f', parts]]), { ...bindings, layout })['page'] as PageRender;
  return drain(pageFn(page)(data, pageIo()));
}

describe('a form that `load` returns', () => {
  const route = `${LINK}${FIELDS}<x-f></x-f>\n`;

  it('fills the page and its components, with nothing written in either', async () => {
    const html = await paint(route, { personForm: ANA }, { fills: ['personForm'] });
    expect(html).toContain('value="Ana"');
    expect(html).toContain('<input type="checkbox">');
  });

  it('is of that request: another one, and the form itself, are as they were', async () => {
    await paint(route, { personForm: ANA }, { fills: ['personForm'] });
    const html = await paint(route, {}, { fills: ['personForm'] });
    expect(html).toContain('value="Nobody"');
    expect(html).toContain('<input type="checkbox" checked="">');
    expect(personForm.name()).toBe('Nobody');
    expect(html).not.toContain('fud-forms');
  });

  it('goes to the browser in the head, without the password', async () => {
    const html = await paint(route, { personForm: ANA }, { fills: ['personForm'] });
    expect(html.indexOf('fud-forms')).toBeLessThan(html.indexOf('<body'));
    expect(html).toContain('id="fud-forms">{"personForm":["Ana",false,[null]]}<');
    expect(html).not.toContain('secret');
  });
});

describe('what is told apart of the fields', () => {
  const plain = CHILD.replace('<input type="password" control=@personForm.access.key>', '<input type="password"><input type=@("password")><x-o .type="password" control=@pick(personForm)></x-o>');

  it('a password bound to nothing, or to what is no field, leaves the values as they are', async () => {
    const js = emitRouteModule(graphOf(`${LINK}${FIELDS}<x-f></x-f>\n`, { fills: ['personForm'] }, plain), { routeName: 'r' });
    expect(js).toContain('filledForms($w)');
  });

  it('a contract the host could not read gives no form', () => {
    const files = { '/l.fud': LAYOUT, '/r.fud': `${LINK}@code {\n  import { personForm } from "fudic:forms/person";\n  personForm.$set(data.person);\n}\n${FIELDS}\n`, '/x-f.fud': CHILD };
    const graph = resolveDocument('/r.fud', { ...memoryIo(files), api: () => undefined }).value;
    expect(emitRouteModule(graph, { routeName: 'r' })).toContain('fillForm($w, "personForm", $personForm, data.person)');
  });
});

describe('a form the page fills in its `@code`', () => {
  const written = (code: string, markup = FIELDS): string => `${LINK}@code {\n${code}\n}\n${markup}<x-f></x-f>\n`;

  it('fills the page and its components with `$set`', async () => {
    const html = await paint(written('  personForm.$set(data.person);'), { person: { id: 1, ...ANA } });
    expect(html).toContain('value="Ana"');
    expect(html).toContain('<input type="checkbox">');
  });

  it('keeps with `$patch` what the value does not bring', async () => {
    const html = await paint(written('  const p = data.person;\n  personForm.$patch({ name: p.name });'), { person: ANA });
    expect(html).toContain('value="Ana"');
    expect(html).toContain('<input type="checkbox" checked="">');
  });

  it('is read by what is written after it', async () => {
    const code = '  personForm.$set(data.person);\n  const hello = personForm.name();\n  const more = 1;';
    expect(await paint(written(code, `${FIELDS}<b>@hello</b>`), { person: ANA })).toContain('<b>Ana</b>');
  });

  it('works on a form imported under another name', async () => {
    const code = '  import { personForm as mine } from "fudic:forms/person";\n  mine.$set(data.person);';
    const html = await paint(written(code, '<form control=@mine><input control=@mine.name><input type="password" control=@mine.access.key></form>'), { person: ANA }, { forms: [] }, CHILD.replaceAll('personForm', 'mine').replace('<x-f>', '@code {\n  import { personForm as mine } from "fudic:forms/person";\n}\n<x-f>'));
    expect(html).toContain('value="Ana"');
    expect(html).toContain('"personForm":["Ana",false,[null]]');
  });

  it('does not run again in the browser, nor makes `data` travel', () => {
    const js = emitRouteClientModule(graphOf(written('  personForm.$set(data.person);')), { routeName: 'r' })!;
    expect(js).not.toContain('$set(');
    expect(js).not.toContain('data.person');
  });

  it.each([
    ['what does not come from the server', '  personForm.$set(JSON.parse(localStorage.draft));'],
    ['another method', '  personForm.$clear(data.person);'],
    ['two arguments', '  personForm.$set(data.person, 1);'],
    ['a spread', '  personForm.$set(...data.person);'],
    ['a computed method', '  personForm["$set"](data.person);'],
    ['a call of its own', '  start(data.person);\n  function start(p: unknown) {}'],
    ['a form of the author', '  import { own } from "./own.js";\n  own.$set(data.person);'],
    ['a value of the author', '  const own = make();\n  own.$set(data.person);'],
    ['a whole module', '  import * as own from "fudic:forms/person";\n  own.$set(data.person);'],
    ['a member of something', '  own.form.$set(data.person);'],
    ['a value nobody gave', '  let p;\n  const q = p, r = q;\n  personForm.$set([p, r, p]);'],
  ])('is not %s', (_what, code) => {
    expect(emitRouteModule(graphOf(written(code)), { routeName: 'r' })).not.toContain('fillForm(');
  });
});

describe('a component that fills a form with its props', () => {
  const child = CHILD.replace('<x-f>', '@code {\n  const { person } = props<{ person: Person }>();\n  personForm.$set(person);\n}\n<x-f>');
  const graph = graphOf(`${LINK}<x-f .person=@data.person></x-f>\n`, {}, child);

  it('paints it filled, and fills it again when it comes up', () => {
    const comp = graph.components.get('x-f')!;
    const { render } = evalModule(emitComponentModule(graph, comp), ['render'], new Map(), { $personForm: personForm, personForm, save: () => {} }) as { render: ServerRender };
    expect(componentHtml(render, 'x-f', { person: ANA })).toContain('<input type="checkbox">');
    expect(personForm.active()).toBe(true);
    expect(emitComponentClientModule(graph, comp)).toContain('personForm.$set(person)');
  });

  // What is inside comes up before the component that fills it, and has to find what it was painted with.
  it('goes to the browser once, at the end of the body, whoever else fills it', async () => {
    const block = 'id="fud-forms">{"personForm":["Ana",false,[null]]}<';
    const alone = await paint(`${LINK}<x-f .person=@data.person></x-f>\n`, { person: ANA }, {}, child);
    const both = await paint(`${LINK}${FIELDS}<x-f .person=@data.person></x-f>\n`, { person: ANA, personForm: ANA }, { fills: ['personForm'] }, child);
    for (const html of [alone, both]) {
      expect(html.split(block)).toHaveLength(2);
      expect(html.indexOf(block)).toBeGreaterThan(html.indexOf('</x-f>'));
    }
  });
});

describe('a component that shows what is chosen in a view of its own', () => {
  const module = (props: string, listens = ' @fudic:choices=@show'): string => {
    const child = `@code {\n  const { ${props} } = props<P>();\n  function show() {}\n}\n<x-f><template shadowrootmode="open" formassociated shadowrootreferencetarget="f"><fieldset id="f" data-choices${listens} control=@ctrl><input type="radio" value="a"></fieldset></template></x-f>\n`;
    const graph = graphOf(`${LINK}<x-f></x-f>\n`, {}, child);
    return emitComponentModule(graph, graph.components.get('x-f')!);
  };

  it('starts with what its control holds, that travels with it: the control does not', () => {
    const js = module('ctrl, value = "", values = []');
    expect(js).toContain('value = Array.isArray($c) ? undefined : $c; values = Array.isArray($c) ? $c : undefined;');
    expect(js.indexOf('declaredOf(ctrl)')).toBeLessThan(js.indexOf('$w.state('));
    expect(module('ctrl, value')).not.toContain('values');
  });

  it('with no control of its own, or listening to nothing, its props are what its page gives', () => {
    expect(module('value = "", values = []')).not.toContain('$c');
    expect(module('ctrl, value = "", values = []', '')).not.toContain('$c');
  });
});

describe('what the server is given to fill a form', () => {
  const codes = (code: string): string[] =>
    analyze({ ...viewInput(`${LINK}@code {\n${code}\n}\n${FIELDS}\n`), apis: { data: true, names: new Set(['personForm']) } }).diagnostics.map((d) => d.code).filter((c) => /^FUD(114\d|115\d|09\d\d)$/u.test(c));

  it.each([
    '  personForm.$set(data.person);',
    '  personForm.$set({ name: data.person.name, active: true, access: { key: "" } });',
    '  personForm.$set({ ...data.person, name: data.person.nick ?? "" });',
    '  personForm.$patch({ tags: [data.person.tag, "x"] });',
  ])('%s', (code) => {
    expect(codes(code)).toEqual([]);
  });

  it('is said when the server cannot work it out', () => {
    expect(codes('  personForm.$set({ name: clean(data.person.name) });\n  function clean(s: string) { return s; }')).not.toEqual([]);
  });
});
