/**
 * Tree serialization (SDD-14 §3.2, §4.3 · SDD-16 §4.1). One lazy walk, three
 * consumers: `renderToString` joins it, `renderToStream` encodes it, and the
 * emit's `async function*` (SDD-15) reuses the same exported escaping rules.
 *
 * Rules:
 *  - void elements (`img`, `br`, …) self-close: no children, no closing tag;
 *  - rawtext elements (`script`, `style`) emit their text children UNescaped;
 *  - a shadow root serializes as
 *    `<template shadowrootmode="open" shadowrootadoptedstylesheets="<host-tag>">…</template>`,
 *    the first thing inside its host. No `host="tag"` marker is emitted; the
 *    `<style host>` mechanism is retired. Component styles are a shared sheet
 *    named by the host tag: `<style type="module" specifier="<tag>">` in the page
 *    head (emit, SDD-15 §4.8) plus `shadowrootadoptedstylesheets="<tag>"` here.
 *    Standard attributes only — the specifier IS the tag, no invented namespace;
 *    the polyfill is a pure feature-detected fallback, so native support needs
 *    zero change (SDD-18);
 *  - text is escaped for text context (`& < >`), attribute values for attribute
 *    context (`& "`); a comment neutralizes an inner `-->`.
 */

import { escapeAttr, escapeText } from '@fudic/dom';
import { optionChosen, shadowOpenHtml, startTagHtml } from './tags.js';
import { type SsrNode, type SsrNodeImpl, asImpl } from './tree.js';

/** The escaping lives in `@fudic/dom`, where the compiler writes templates with it too. */
export { escapeAttr, escapeText };

/** https://html.spec.whatwg.org/#void-elements */
const VOID_ELEMENTS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

/** Elements whose text content must NOT be escaped. */
const RAWTEXT_ELEMENTS = new Set(['script', 'style']);

/**
 * The single tree walk, as a LAZY generator of HTML text pieces (one per node
 * boundary). Emits the exact same pieces `renderToString` used to concatenate.
 */
export function serializeChunks(root: SsrNode): Generator<string> {
  return serialize(asImpl(root));
}

/** Unchanged contract (SDD-14 §3.2), now joined over the shared walk. */
export function renderToString(root: SsrNode): string {
  return [...serializeChunks(root)].join('');
}

/** One node, whole: the walk `serializeChunks` makes, for a node `parts.ts` emits at once. */
export function* serialize(n: SsrNodeImpl): Generator<string> {
  switch (n.kind) {
    case 'text':
      yield escapeText(n.data);
      return;
    case 'comment':
      yield `<!--${neutralizeComment(n.data)}-->`;
      return;
    case 'html':
      // Already the string `htmlOf` decided: markup when trusted, escaped text when not.
      yield n.data;
      return;
    case 'fragment':
      yield* serializeChildren(n);
      return;
    case 'element':
      yield* serializeElement(n);
      return;
  }
}

/** A void element: no children, no closing tag. */
export const isVoid = (n: SsrNodeImpl): boolean => VOID_ELEMENTS.has((n.tag as string).toLowerCase());

/** A rawtext element: its text children go out unescaped. */
export const isRawText = (n: SsrNodeImpl): boolean => RAWTEXT_ELEMENTS.has((n.tag as string).toLowerCase());

function* serializeElement(n: SsrNodeImpl): Generator<string> {
  yield* openElement(n);
  if (isVoid(n)) return; // no children, no closing tag
  yield* elementChildren(n);
  yield `</${n.tag as string}>`;
}

/**
 * The opening of an element: its start tag and, for a host, its whole shadow root. What comes
 * before its light children — and what `parts.ts` writes the first time it reaches one.
 */
export function* openElement(n: SsrNodeImpl): Generator<string> {
  yield startTagHtml(n.tag as string, n.attrs, chosenBy(n));
  if (n.shadow !== null) {
    yield shadowOpenHtml(n.attrs, {
      delegatesFocus: n.delegatesFocus,
      clonable: n.clonable,
      serializable: n.serializable,
      ...(n.referenceTarget === null ? {} : { referenceTarget: n.referenceTarget }),
    });
    yield* serializeChildren(n.shadow);
    yield '</template>';
  }
}

function* elementChildren(n: SsrNodeImpl): Generator<string> {
  if (isRawText(n)) {
    yield* rawChildren(n);
  } else {
    yield* serializeChildren(n);
  }
}

function* serializeChildren(n: SsrNodeImpl): Generator<string> {
  for (const child of n.children) {
    yield* serialize(child);
  }
}

/** Rawtext children: text emitted verbatim; anything else falls back to normal. */
function* rawChildren(n: SsrNodeImpl): Generator<string> {
  for (const child of n.children) yield* rawChild(child);
}

/** One child of a rawtext element: its text verbatim, anything else as usual. */
export function* rawChild(child: SsrNodeImpl): Generator<string> {
  if (child.kind === 'text') {
    yield child.data;
  } else {
    yield* serialize(child);
  }
}

/**
 * Whether the `value=@x` of the `<select>` an `<option>` belongs to — directly or through an
 * `<optgroup>` — chooses it (SDD-74 §4.4); `undefined` when no such value is in play.
 */
function chosenBy(n: SsrNodeImpl): boolean | undefined {
  if (n.tag?.toLowerCase() !== 'option') return undefined;
  const group = n.parent?.tag?.toLowerCase() === 'optgroup' ? n.parent.parent : n.parent;
  const wanted = group?.tag?.toLowerCase() === 'select' ? group.selectValue : undefined;
  if (wanted === undefined) return undefined;
  return optionChosen(n.attrs.get('value'), textOf(n), wanted);
}

/** The text of a node and everything below it. */
function textOf(n: SsrNodeImpl): string {
  return n.kind === 'text' ? n.data : n.children.map(textOf).join('');
}

/** Neutralize an inner `-->` so anchor comments (`<!--fud:if-->`) cannot break out. */
export function neutralizeComment(s: string): string {
  return s.replace(/-->/g, '--&gt;');
}
