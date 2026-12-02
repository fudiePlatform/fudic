/**
 * Whether a component adopts the pieces of the style guide its template needs — and only
 * those. The build and the editor ask the same function, so they say the same thing.
 *
 * The two answers are not symmetric, on purpose. A piece is MISSING when an element of the
 * template is styled by it (`piecesForTag`: a type selector in a rule's subject and the parent
 * it asks for, nothing cleverer), and adding it is always safe. Markup a `@render` pulled in is
 * not judged for it: the editor, which holds the file and not its snippets expanded, cannot
 * see it, and the build says what the editor says. A piece is UNUSED only when pruning it against the
 * shadow root leaves no rule — and the prune keeps whatever it is not sure about, so the
 * warning only comes when it is certain. Neither ever changes what is adopted: the attribute
 * is the truth, and these are only advice about it.
 */

import { FUD1440, FUD1441 } from '@fudic/diagnostics';
import { adoptedStylesOf } from '../binding/index.js';
import { piecesForTag, plainSheet, type GuidePiece } from '../css/index.js';
import type { OffsetMap } from '../expand/index.js';
import type { ElementNode } from '../html/index.js';
import type { Diagnostic } from '../types/index.js';
import { isHeading } from './headings.js';
import { walkElements } from './level.js';
import { prunePage } from './prune.js';
import type { ScopeSurface } from './surface.js';

/**
 * `FUD1440` over the first element of each tag, in each place, a piece styles and the template
 * does not adopt; `FUD1441` over each adopted piece that styles nothing in `surface`. `surface`
 * is what the shadow root can hold; `null` when it cannot be known (a snippet the caller could
 * not expand), and then nothing is called unused. `expansion` is the table of a template whose
 * snippets were expanded: what they wrote is left out of `FUD1440`. `own` is the component's own
 * `<style>`: an element it paints itself does not lack the piece (SDD-89 §3.9) — a copy of the
 * piece moved into it is exactly that.
 */
export function guideAdoptionDiagnostics(
  template: ElementNode | undefined,
  pieces: readonly GuidePiece[],
  surface: ScopeSurface | null,
  expansion?: OffsetMap,
  own = '',
): readonly Diagnostic[] {
  if (template === undefined || pieces.length === 0) return [];
  const adopted = adoptedStylesOf(template).names;
  const named = new Set(adopted.map((a) => a.name));
  const out: Diagnostic[] = [];
  const seen = new Set<string>();
  const ownSheet: readonly GuidePiece[] = own === '' ? [] : [{ name: '', path: '', css: own }];
  walkElements(template.children, (el, ancestors) => {
    const start = el.openSpan.start + 1;
    // A heading is `FUD1445`'s: it goes to the page, and adopting its sheet would settle it here.
    if (expansion?.fromSnippet(start) === true || isHeading(el.name)) return;
    const tag = el.name.toLowerCase();
    const around = ancestors.map((a) => a.name);
    if (piecesForTag(ownSheet, tag, around).length > 0) return;
    const missing = piecesForTag(pieces, tag, around).filter((name) => !named.has(name));
    // One warning per tag and what it lacks: an `<li>` of a `<ul>` and one of an `<ol>` lack
    // different pieces, and each is said once.
    const key = `${tag} ${missing.join(' ')}`;
    if (missing.length === 0 || seen.has(key)) return;
    seen.add(key);
    out.push(FUD1440({ span: { start, end: start + el.name.length }, tag, pieces: missing }));
  });
  if (surface === null) return out;
  const byName = new Map(pieces.map((p) => [p.name, p]));
  for (const { name, span } of adopted) {
    const piece = byName.get(name);
    if (piece === undefined) continue;
    const [pruned] = prunePage(
      [{ key: name, sheet: plainSheet(name, piece.css), scope: 'shadow', surface }],
      [],
    ).value;
    if (pruned!.css === '') out.push(FUD1441({ span, name }));
  }
  return out;
}

/**
 * The tags of the elements of `template` whose content holds `offset`, nearest first: what
 * `piecesForTag` needs to know about an element written there. The root `<template>` is not
 * one of them — it becomes the shadow root, which no selector names.
 */
export function ancestorTagsAt(template: ElementNode, offset: number): readonly string[] {
  let found: readonly string[] = [];
  walkElements(template.children, (el, ancestors) => {
    const end = el.closeSpan?.start ?? el.span.end;
    if (el.openSpan.end < offset && offset <= end) found = [el.name, ...ancestors.map((a) => a.name)];
  });
  return found;
}

/** The text of the `<style>` a component's `<head>` holds, or `''` without one. */
export function ownStyleCss(head: ElementNode | undefined, source: string): string {
  const style = head?.children.find((c): c is ElementNode => c.type === 'element' && c.name === 'style');
  if (style === undefined || style.closeSpan === undefined) return '';
  return source.slice(style.openSpan.end, style.closeSpan.start);
}
