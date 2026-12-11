/**
 * The early hints of a route (SDD-70 §3.10): what the page needs before its body, written into
 * the route manifest as `Link` values ready to send — as a `103 Early Hints` while `load` runs,
 * and on the final response.
 *
 * The manifest and not the render is where they live, because the backend is not always Node:
 * any server that reads `fudic-routes.json` sends the same hints without running a line of this
 * framework.
 */

import type { EarlyHint } from '@fudic/compiler';

/**
 * One hint as the value of a `Link` header: `</x.css>; rel=preload; as=style`, or a font
 * with its `type` and `crossorigin` (SDD-89 §3.4).
 */
export function linkValue(hint: EarlyHint): string {
  const as = hint.as === undefined ? '' : `; as=${hint.as}`;
  // A font preload carries its type and its CORS mode, or the browser fetches the font twice.
  const type = hint.type === undefined ? '' : `; type="${hint.type}"`;
  const cors = hint.crossorigin === undefined ? '' : hint.crossorigin === '' || hint.crossorigin === 'anonymous' ? '; crossorigin' : `; crossorigin="${hint.crossorigin}"`;
  return `<${hint.href}>; rel=${hint.rel}${as}${type}${cors}`;
}

/**
 * The hints of one route, in the order the browser should ask: the sheets its head links (the
 * emit's), then the modules it loads at start — the entries and what they import statically, in
 * depth (the build's). An empty URL is an entry this page does not load, and it is skipped; a URL
 * named twice is hinted once.
 */
export function routeHints(
  sheets: readonly EarlyHint[],
  modules: readonly string[],
  /** What the head preloads at low priority, after the rest and saying so: the same list as the page. */
  low: readonly string[] = [],
): readonly string[] {
  const all = [
    ...sheets,
    ...modules.filter((href) => href !== '').map((href): EarlyHint => ({ href, rel: 'modulepreload' })),
  ].map(linkValue);
  const named = new Set(all);
  const later = low
    .map((href) => linkValue({ href, rel: 'modulepreload' }))
    .filter((value) => !named.has(value))
    .map((value) => `${value}; fetchpriority=low`);
  return [...new Set([...all, ...later])];
}
