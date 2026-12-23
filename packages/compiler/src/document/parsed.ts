/**
 * One `.fud` text, parsed and structured — once per text.
 *
 * The HTML/`@` parse and the structural pass depend on the text alone, and several passes ask
 * for the same text: the portable lowering parses a file to find what it rewrites, the graph
 * parses it again to read it, and a dev server discovers every route on every request. In a
 * project of many pages that was most of the time a page took to render (finding 172).
 */

import { atConstructs } from '../constructs.js';
import { parseDocument } from '../html/index.js';
import { ok, withDiagnostics, type ParseResult } from '../types/index.js';
import type { StructuredDocument } from './nodes.js';
import { structureDocument } from './structure.js';

/**
 * `source`, parsed with every `@` construct and structured, with what both passes had to say.
 * The same object for the same text: the document is immutable.
 */
export function parseStructured(source: string): ParseResult<StructuredDocument> {
  const kept = parsed.get(source);
  if (kept !== undefined) {
    // Moved to the end: the oldest text is the first to go.
    parsed.delete(source);
    parsed.set(source, kept);
    return kept;
  }
  const html = parseDocument(source, { atConstructs });
  const structured = structureDocument(source, html.value);
  const diagnostics = [...html.diagnostics, ...structured.diagnostics];
  const result = diagnostics.length === 0 ? ok(structured.value) : withDiagnostics(structured.value, diagnostics);
  parsed.set(source, result);
  if (parsed.size > KEPT) parsed.delete(parsed.keys().next().value!);
  return result;
}

/** The last parses, by text; bounded, so a long session of edits does not keep every version. */
const parsed = new Map<string, ParseResult<StructuredDocument>>();
const KEPT = 2000;
