/**
 * What the functions of a `.fudapi` receive as files (SDD-81 §3.3, §3.5): whether a call may carry
 * one, and the `max-size` each file slot declares. The module a function compiles to says it to the
 * server; a deploy adapter checks it against what its host lets a request body be.
 */

import { ruleCall } from './rule-call.js';
import type { FnDecl, FormMember, RuleUse } from './ast.js';
import { fileIn } from './types-check.js';
import type { ApiIndex, ApiSource } from './index-api.js';
import { isFile } from './validate-form.js';

/** The form `d` takes, when it names one the index knows. */
function formOf(d: FnDecl, index: ApiIndex): readonly FormMember[] | undefined {
  const form = d.form === undefined ? undefined : index.lookup('form', d.form.name.text);
  return form?.decl.kind === 'form' ? form.decl.fields : undefined;
}

/**
 * Whether a call of `d` may carry a file: one of its body arguments reaches a `file`, or a field of
 * its form is one. `path` is the file `d` is declared in.
 */
export function carriesFiles(d: FnDecl, index: ApiIndex, path: string): boolean {
  const inForm = (members: readonly FormMember[]): boolean =>
    members.some((m) => (m.kind === 'form-group' ? inForm(m.fields) : isFile(m.type)));
  const form = formOf(d, index);
  if (form !== undefined && inForm(form)) return true;
  return d.args.some((a) => a.place === 'body' && fileIn(a.type, index, path) !== undefined);
}

/**
 * The `max-size` of each file slot of `d` that declares one, in bytes, by its path in the call
 * (`foto`, `perfil.avatar`). A `file[]` says it once for all its elements.
 */
export function maxSizes(d: FnDecl, index: ApiIndex): readonly (readonly [string, number])[] {
  const out: (readonly [string, number])[] = [];
  const add = (path: string, rules: readonly RuleUse[]): void => {
    const use = rules.find((r) => r.name.text === 'max-size');
    const rule = use === undefined ? undefined : index.lookup('rule', 'max-size');
    const n = use === undefined || rule?.decl.kind !== 'rule' ? undefined : ruleCall(use, rule.decl.params).args[0];
    if (n?.kind === 'number') out.push([path, n.value]);
  };
  const walk = (members: readonly FormMember[], prefix: string): void => {
    for (const m of members) {
      const path = prefix === '' ? m.name.text : `${prefix}.${m.name.text}`;
      if (m.kind === 'form-group') walk(m.fields, path);
      else if (isFile(m.type)) add(path, m.rules);
    }
  };
  walk(formOf(d, index) ?? [], '');
  for (const a of d.args) if (a.place === 'body' && isFile(a.type)) add(a.name.text, a.rules);
  return out;
}

/** What the functions of one `.fudapi` receive as files. */
export interface Uploads {
  /** Whether some call of it may carry a file. */
  readonly files: boolean;
  /** Each `max-size` it declares: `<id> <function>.<slot>` and the bytes. */
  readonly limits: readonly { readonly field: string; readonly bytes: number }[];
}

export function uploadsOf(source: ApiSource, index: ApiIndex): Uploads {
  const fns = source.file.declarations.flatMap((d) => (d.kind === 'fn' ? [d] : []));
  return {
    files: fns.some((d) => carriesFiles(d, index, source.path)),
    limits: fns.flatMap((d) => maxSizes(d, index).map(([path, bytes]) => ({ field: `${source.id} ${d.name.text}.${path}`, bytes }))),
  };
}
