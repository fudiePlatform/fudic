/**
 * Whether anybody sends what a `bus:` listens to (finding 66).
 *
 * `emit` only works in the `@code` of a `.fud`, so the names an app sends are the literal first
 * arguments of the `emit` calls of its `.fud` and its libraries'. A host that indexes them all
 * asks `emittedBusNames` of each and hands the union to `unheardBusDiagnostics`. A call whose
 * name is not a literal could send anything, and then nothing is called unheard: the warning
 * only comes when it is certain.
 */

import { FUD0295 } from '@fudic/diagnostics';
import { classifyAttribute } from '../binding/index.js';
import type { StructuredDocument } from '../document/index.js';
import { documentRoots, walk } from '../semantic/index.js';
import type { Diagnostic } from '../types/index.js';
import { codeOfDocument } from './oxc-code.js';

const BUS_PREFIX = 'bus:'.length;

/** The names a document emits, in source order; `null` when one of them cannot be read. */
export function emittedBusNames(source: string, document: StructuredDocument): readonly string[] | null {
  if (document.type !== 'component-document' && document.type !== 'route-document' && document.type !== 'layout-document') {
    return [];
  }
  const names: string[] = [];
  for (const call of codeOfDocument(source, document).emitCalls) {
    if (call.name === undefined) return null;
    if (!names.includes(call.name)) names.push(call.name);
  }
  return names;
}

/** `FUD0295` over the name of every `bus:name` that `emitted` does not hold. */
export function unheardBusDiagnostics(
  source: string,
  document: StructuredDocument,
  emitted: ReadonlySet<string>,
): readonly Diagnostic[] {
  const out: Diagnostic[] = [];
  walk(documentRoots(document), {
    element(el) {
      for (const attr of el.attributes) {
        const b = classifyAttribute(attr, source).value;
        // `bus:(EXPR)` names its event at runtime: nothing to compare.
        if (b.type !== 'bus' || typeof b.eventName !== 'string' || emitted.has(b.eventName)) continue;
        const start = attr.span.start + BUS_PREFIX;
        const near = closestName(b.eventName, emitted);
        out.push(
          FUD0295({
            span: { start, end: start + b.eventName.length },
            name: b.eventName,
            ...(near === undefined ? {} : { closest: near }),
          }),
        );
      }
    },
  });
  return out;
}

/** The name of `names` closest to `name`, within two edits and a third of its length. */
export function closestName(name: string, names: Iterable<string>): string | undefined {
  const limit = Math.min(2, name.length / 3);
  let best: { readonly text: string; readonly cost: number } | undefined;
  for (const text of [...names].sort()) {
    const cost = distance(name, text);
    if (cost <= limit && (best === undefined || cost < best.cost)) best = { text, cost };
  }
  return best?.text;
}

/** Levenshtein distance. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length]!;
}
