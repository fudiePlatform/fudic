/**
 * The server paints a bound field with the value its form declares: the page is right before any
 * script runs, and the browser, which reads the form next, finds nothing to change.
 */

import { describe, expect, it } from 'vitest';
import { control, form } from '@fudic/forms/contract';
import { emitComponentModule, resolveComponents } from '../../src/emit/index.js';
import { componentHtml, evalModule, type ServerRender } from './_render.js';
import { memoryIo } from './_support.js';

function paint(markup: string, ctrl: unknown, more: Record<string, unknown> = {}): string {
  const io = memoryIo({
    '/page.fud': '<link rel="component" href="./x-f.fud">\n<html><head></head><body><x-f></x-f></body></html>\n',
    '/x-f.fud': `@code {\n  const { ctrl, value, type } = props<{ ctrl?: Control<unknown>; value?: unknown; type?: string }>();\n}\n<x-f><template shadowrootmode="open">${markup}</template></x-f>\n`,
  });
  const graph = resolveComponents('/page.fud', io);
  const js = emitComponentModule(graph, graph.components.get('x-f')!);
  const render = evalModule(js, ['render'])['render'] as ServerRender;
  return componentHtml(render, 'x-f', { ctrl, ...more });
}

const of = (value: unknown): unknown => form({ it: control(value) }).it;

describe('a bound field, as the server paints it', () => {
  it('says its value in an attribute, and nothing when it is empty', () => {
    expect(paint('<input control=@ctrl>', of('Ana "A"'))).toContain('<input value="Ana &quot;A&quot;">');
    expect(paint('<input type="number" control=@ctrl>', of(0))).toContain('<input type="number" value="0">');
    expect(paint('<input control=@ctrl>', of(''))).toContain('<input>');
    expect(paint('<input control=@ctrl>', undefined)).toContain('<input>');
  });

  it('is checked when it is on', () => {
    expect(paint('<input type="checkbox" control=@ctrl>', of(true))).toContain('<input type="checkbox" checked="">');
    expect(paint('<input type="checkbox" control=@ctrl>', of(false))).toContain('<input type="checkbox">');
  });

  it('marks the radio with its value, written or computed', () => {
    const html = paint('<input type="radio" value="a" control=@ctrl><input type="radio" value=@value control=@ctrl>', of('b'), { value: 'b' });
    expect(html).toContain('<input type="radio" value="a"><input type="radio" value="b" checked="">');
    expect(paint('<input type="radio" control=@ctrl>', of('on'))).toContain('checked=""');
  });

  it('marks the radio of a group, in a loop too, and leaves the rest to its author', () => {
    const group = '<fieldset role="radiogroup" control=@ctrl>@foreach (const v of ["a", "b"]) key (v) { <input type="radio" value=@v checked=@(v === value)> }</fieldset>';
    const chosen = (html: string): string[] => [...html.matchAll(/value="(\w)" checked=""/gu)].map(([, v]) => v!);
    expect(chosen(paint(group, of('b'), { value: 'a' }))).toEqual(['b']);
    expect(chosen(paint(group, undefined, { value: 'a' }))).toEqual(['a']);
    expect(chosen(paint(group, of('')))).toEqual([]);
  });

  it('chooses the options of a list, one or several', () => {
    const options = '<option value="a">A</option><option>b</option><option value="c">C</option>';
    expect(paint(`<select control=@ctrl>${options}</select>`, of('b'))).toContain('<option value="a">A</option><option selected="">b</option>');
    const several = paint(`<select multiple control=@ctrl>${options}</select>`, of(['a', 'c']));
    expect(several.match(/selected=""/gu)).toHaveLength(2);
    expect(several).toContain('<option>b</option>');
  });

  it('is the text of a textarea, unless its author wrote one', () => {
    expect(paint('<textarea control=@ctrl></textarea>', of('a < b'))).toContain('<textarea>a &lt; b</textarea>');
    expect(paint('<textarea control=@ctrl>mine</textarea>', of('x'))).toContain('<textarea>mine</textarea>');
  });

  it('wins over the value its author gives for when there is no control', () => {
    const input = '<input value=@value control=@ctrl>';
    expect(paint(input, of('form'), { value: 'own' })).toContain('<input value="form">');
    expect(paint(input, of(''), { value: 'own' })).toContain('<input>');
    expect(paint(input, undefined, { value: 'own' })).toContain('<input value="own">');
    const select = '<select value=@value control=@ctrl><option>own</option><option>form</option></select>';
    expect(paint(select, of('form'), { value: 'own' })).toContain('<option selected="">form</option>');
    expect(paint(select, undefined, { value: 'own' })).toContain('<option selected="">own</option>');
    const area = '<textarea value=@value control=@ctrl></textarea>';
    expect(paint(area, of('form'), { value: 'own' })).toContain('<textarea>form</textarea>');
    expect(paint(area, undefined, { value: 'own' })).toContain('<textarea>own</textarea>');
  });

  it('leaves alone the option its author marked when there is no control', () => {
    const select = '<select control=@ctrl><option>a</option><option selected>b</option></select>';
    expect(paint(select, undefined)).toContain('<option>a</option><option selected="">b</option>');
  });

  it('never writes a password, nor what only the browser can tell', () => {
    expect(paint('<input type="PASSWORD" control=@ctrl>', of('secret'))).not.toContain('secret');
    expect(paint('<input type="file" control=@ctrl>', of(null))).toContain('<input type="file">');
    expect(paint('<input type=@type control=@ctrl>', of('x'), { type: 'text' })).toContain('<input type="text">');
  });

  it('asks for the type when it is a prop whose words are known', () => {
    const io = memoryIo({
      '/page.fud': '<link rel="component" href="./x-f.fud">\n<html><head></head><body><x-f></x-f></body></html>\n',
      '/x-f.fud': '@code {\n  const { ctrl, type } = props<{ ctrl?: Control<unknown>; type?: "text" | "password" }>();\n}\n<x-f><template shadowrootmode="open"><input type=@type control=@ctrl></template></x-f>\n',
    });
    const graph = resolveComponents('/page.fud', io);
    const render = evalModule(emitComponentModule(graph, graph.components.get('x-f')!), ['render'])['render'] as ServerRender;
    expect(componentHtml(render, 'x-f', { ctrl: of('x'), type: 'text' })).toContain('<input type="text" value="x">');
    expect(componentHtml(render, 'x-f', { ctrl: of('x'), type: 'password' })).toContain('<input type="password">');
  });

  it('puts the two sliders of a stretch where the list says, or where their author did', () => {
    const two = '<p><input type="range" data-ranges value=@value control=@ctrl><input type="range" value="80"></p>';
    const places = (html: string): string[] => [...html.matchAll(/value="(\d+)"/gu)].map(([, v]) => v!);
    expect(places(paint(two, of([30, 40]), { value: 20 }))).toEqual(['30', '40']);
    expect(places(paint(two, of([]), { value: 20 }))).toEqual(['20', '80']);
    expect(places(paint(two, undefined, { value: 20 }))).toEqual(['20', '80']);
    expect(places(paint('<p><input type="range" data-ranges control=@ctrl></p>', of(7)))).toEqual(['7']);
  });

  it('says it too in the element that shows it, or leaves what its author wrote', () => {
    const shown = '<input control=@ctrl><b data-shown="km">own</b><i data-count="9">@value</i><u>x</u>';
    expect(paint(shown, of('Ana'), { value: 'own' })).toContain('<b data-shown="km">Ana km</b><i data-count="9">3 / 9</i><u>x</u>');
    expect(paint(shown, undefined, { value: 'own' })).toContain('<b data-shown="km">own</b><i data-count="9">own</i>');
    expect(paint('<input control=@ctrl><input type="color" data-shown>', of('#a9472a'))).toContain('<input type="color" data-shown="" value="#a9472a">');
    // With no field, there is nothing to say.
    expect(paint('<b data-shown="km">own</b>', of('Ana'))).toContain('>own</b>');
  });

  it('ticks the options of a group that may be one or several', () => {
    const options = '<fieldset data-choices control=@ctrl>@foreach (const v of ["a", "b", "c"]) key (v) { <input type=@type value=@v checked=@(v === value)> }</fieldset>';
    const chosen = (html: string): string[] => [...html.matchAll(/value="(\w)" checked=""/gu)].map(([, v]) => v!);
    expect(chosen(paint(options, of(['a', 'c']), { type: 'checkbox', value: 'b' }))).toEqual(['a', 'c']);
    expect(chosen(paint(options, of('c'), { type: 'radio', value: 'b' }))).toEqual(['c']);
    expect(chosen(paint(options, undefined, { type: 'radio', value: 'b' }))).toEqual(['b']);
    expect(chosen(paint('<fieldset data-choices control=@ctrl><input type="checkbox"></fieldset>', of([])))).toEqual([]);
  });

  it('writes in each cell of a text its own character', () => {
    const cells = '<fieldset data-cells=@value control=@ctrl>@foreach (const at of [0, 1, 2]) key (at) { <input data-at=@at> }<input></fieldset>';
    const written = (html: string): string[] => [...html.matchAll(/<input[^>]*?(?: value="(\w)")?>/gu)].map(([, v]) => v ?? '');
    expect(written(paint(cells, of('4A7'), { value: 'x' }))).toEqual(['4', 'A', '7', '']);
    expect(written(paint(cells, of('4'), { value: 'x' }))).toEqual(['4', '', '', '']);
    expect(written(paint(cells, of(''), { value: 'x' }))).toEqual(['', '', '', '']);
    expect(written(paint(cells, undefined, { value: 'xy' }))).toEqual(['x', 'y', '', '']);
    expect(written(paint(cells, undefined))).toEqual(['', '', '', '']);
  });

  it('puts out of use what is of none at the limit of its field, that is never empty', () => {
    const stepper = '<input type="number" value=@value data-least="1" control=@ctrl><b data-off-at="1"></b><i data-off-at=@type></i>';
    expect(paint(stepper, of(null))).toContain('value="1"');
    expect(paint(stepper, of(null))).toContain('<b data-off-at="1" inert="">');
    expect(paint(stepper, of(3), { type: '3' })).toContain('<b data-off-at="1"></b><i data-off-at="3" inert="">');
    expect(paint(stepper, undefined, { value: 1 })).toContain('<b data-off-at="1" inert=""></b><i></i>');
    expect(paint('<input type="number" control=@ctrl><b data-off-at="1"></b>', undefined)).toContain('<b data-off-at="1"></b>');
  });
});
