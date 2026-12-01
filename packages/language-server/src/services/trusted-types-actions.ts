/**
 * The repair of a `FUD1555` in a `.fud` (SDD-84 §4.6): «Use textContent» on an `innerHTML`
 * assignment, the way out most text needs — it is written as text, nothing is parsed, and no
 * Trusted Types policy has to bless it. The other sinks have no such twin, and get none.
 */

import type { SourceDiagnostic } from '@fudic/diagnostics';
import type { CodeAction, Range } from '@volar/language-service';
import type { TextDocument } from 'vscode-languageserver-textdocument';
import type { Span } from '@fudic/compiler';

/** The code these bulbs repair. */
const TRUSTED_TYPES_SINK = 'FUD1555';

/** The member written on the left of the assignment, as `.innerHTML`, right before its operator. */
const INNER_HTML = /\.\s*innerHTML(?=\s*\+?=(?!=))/u;

/** «Use textContent» for every `FUD1555` of `diagnostics` that is an `innerHTML` assignment in `source`. */
export function trustedTypesActions(
  source: string,
  document: TextDocument,
  diagnostics: readonly SourceDiagnostic[],
  rangeOf: (document: TextDocument, span: Span) => Range,
): CodeAction[] {
  const out: CodeAction[] = [];
  for (const d of diagnostics) {
    if (d.code !== TRUSTED_TYPES_SINK) continue;
    const match = INNER_HTML.exec(source.slice(d.span.start, d.span.end));
    if (match === null) continue;
    const end = d.span.start + match.index + match[0].length;
    out.push({
      title: 'Use textContent',
      kind: 'quickfix',
      isPreferred: true,
      diagnostics: [],
      edit: { changes: { [document.uri]: [{ range: rangeOf(document, { start: end - 'innerHTML'.length, end }), newText: 'textContent' }] } },
    });
  }
  return out;
}
