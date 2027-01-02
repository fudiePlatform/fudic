/**
 * A control-component used without `control=`: its `ctrl` is optional, and nobody gives it. The
 * server paints the field with no error, and the browser binds nothing.
 */

import { describe, expect, it } from 'vitest';
import { control, form } from '@fudic/forms/contract';
import { emitComponentClientModule, emitComponentModule, resolveComponents } from '../../src/emit/index.js';
import { componentHtml, evalModule, type ServerRender } from './_render.js';
import { memoryIo } from './_support.js';

const graph = resolveComponents(
  '/page.fud',
  memoryIo({
    '/page.fud': '<link rel="component" href="./x-field.fud">\n<html><head></head><body><x-field></x-field></body></html>\n',
    '/x-field.fud':
      '@code {\n  const { ctrl } = props<{ ctrl?: Control<unknown> }>();\n}\n' +
      '<x-field><template shadowrootmode="open" formassociated><input control=@ctrl><p error=@ctrl></p></template></x-field>\n',
  }),
);

/** The same field, with its input in a component of its own: the message is written by the parent. */
const crossing = resolveComponents(
  '/page.fud',
  memoryIo({
    '/page.fud': '<link rel="component" href="./x-around.fud">\n<html><head></head><body><x-around></x-around></body></html>\n',
    '/x-input.fud':
      '@code {\n  const { ctrl } = props<{ ctrl?: Control<unknown> }>();\n}\n' +
      '<x-input><template shadowrootmode="open" formassociated><input control=@ctrl></template></x-input>\n',
    '/x-around.fud':
      '<link rel="component" href="./x-input.fud">\n@code {\n  const { ctrl } = props<{ ctrl?: Control<unknown> }>();\n}\n' +
      '<x-around><template shadowrootmode="open"><x-input control=@ctrl></x-input><p error=@ctrl></p></template></x-around>\n',
  }),
);

const field = graph.components.get('x-field')!;

describe('a field with an optional control', () => {
  const html = (ctrl: unknown): string =>
    componentHtml(evalModule(emitComponentModule(graph, field), ['render'])['render'] as ServerRender, 'x-field', { ctrl });

  it('is painted with no error when nobody gives it', () => {
    expect(html(undefined)).toContain('<p id="fud-e-ctrl"></p>');
    expect(html(undefined)).not.toContain('aria-invalid');
  });

  it('is painted with its error when somebody does', () => {
    const f = form({ email: control('') });
    f.$setErrors({ email: { taken: true } });
    expect(html(f.email)).toContain('aria-invalid="true"');
  });

  it('says what its author wrote while there is no control, and then what its form says', () => {
    const io = memoryIo({
      '/page.fud': '<link rel="component" href="./x-f.fud">\n<html><head></head><body><x-f></x-f></body></html>\n',
      '/x-e.fud': '<x-e><template shadowrootmode="open"><slot></slot></template></x-e>\n',
      '/x-f.fud': '<link rel="component" href="./x-e.fud">\n@code {\n  const { ctrl, error } = props<{ ctrl?: Control<unknown>; error?: string }>();\n}\n<x-f><template shadowrootmode="open"><input control=@ctrl><p error=@ctrl>@error</p></template></x-f>\n',
    });
    const one = resolveComponents('/page.fud', io);
    const render = evalModule(emitComponentModule(one, one.components.get('x-f')!), ['render'])['render'] as ServerRender;
    const said = (props: object): string => /<p[^>]*>(.*)<\/p>/u.exec(componentHtml(render, 'x-f', props))![1]!;
    const f = form({ email: control('', [], { messages: { taken: () => 'Taken.' } }) });
    expect(said({ error: 'No room.' })).toBe('No room.');
    expect(said({ error: 'No room.', ctrl: f.email })).toBe('');
    f.$setErrors({ email: { taken: true } });
    expect(said({ error: 'No room.', ctrl: f.email })).toBe('Taken.');
  });

  it('answers to a form by itself only when nobody has to give it its control', () => {
    const base = (type: string, html = '<input id="f" control=@ctrl>', bridge = ' shadowrootreferencetarget="f"', marker = 'formassociated'): string => {
      const io = memoryIo({
        '/page.fud': '<link rel="component" href="./x-f.fud">\n<html><head></head><body><x-f></x-f></body></html>\n',
        '/x-f.fud': `@code {\n  const { ctrl } = props<{ ${type} }>();\n}\n<x-f><template shadowrootmode="open" ${marker}${bridge}>${html}</template></x-f>\n`,
      });
      const one = resolveComponents('/page.fud', io);
      return /extends (\w+)/u.exec(emitComponentClientModule(one, one.components.get('x-f')!))![1]!;
    };
    expect(base('ctrl?: Control<unknown>')).toBe('FudicFieldElement');
    expect(base('ctrl: Control<unknown>')).toBe('FudicControlElement');
    expect(base('ctrl?: Control<unknown>', '<input id="f">')).toBe('FudicFieldElement');
    // With no field named there is none to answer with.
    expect(base('ctrl?: Control<unknown>', undefined, '')).toBe('FudicControlElement');
    // One that sends its form holds no value, and nothing else in it has to move for it to come up.
    expect(base('label?: string', '<b>Send</b>', '', 'formassociated="submit"')).toBe('FudicSubmitElement');
    expect(base('label?: string', '<b>Send</b>', '', 'formassociated="other"')).toBe('FudicControlElement');
  });

  it('binds a type that is a prop as its types say, when they all are the same field', () => {
    const bind = (type: string, attr = '@type'): string => {
      const io = memoryIo({
        '/page.fud': '<link rel="component" href="./x-f.fud">\n<html><head></head><body><x-f></x-f></body></html>\n',
        '/x-f.fud': `@code {\n  const { ctrl, type } = props<{ ctrl: Control<unknown>; type?: ${type} }>();\n}\n<x-f><template shadowrootmode="open" formassociated><input type=${attr} control=@ctrl></template></x-f>\n`,
      });
      const one = resolveComponents('/page.fud', io);
      return /import \{ (\w+) \} from '@fudic\/forms\/dom'/u.exec(emitComponentClientModule(one, one.components.get('x-f')!))![1]!;
    };
    expect(bind('"text" | "email" | "time"')).toBe('bindText');
    // Over a `str` a date is its text, so one binding is good for both.
    expect(bind('"date" | "time" | "datetime-local"')).toBe('bindDate');
    expect(bind('"time" | "date"')).toBe('bindDate');
    expect(bind("'number' | 'range'")).toBe('bindNumber');
    for (const mixed of ['"text" | "number"', '"submit"', 'string', 'Kind']) expect(bind(mixed)).toBe('bindByType');
    expect(bind('"text"', '"@type"')).toBe('bindText');
    expect(bind('"text"', '"@(type)x"')).toBe('bindByType');
  });

  it('gives the field the value it starts with, only while there is no control', () => {
    const io = memoryIo({
      '/page.fud': '<link rel="component" href="./x-f.fud">\n<html><head></head><body><x-f></x-f></body></html>\n',
      '/x-f.fud': '@code {\n  const { ctrl, value } = props<{ ctrl?: Control<unknown>; value?: string }>();\n}\n<x-f><template shadowrootmode="open" formassociated><input value=@value control=@ctrl><input value=@value></template></x-f>\n',
    });
    const one = resolveComponents('/page.fud', io);
    const js = emitComponentClientModule(one, one.components.get('x-f')!);
    expect(js).toMatch(/\$v = \(value\);\s+if \(\(ctrl\) == null\) \$fieldStart\(\$n0, "value", \$v\);/u);
    expect(js).toContain("fieldStart as $fieldStart } from '@fudic/dom';");
    expect(js).toMatch(/\$v = \(value\);\s+\$dom\.setLive\(\$n1, "value", \$v\);/u);
  });

  it('tells its base where the error of its field is, when the field is the one it names', () => {
    const named = (html: string): string => {
      const io = memoryIo({
        '/page.fud': '<link rel="component" href="./x-f.fud">\n<html><head></head><body><x-f></x-f></body></html>\n',
        '/x-f.fud': `@code {\n  const { ctrl } = props<{ ctrl?: Control<unknown> }>();\n}\n<x-f><template shadowrootmode="open" formassociated shadowrootreferencetarget="f">${html}</template></x-f>\n`,
      });
      const one = resolveComponents('/page.fud', io);
      return emitComponentClientModule(one, one.components.get('x-f')!);
    };
    expect(named('<input id="f" control=@ctrl><p error=@ctrl></p>')).toContain('static messageTarget = "fud-e-ctrl";');
    expect(named('<input id="f" control=@ctrl><p id="m" error=@ctrl></p>')).toContain('static messageTarget = "m";');
    expect(named('<input id="f" control=@ctrl>')).not.toContain('messageTarget');
  });

  it('writes the message of a control that crosses only when there is one, and again when it moves', () => {
    const js = emitComponentClientModule(crossing, crossing.components.get('x-around')!);
    expect(js).toMatch(/const (\$fc\d) = ctrl;\s+\$n\d && \1 && \$cd\.push\(bindMessage\(\$n\d, \1\)\);/u);
    expect(js).toMatch(/if \(2 in \$p\) \$cb\(\);/u);
  });
});
