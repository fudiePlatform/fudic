/**
 * The texts of a `.fudapi` (SDD-60 §3.6, §3.9): templates whose `{x}` takes what the error
 * carries — the one argument of a rule (`{n}`), one of several, or a field of the server's
 * problem (`{detail}`). And `messages`, the project's texts by code, which replaces
 * `setMessages`.
 */

import { setMessages } from '../messages.js';
import { INTEGER_RANGES } from '../typed/range.js';
import type { Messages } from '../types.js';

/**
 * A message function from a template: `Mínimo {n} caracteres.`
 *
 * A `range` error carries only the width (`'u8'`), so its `{min}` and `{max}` are that width's
 * bounds: the same a `range` text under the field reads, where the type is known at build time.
 */
export function text(template: string): (v: unknown) => string {
  return (v) =>
    template.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/gu, (_, key: string) => {
      if (typeof v === 'object' && v !== null) return String((v as Readonly<Record<string, unknown>>)[key]);
      const bounds = typeof v === 'string' ? INTEGER_RANGES[v] : undefined;
      if (bounds !== undefined && (key === 'min' || key === 'max')) return String(bounds[key === 'min' ? 0 : 1]);
      return String(v);
    });
}

/** The `messages` of the project: installed once, when its module is evaluated. */
export function messages(texts: Readonly<Record<string, string>>): void {
  const out: Record<string, (v: unknown) => string> = {};
  for (const [code, template] of Object.entries(texts)) out[code] = text(template);
  setMessages(out as Messages);
}
