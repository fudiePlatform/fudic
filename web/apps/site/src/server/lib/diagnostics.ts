/**
 * One diagnostic, from its `FUDnnnn.md` in `@fudic/diagnostics`: the same text the editor's
 * "Explain" action and the MCP read. Imported, so it goes into the build: the server reads nothing
 * from a disk while it serves, and a Worker has none.
 */

import { explain } from '@fudic/diagnostics/explain';
import { EXPLANATIONS } from '@fudic/diagnostics/explanations';

/** Where every code has its page. */
export const BASE = '/docs/reference/diagnostics';

/** `FUD0010`, `fud10` or `10` all name FUD0010. Anything else names no code. */
export function normalize(raw: string): string | undefined {
  const m = /^\s*(?:fud)?\s*(\d{1,4})\s*$/iu.exec(raw);
  return m === null ? undefined : `FUD${m[1]!.padStart(4, '0')}`;
}

/** A run of an explanation: plain text, or text written as code between backticks. */
export interface Part {
  at: number;
  text: string;
  code: boolean;
}

/** Splits an explanation on its backticks: odd runs are code. */
export function parts(text: string): Part[] {
  return text
    .split('`')
    .map((run, i) => ({ at: i, text: run, code: i % 2 === 1 }))
    .filter((p) => p.text !== '');
}

/** A code's explanation, ready for the page; undefined when there is no such code. */
export function lookup(code: string) {
  const found = explain(code, EXPLANATIONS);
  if (found === undefined) return undefined;
  return {
    code: found.code,
    title: parts(found.title),
    severity: found.severity,
    why: parts(found.why),
    fix: parts(found.fix ?? ''),
    replaced: parts(found.replacedBy ?? ''),
  };
}
