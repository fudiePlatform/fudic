/**
 * What the compiler is told about the fields of a `form` (SDD-81 §3.7): each one by its path,
 * with its type as written — `str`, `file`, `file[]`… — and the types its `accept` rule lists.
 *
 * It is how a `.fud` knows, without reading the contract, that `<input type="file">` is bound to
 * a `file` (`FUD1484`–`FUD1486`), and which `accept` to write on it. A group is not a field: its
 * fields are, under `group.field`.
 */

import type { FormDecl, FormMember, RuleUse, TypeExpr } from './ast.js';

export interface FormFieldFact {
  /** As written, without `?`: `str`, `u8`, `file`, `file[]`, `str[]`. */
  readonly type: string;
  /** The types of its `accept` rule, as written: `image/png, image/jpeg`. */
  readonly accept?: string;
  /** What its rules say to the component that edits it, by the prop that takes it: `{ required: true, max: 8 }`. */
  readonly limits?: Readonly<Record<string, string | number | true>>;
}

const NUMERIC = /^(?:[ui](?:8|16|32)|f32|f64)$/u;

/**
 * The limits of a field, so the component that edits it is not told them again: a rule is written once,
 * in the contract, and it is the same in the server, in the form and in the field.
 *
 * Only what the field has to know BEFORE the user is wrong: that it has to be filled in, how far its
 * buttons go, how many fit. The length of a text is not here: cut as it is written, nobody would read
 * what the rule says of it.
 */
function limitsOf(type: string, rules: readonly RuleUse[]): Record<string, string | number | true> {
  const out: Record<string, string | number | true> = {};
  for (const rule of rules) {
    const [arg] = rule.args;
    const name = rule.name.text;
    // `false` is a value: a box that must be ticked is another rule.
    if (name === 'required' && type !== 'bool') out['required'] = true;
    else if (name === 'accept') {
      const types = arg ?? rule.text;
      if (types?.kind === 'string') out['accept'] = types.text;
    } else if (arg?.kind !== 'number') continue;
    else if ((name === 'min' || name === 'max') && NUMERIC.test(type)) out[name] = arg.value;
    else if (name === 'max-size') out['maxSize'] = arg.size ?? String(arg.value);
    // How many fit. Of a list of numbers, `max` is how big each one is.
    else if (name === 'max-length' && (type === 'str[]' || type === 'file[]')) out['max'] = arg.value;
  }
  return out;
}

const typeText = (t: TypeExpr): string => {
  const bare = t.kind === 'optional' ? t.inner : t;
  if (bare.kind === 'list') return `${typeText(bare.element)}[]`;
  return bare.kind === 'named' ? bare.name.text : 'map';
};

/** The fields of a form by path, its groups walked through. */
export function formFields(decl: Pick<FormDecl, 'fields'>): Readonly<Record<string, FormFieldFact>> {
  const out: Record<string, FormFieldFact> = {};
  const walk = (members: readonly FormMember[], prefix: string): void => {
    for (const m of members) {
      const path = `${prefix}${m.name.text}`;
      if (m.kind === 'form-group') {
        walk(m.fields, `${path}.`);
        continue;
      }
      // `accept "…"` and `accept "…" "text"`: the types are the first string either way.
      const type = typeText(m.type);
      const limits = limitsOf(type, m.rules);
      const accept = limits['accept'] as string | undefined;
      out[path] = { type, ...(accept !== undefined ? { accept } : {}), ...(Object.keys(limits).length > 0 ? { limits } : {}) };
    }
  };
  walk(decl.fields, '');
  return out;
}
