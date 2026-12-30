/** BUG-60 §3.1 — the shape of a route's `data`, as the compiler writes it into the page. */

import { describe, expect, it } from 'vitest';
import { createApiIndex, dataShape, framesShape, parseApi, validateApi } from '../src/index.js';
import { declarationsOf, moduleOf, project } from './emit/_project.js';
import { app } from './project.js';

describe('dataShape', () => {
  it('the fields of load, and every type they reach by its name, a type of another file included', () => {
    const shared = app('shared', 'type Tag\n  label  str\n');
    const route = app(
      'routes/x',
      [
        'load ssr',
        '  users  Person[]',
        '  grid   i32[][]',
        '  byId   map str Person',
        '  tone   Tone',
        '  note   str?',
        '  odd    Nobody',
        '',
        'type Person',
        '  id    i32',
        '  boss  Person?',
        '  tags  Tag[]',
        '  when  date',
        '',
        'enum Tone',
        '  info',
        '  warn',
        '',
      ].join('\n'),
    );
    expect(dataShape(route, createApiIndex([shared, route]))).toEqual({
      fields: {
        users: { list: { ref: 'Person' } },
        grid: { list: { list: 'i32' } },
        byId: { map: ['str', { ref: 'Person' }] },
        tone: { oneOf: ['info', 'warn'] },
        note: { opt: 'str' },
        odd: 'any',
      },
      types: {
        Person: { id: 'i32', boss: { opt: { ref: 'Person' } }, tags: { list: { ref: 'Tag' } }, when: 'date' },
        Tag: { label: 'str' },
      },
    });
  });

  it('nothing for a file with no load', () => {
    const source = app('routes/y', 'get search\n  -> str\n');
    expect(dataShape(source, createApiIndex([source]))).toBeUndefined();
  });
});

const FILLED_TEXT = [
  'load ssr',
  '  title  str',
  '  form personForm',
    '',
    'form personForm',
    '  name  str = ""',
    '  id  uuid',
    '  age  u8',
    '  born  date?',
    '  on  bool',
    '  tags  str[]',
    '  photo  file?',
    '  docs  file[]',
    '  access  group',
    '    key  str',
    '',
].join('\n');
const FILLED = app('routes/f', FILLED_TEXT);

describe('a form that load fills', () => {
  it('is one more field, a record of what its controls hold, without its files', () => {
    expect(dataShape(FILLED, createApiIndex([FILLED]))).toEqual({
      fields: { title: 'str', personForm: { ref: '$personForm' } },
      types: {
        $personForm: {
          name: 'str',
          id: 'str',
          age: { opt: 'u8' },
          born: { opt: 'date' },
          on: 'bool',
          tags: { list: 'str' },
          access: { ref: '$personForm.access' },
        },
        '$personForm.access': { key: 'str' },
      },
    });
  });

  it('is typed and written the same way', () => {
    const p = project({ 'routes/f': FILLED_TEXT });
    const value =
      '{ readonly name: string; readonly id: string; readonly age: number | null; readonly born: Date | null; readonly on: boolean; readonly tags: readonly string[]; readonly access: { readonly key: string } }';
    expect(declarationsOf(p, 'routes/f')).toContain(`export interface LoadData { readonly title: string; readonly personForm: ${value} }`);
    expect(moduleOf(p, 'routes/f', 'server')).toContain(
      'fields: { title: "str", personForm: { fields: () => ({ name: "str", id: "str", age: { opt: "u8" }, born: { opt: "date" }, on: "bool", tags: { list: "str" }, access: { fields: () => ({ key: "str" }) } }) } }',
    );
  });

  it('one nobody declares is none, and an odd type is a text', () => {
    const odd = app('routes/o', 'load ssr\n  form nope\n  form odd\n\nform odd\n  m  map str str\n');
    expect(dataShape(odd, createApiIndex([odd]))).toEqual({ fields: { odd: { ref: '$odd' } }, types: { $odd: { m: 'str' } } });
  });

  it('alone is all of `data`; from another file, the module hands it on to the view', () => {
    const p = project({ 'routes/a': 'load ssr\n  form f\n  form f2\n', 'forms/f': 'form f\n  a  str\n\nform f2\n  b  str\n' });
    expect(declarationsOf(p, 'routes/a')).toContain('LoadData { readonly f: { readonly a: string }; readonly f2: { readonly b: string } }');
    expect(moduleOf(p, 'routes/a', 'server')).toContain('export { f, f2 };');
    expect(moduleOf(p, 'routes/a', 'server')).toContain('import { f, f2 } from "fudic:forms/f";');
  });

  it('in the browser it starts with what the page came with', () => {
    const p = project({ 'forms/f': 'form f\n  a  str\n' });
    expect(moduleOf(p, 'forms/f', 'browser')).toContain("import { started } from '@fudic/forms/dom';");
    expect(moduleOf(p, 'forms/f', 'browser')).toContain('export const f = started("f", formOf(');
    expect(moduleOf(p, 'forms/f', 'server')).not.toContain('started');
  });
});

describe('`form` under load', () => {
  const said = (text: string): string[] => {
    const source = app('routes/f', text);
    return [...parseApi(text).diagnostics, ...validateApi(source, createApiIndex([source]), { route: { params: [] } })].map((d) => d.code);
  };

  it('is a field called `form` when what follows is a type', () => {
    for (const line of ['form  str', 'form  Order', 'form  str?', 'form  map str str']) {
      expect(parseApi(`load ssr\n  ${line}\n`).value.declarations[0]).toMatchObject({ fields: [{ name: { text: 'form' } }] });
    }
  });

  it('names one that exists, once, and no field has its name', () => {
    expect(said('load ssr\n  form f\n\nform f\n  a  str\n')).toEqual([]);
    expect(said('load ssr\n  form nope\n')).toEqual(['FUD1080']);
    expect(said('load ssr\n  form\n')).toEqual(['FUD1063']);
    expect(said('load ssr\n  form f\n  form f\n\nform f\n  a  str\n')).toEqual(['FUD1082']);
    expect(said('load ssr\n  f  str\n  form f\n\nform f\n  a  str\n')).toEqual(['FUD1082']);
  });
});

describe('framesShape (SDD-70 §3.7)', () => {
  it('every field of load, a `later` one by what it resolves to, and which are `later`', () => {
    const route = app('routes/y', ['load ssr', '  title  str', '  users  Person[]  later', '', 'type Person', '  id  i32', ''].join('\n'));
    expect(framesShape(route, createApiIndex([route]))).toEqual({
      fields: { title: 'str', users: { list: { ref: 'Person' } } },
      types: { Person: { id: 'i32' } },
      later: ['users'],
    });
  });

  it('a file without load has none', () => {
    const route = app('routes/z', 'get f\n');
    expect(framesShape(route, createApiIndex([route]))).toBeUndefined();
  });
});
