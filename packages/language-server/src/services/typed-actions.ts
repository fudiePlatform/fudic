/**
 * The repairs of what the typed pass says of a `.fud`, each the first of its bulb:
 *
 * - «Use textContent» on a `FUD1555` over an `innerHTML` assignment (SDD-84 §4.6), the way out
 *   most text needs — it is written as text, nothing is parsed, and no Trusted Types policy has
 *   to bless it. The other sinks have no such twin, and get none.
 * - «Call `count()`» on a `FUD1156`: a signal painted without its parentheses.
 */

import type { SourceDiagnostic } from '@fudic/diagnostics';
import type { CodeAction, Range } from '@volar/language-service';
import type { TextDocument } from 'vscode-languageserver-textdocument';
import type { Span } from '@fudic/compiler';

/** The codes these bulbs repair. */
const TYPED_REPAIRS = { trustedTypesSink: 'FUD1555', uncalledSignal: 'FUD1156' } as const;

/** The member written on the left of the assignment, as `.innerHTML`, right before its operator. */
const INNER_HTML = /\.\s*innerHTML(?=\s*\+?=(?!=))/u;

type RangeOf = (document: TextDocument, span: Span) => Range;

/** A preferred quick fix that writes `newText` over `span`. */
function fix(title: string, document: TextDocument, span: Span, newText: string, rangeOf: RangeOf): CodeAction {
  return {
    title,
    kind: 'quickfix',
    isPreferred: true,
    diagnostics: [],
    edit: { changes: { [document.uri]: [{ range: rangeOf(document, span), newText }] } },
  };
}

/** «Use textContent» for every `FUD1555` of `diagnostics` that is an `innerHTML` assignment in `source`. */
export function trustedTypesActions(
  source: string,
  document: TextDocument,
  diagnostics: readonly SourceDiagnostic[],
  rangeOf: RangeOf,
): CodeAction[] {
  const out: CodeAction[] = [];
  for (const d of diagnostics) {
    if (d.code !== TYPED_REPAIRS.trustedTypesSink) continue;
    const match = INNER_HTML.exec(source.slice(d.span.start, d.span.end));
    if (match === null) continue;
    const end = d.span.start + match.index + match[0].length;
    out.push(fix('Use textContent', document, { start: end - 'innerHTML'.length, end }, 'textContent', rangeOf));
  }
  return out;
}

/** «Call `count()`» for every `FUD1156` of `diagnostics`: the parentheses, after the signal as written. */
export function signalActions(
  source: string,
  document: TextDocument,
  diagnostics: readonly SourceDiagnostic[],
  rangeOf: RangeOf,
): CodeAction[] {
  return diagnostics
    .filter((d) => d.code === TYPED_REPAIRS.uncalledSignal)
    .map((d) => fix(`Call ${source.slice(d.span.start, d.span.end)}()`, document, { start: d.span.end, end: d.span.end }, '()', rangeOf));
}
