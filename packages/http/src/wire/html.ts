/**
 * An `html` field of a `load` reaches the view MARKED (hallazgo 40): declaring a field `html` in
 * the contract is the server saying it answers for that markup, so `@raw(data.body)` writes it
 * as HTML on both ends. Cleaning it is whoever serves it's business, as `trustedHtml` says.
 *
 * The wire still carries text, and it has to: a backend in another language writes the same
 * frames, and JSON has no mark. The mark is put back where the data reaches a view — the
 * server's render and `readFrames`, which the browser and the Service Worker read with — by the
 * types the `.fudapi` declares, so only what the contract calls `html` is ever marked.
 */

import type { Ty } from './ty.js';

/**
 * The mark `trustedHtml` of `@fudic/dom` puts, by the same global symbol: this package does not
 * depend on the DOM one, and the registry is what makes two copies agree (`TRUSTED` there).
 */
const TRUSTED = Symbol.for('fudic.trustedHtml');

/** The text of an `html` value: text as it is, a value marked already as its text. */
const textOf = (v: unknown): string | undefined => {
  if (typeof v === 'string') return v;
  const text = typeof v === 'object' && v !== null ? (v as { readonly fudicTrustedHtml?: unknown }).fudicTrustedHtml : undefined;
  return typeof text === 'string' ? text : undefined;
};

/** `text` as trusted HTML, the very shape `trustedHtml(text)` makes. */
export function trusted(text: string): unknown {
  return Object.freeze({ [TRUSTED]: text, fudicTrustedHtml: text, toString: () => text });
}

/** `v` with every value its type calls `html` marked; anything else as it is. Idempotent. */
export function markHtml(ty: Ty, v: unknown): unknown {
  if (v === undefined || v === null) return v;
  if (ty === 'html') {
    const text = textOf(v);
    return text === undefined ? v : trusted(text);
  }
  if (typeof ty === 'string' || 'oneOf' in ty) return v;
  if ('opt' in ty) return markHtml(ty.opt, v);
  if ('list' in ty) return Array.isArray(v) ? v.map((x) => markHtml(ty.list, x)) : v;
  if (typeof v !== 'object' || isThenable(v)) return v;
  if ('map' in ty) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, markHtml(ty.map[1], x)]));
  return markFields(ty.fields(), v);
}

/**
 * The `data` of a `load` with its `html` fields marked, by the field types of its spec. A
 * `later` field is still a promise here and is left alone: its handlers are attached already,
 * and a second promise in its place would reject unheard.
 */
export function markFields(fields: Readonly<Record<string, Ty>> | undefined, data: unknown): unknown {
  if (fields === undefined || typeof data !== 'object' || data === null) return data;
  const record = data as Readonly<Record<string, unknown>>;
  const out: Record<string, unknown> = { ...record };
  for (const [name, ty] of Object.entries(fields)) {
    if (name in record) out[name] = markHtml(ty, record[name]);
  }
  return out;
}

const isThenable = (v: object): boolean => typeof (v as { readonly then?: unknown }).then === 'function';
