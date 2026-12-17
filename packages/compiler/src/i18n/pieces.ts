/**
 * The runtime pieces of `@fudic/i18n` a document calls without importing them.
 *
 * A language's version of a file calls `$href` for a dynamic link and `$message` for a plural,
 * and imports them in its `@code` (`localize.ts`). A snippet file has no `@code`: its bodies are
 * copied into the file that renders them, and the calls come with them. What that file then calls
 * and does not import is what the expansion brings, as it brings the components a snippet uses.
 */

import type { StructuredDocument } from '../document/index.js';
import { freeReferenceNodes } from '../emit/scope.js';
import type { OxcNode } from '../oxc/index.js';
import { child, children } from './ast.js';
import { batchOf } from './extract.js';

/** The pieces a language's version of the markup may call. */
const RUNTIME_PIECES: ReadonlySet<string> = new Set(['$href', '$message']);

/** The pieces the view of `document` reads and its `@code` does not import, sorted. */
export function missingPieces(source: string, document: StructuredDocument): readonly string[] {
  const js = batchOf(source, document);
  const imported = new Set<string>();
  for (const statement of js.code) {
    if (statement.type !== 'ImportDeclaration') continue;
    for (const specifier of children(statement, 'specifiers')) imported.add(String(child(specifier, 'local')!['name']));
  }
  const called = new Set<string>();
  for (const root of js.view) {
    for (const node of freeReferenceNodes([root])) {
      const name = String((node as OxcNode)['name']);
      if (RUNTIME_PIECES.has(name) && !imported.has(name)) called.add(name);
    }
  }
  return [...called].sort();
}
