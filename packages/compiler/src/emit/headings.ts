/**
 * Headings belong to the page (finding 59): a Fudic rule, not the browser's. A heading in a
 * component's shadow root is the component's, repeated by every instance and unseen by whatever
 * reads the HTML without Declarative Shadow DOM, so the component leaves the page a slot and the
 * page writes the heading in the light DOM.
 *
 * Over the root template only, and not over markup a `@render` pulled in, for the same reason as
 * `FUD1440`: the editor, which does not expand snippets, has to say the same thing.
 */

import { FUD1445 } from '@fudic/diagnostics';
import type { OffsetMap } from '../expand/index.js';
import type { ElementNode } from '../html/index.js';
import type { Diagnostic } from '../types/index.js';
import { walkElements } from './level.js';

const HEADING = /^h[1-6]$/u;

/** Whether `tag` is one of `h1`–`h6`. */
export function isHeading(tag: string): boolean {
  return HEADING.test(tag.toLowerCase());
}

/** `FUD1445` over the tag name of every heading in `template`. */
export function headingDiagnostics(template: ElementNode | undefined, expansion?: OffsetMap): readonly Diagnostic[] {
  if (template === undefined) return [];
  const out: Diagnostic[] = [];
  walkElements(template.children, (el) => {
    const start = el.openSpan.start + 1;
    if (!isHeading(el.name) || expansion?.fromSnippet(start) === true) return;
    out.push(FUD1445({ span: { start, end: start + el.name.length }, tag: el.name }));
  });
  return out;
}
