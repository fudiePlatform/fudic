/**
 * A `form` of a `load`: what the handler returns for it, `{ personForm: … }`, is a value of the
 * form, and the page arrives with its fields filled. This is the shape of that value, in the
 * three languages it is written in: the types, the wire and `fud-data`.
 *
 * It is the value of the form without its files, which no server can put in an `<input>`. A
 * number and a date may be `null`, their empty: `required` is what the user owes, not the server.
 */

import type { Decl, FormDecl, FormMember, FormRef, LoadDecl, TypeExpr } from './ast.js';
import type { DataTy } from './data-shape.js';
import type { ApiIndex } from './index-api.js';
import { isNumeric } from './types-check.js';

/** One field of the value, or a group of them. */
type Member =
  | { readonly name: string; readonly group: readonly Member[] }
  | { readonly name: string; readonly type: string; readonly list: boolean };

/** What a control holds for a type: every text is a `str`. */
const held = (name: string): string => (name === 'bool' || name === 'date' || isNumeric(name) ? name : 'str');

const bare = (t: TypeExpr): TypeExpr => (t.kind === 'optional' ? t.inner : t);
const nameOf = (t: TypeExpr): string => (t.kind === 'named' ? t.name.text : 'str');

function membersOf(fields: readonly FormMember[]): readonly Member[] {
  return fields.flatMap((m): readonly Member[] => {
    const name = m.name.text;
    if (m.kind === 'form-group') return [{ name, group: membersOf(m.fields) }];
    const type = bare(m.type);
    const of = nameOf(type.kind === 'list' ? bare(type.element) : type);
    return of === 'file' ? [] : [{ name, type: held(of), list: type.kind === 'list' }];
  });
}

/** The forms a declaration names: the one a function takes, the ones `load` fills. */
export function formsOf(d: Decl): readonly FormRef[] {
  if (d.kind === 'load') return d.forms ?? [];
  return d.kind === 'fn' && d.form !== undefined ? [d.form] : [];
}

/** The forms a `load` fills, those the project declares. */
export function loadForms(load: LoadDecl, index: ApiIndex): readonly FormDecl[] {
  return formsOf(load).flatMap((f) => index.lookup('form', f.name.text)?.decl ?? []);
}

/** Whether a member may be `null`: a number and a date, whose empty it is. */
const nullable = (type: string): boolean => type !== 'str' && type !== 'bool';
const TS: Readonly<Record<string, string>> = { str: 'string', bool: 'boolean', date: 'Date' };

/** `{ readonly name: string; readonly age: number | null }`. */
export function loadFormType(form: FormDecl): string {
  const type = (members: readonly Member[]): string => {
    const fields = members.map((m) => {
      if ('group' in m) return `readonly ${m.name}: ${type(m.group)}`;
      const ts = TS[m.type] ?? 'number';
      return `readonly ${m.name}: ${m.list ? `readonly ${ts}[]` : nullable(m.type) ? `${ts} | null` : ts}`;
    });
    return `{ ${fields.join('; ')} }`;
  };
  return type(membersOf(form.fields));
}

/** The wire descriptor (`Ty` of `@fudic/http/wire`), as code. */
export function loadFormWire(form: FormDecl): string {
  const wire = (members: readonly Member[]): string => {
    const fields = members.map((m) => {
      if ('group' in m) return `${m.name}: ${wire(m.group)}`;
      const type = JSON.stringify(m.type);
      return `${m.name}: ${m.list ? `{ list: ${type} }` : nullable(m.type) ? `{ opt: ${type} }` : type}`;
    });
    return `{ fields: () => ({ ${fields.join(', ')} }) }`;
  };
  return wire(membersOf(form.fields));
}

/** Its type in `fud-data`. `types` receives its record and one per group: no `type` starts with `$`. */
export function loadFormShape(form: FormDecl, types: Record<string, Readonly<Record<string, DataTy>>>): DataTy {
  const shape = (ref: string, members: readonly Member[]): DataTy => {
    types[ref] = Object.fromEntries(
      members.map((m): [string, DataTy] => {
        if ('group' in m) return [m.name, shape(`${ref}.${m.name}`, m.group)];
        return [m.name, m.list ? { list: m.type } : nullable(m.type) ? { opt: m.type } : m.type];
      }),
    );
    return { ref };
  };
  return shape(`$${form.name.text}`, membersOf(form.fields));
}
