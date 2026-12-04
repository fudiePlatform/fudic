/**
 * Headings belong to the page (finding 59). A heading in a component's shadow root keeps its
 * level wherever the component goes, so the page's h1-h2-h3 hierarchy breaks as soon as it is
 * used at another depth; the component leaves the page a slot and the page writes the heading at
 * the level it needs.
 *
 * Over the root template and the `@snippet`s the component's own file declares, which paint its
 * shadow root; not over markup a `@render` pulled in from another file, for the same reason as
 * `FUD1440`: the editor, which does not expand snippets, has to say the same thing. The editor
 * holds the declarations; the build holds their copies, which the table sends back to them.
 */

import { FUD1445 } from '@fudic/diagnostics';
import type { OffsetMap } from '../expand/index.js';
import type { ElementNode } from '../html/index.js';
import type { SnippetDeclNode } from '../snippet/index.js';
import type { Diagnostic } from '../types/index.js';
import { walkElements } from './level.js';

const HEADING = /^h[1-6]$/u;

/** Whether `tag` is one of `h1`–`h6`. */
export function isHeading(tag: string): boolean {
  return HEADING.test(tag.toLowerCase());
}

/** A template whose snippets were expanded: its table, and the file it was compiled from. */
export interface Expansion {
  readonly map: OffsetMap;
  readonly entry: string;
}

/**
 * `FUD1445` over the tag name of every heading in `template` and in the bodies of `snippets`, the
 * component's own `@snippet` declarations. With `expansion`, a heading a `@render` pulled in counts
 * when it was copied from `entry`, once for each heading it was copied from.
 */
export function headingDiagnostics(
  template: ElementNode | undefined,
  snippets: readonly SnippetDeclNode[],
  expansion?: Expansion,
): readonly Diagnostic[] {
  if (template === undefined) return [];
  const out: Diagnostic[] = [];
  const copied = new Set<number>();
  const visit = (el: ElementNode): void => {
    const start = el.openSpan.start + 1;
    if (!isHeading(el.name)) return;
    if (expansion?.map.fromSnippet(start) === true) {
      const origin = expansion.map.origin(start)!;
      if (origin.file !== expansion.entry || copied.has(origin.offset)) return;
      copied.add(origin.offset);
    }
    out.push(FUD1445({ span: { start, end: start + el.name.length }, tag: el.name }));
  };
  walkElements(template.children, visit);
  for (const snippet of snippets) walkElements(snippet.children, visit);
  return out;
}
