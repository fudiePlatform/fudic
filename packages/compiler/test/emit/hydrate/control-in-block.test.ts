// @vitest-environment happy-dom
/**
 * A `control` that arrives as a prop, on a field inside an `@if`: the block is up before the parent
 * hands it, or without it for ever, and it is bound when it comes and to the one there is.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { browserDom } from '@fudic/dom';
import { bindText } from '@fudic/forms/dom';
import { control, form } from '@fudic/forms/contract';
import { emitComponentClientModule, resolveComponents } from '../../../src/emit/index.js';
import { memoryIo } from '../_support.js';
import { clientFactory, controller, mountAsDsd, serverShadowHtml } from './_harness.js';

const CODE = '@code {\n  const { ctrl, on = true, n = 0 } = props<{ ctrl?: Control<unknown>; on?: boolean; n?: number }>();\n}\n';
const graphOf = (template: string) =>
  resolveComponents(
    '/page.fud',
    memoryIo({
      '/page.fud': '<link rel="component" href="./x-f.fud">\n<html><head></head><body><x-f></x-f></body></html>\n',
      '/x-in.fud': '@code {\n  const { ctrl } = props<{ ctrl?: Control<unknown> }>();\n}\n<x-in><template shadowrootmode="open" formassociated><input control=@ctrl></template></x-in>\n',
      '/x-f.fud': `<link rel="component" href="./x-in.fud">\n${CODE}<x-f><template shadowrootmode="open">${template}</template></x-f>\n`,
    }),
  );

const FIELD = '<input control=@ctrl><p error=@ctrl></p><b>@n</b>';
const of = (value: string) => form({ it: control<unknown>(value) }).it;

/** The component up over what the server painted with nothing, and how its parent updates it. */
function up(template: string) {
  const graph = graphOf(template);
  const { shadow } = mountAsDsd('x-f', serverShadowHtml(graph, 'x-f', {}));
  const live = controller(clientFactory(graph, 'x-f', { bindText }), browserDom, shadow, []);
  live.h();
  const field = () => shadow.querySelector('input');
  const write = (value: string): void => {
    field()!.value = value;
    field()!.dispatchEvent(new Event('input', { bubbles: true }));
  };
  /** `undefined` is a prop that has not moved: the payload has a hole there. */
  const update = (props: { ctrl?: unknown; on?: boolean; n?: number }): void => {
    const payload: unknown[] = [];
    if ('ctrl' in props) payload[2] = props.ctrl;
    if ('on' in props) payload[3] = props.on;
    if ('n' in props) payload[4] = props.n;
    live.u(payload);
  };
  return { shadow, live, field, write, update };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe.each([
  ['no block at all', FIELD],
  ['an `@if`', `@if (on) { ${FIELD} }`],
  ['the `else` of one', `@if (!on) { <i></i> } else { ${FIELD} }`],
  ['one inside another', `@if (n >= 0) { <div>@if (on) { ${FIELD} }</div> }`],
])('a field in %s', (_name, template) => {
  it('comes up with no control, and is bound when it comes', () => {
    const { field, write, update } = up(template);
    write('alone');
    const ctrl = of('from the form');
    update({ ctrl });
    write('typed');
    expect(ctrl()).toBe('typed');
    ctrl.set('back');
    expect(field()!.value).toBe('back');
  });

  it('leaves the old one when another comes, and binds nothing twice', () => {
    const { field, write, update } = up(template);
    const [one, two] = [of('one'), of('two')];
    update({ ctrl: one });
    update({ ctrl: two });
    expect(field()!.value).toBe('two');
    write('typed');
    expect([one(), two()]).toEqual(['one', 'typed']);
    one.set('late');
    expect(field()!.value).toBe('typed');
    update({ ctrl: undefined });
    write('nobody');
    expect(two()).toBe('typed');
  });

  it('keeps its binding when something else moves', () => {
    const { shadow, update } = up(template);
    const ctrl = of('');
    let read = 0;
    const counted = new Proxy(ctrl, { apply: (target, self, args) => ((read += 1), Reflect.apply(target, self, args)) });
    update({ ctrl: counted });
    const before = read;
    update({ n: 7 });
    expect(shadow.querySelector('b')!.textContent).toBe('7');
    expect(read).toBe(before);
  });

  it.skipIf(template === FIELD)('is bound again when it goes away and comes back, and let go with the component', () => {
    const { live, field, write, update } = up(template);
    const ctrl = of('kept');
    update({ ctrl });
    const old = field()!;
    update({ on: false });
    expect(field()).toBeNull();
    old.value = 'gone';
    old.dispatchEvent(new Event('input', { bubbles: true }));
    expect(ctrl()).toBe('kept');
    update({ on: true });
    expect(field()!.value).toBe('kept');
    write('again');
    expect(ctrl()).toBe('again');
    const last = field()!;
    live.r();
    last.value = 'after';
    last.dispatchEvent(new Event('input', { bubbles: true }));
    expect(ctrl()).toBe('again');
  });
});

it('the message of a control that crosses from inside an `@if` waits for it too', () => {
  const graph = graphOf('@if (on) { <x-in control=@ctrl></x-in><p error=@ctrl></p> }');
  const js = emitComponentClientModule(graph, graph.components.get('x-f')!);
  expect(js).toMatch(/const (\$fc\d) = ctrl;\s+\$n\d && \1 && \$cd\.push\(bindMessage\(\$n\d, \1\)\);/u);
  expect(js).toMatch(/\[ctrl\] = \$p;[^\n]*\$cb\(\);/u);
});
