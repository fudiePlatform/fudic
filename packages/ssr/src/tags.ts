/**
 * How a start tag and a shadow root's `<template>` are written: the rules the tree serializer and
 * the writer share, so the two write the same bytes.
 */

import { escapeAttr } from '@fudic/dom';
import type { AttrMap } from './attr-ops.js';

/** The marker the emit puts on a host whose sheets are files; consumed, never written. */
export const SHEETS_ATTR = 'data-fud-sheets';

/** The marker naming the shared sheets a host adopts. */
export const ADOPT_ATTR = 'data-fud-adopt';

/**
 * The start tag of an element. `chosen` is what the `value=@x` of the `<select>` an `<option>`
 * belongs to decided for it — it wins over a `selected` the option wrote itself — or `undefined`
 * when no such value is in play.
 */
export function startTagHtml(tag: string, attrs: AttrMap, chosen?: boolean): string {
  let out = `<${tag}`;
  for (const [name, value] of attrs) {
    // What the emit tells the serializer about a host's sheets as files (SDD-73 §3.5): it is
    // written as the `<link>`s of the template, and nothing in the page reads it after that.
    if (name === SHEETS_ATTR) continue;
    if (chosen !== undefined && name === 'selected') continue;
    out += ` ${name}="${escapeAttr(value)}"`;
  }
  return `${out}${chosen === true ? ' selected=""' : ''}>`;
}

/** What its author wrote on a shadow root, and what the graph decided for it. */
export interface ShadowInit {
  readonly delegatesFocus?: boolean;
  readonly referenceTarget?: string;
  readonly clonable?: boolean;
  readonly serializable?: boolean;
}

/**
 * The opening of a host's shadow root: `<template shadowrootmode="open" …>` and, for a component
 * whose sheets are files, one `<link>` per sheet at its start, so the browser asks for them before
 * it reads the content they style.
 *
 * The sheets it adopts are named by the host's own `data-fud-adopt`: a component with no CSS
 * carries none, and so announces no sheet.
 */
export function shadowOpenHtml(host: AttrMap, init: ShadowInit = {}): string {
  const focus = init.delegatesFocus === true ? ' shadowrootdelegatesfocus' : '';
  const clonable = init.clonable === true ? ' shadowrootclonable' : '';
  const serializable = init.serializable === true ? ' shadowrootserializable' : '';
  const bridge =
    init.referenceTarget === undefined ? '' : ` shadowrootreferencetarget="${escapeAttr(init.referenceTarget)}"`;
  const specifier = host.get(ADOPT_ATTR);
  const adopts = specifier === undefined ? '' : ` shadowrootadoptedstylesheets="${escapeAttr(specifier)}"`;
  let out = `<template shadowrootmode="open"${focus}${clonable}${serializable}${bridge}${adopts}>`;
  for (const href of (host.get(SHEETS_ATTR) ?? '').split(' ')) {
    if (href !== '') out += `<link rel="stylesheet" href="${escapeAttr(href)}">`;
  }
  return out;
}

/**
 * Whether an `<option>` is one a `<select>`'s value chooses (SDD-74 §4.4). Its value is its
 * `value` attribute, or its text with its white space collapsed, as HTML reads it.
 */
export function optionChosen(value: string | undefined, text: string, wanted: readonly string[]): boolean {
  return wanted.includes(value ?? text.replace(/[\t\n\f\r ]+/gu, ' ').trim());
}
