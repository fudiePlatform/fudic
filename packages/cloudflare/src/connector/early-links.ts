/**
 * The `Link` of an app's pages on Cloudflare, in two groups. First what a page cannot be drawn or
 * started without, as `preload`: Cloudflare makes its `103` from the `Link`, and takes only what is
 * `rel=preload`. Then the rest of the modules, as `modulepreload`, which come with the response.
 *
 * Of the modules, those all the pages have. One of a page alone would take a rule of `_headers` for that
 * page, and there are 100 for all; its `<head>` names it anyway.
 */

import type { BuiltApp } from '@fudic/deploy';

const isModule = (hint: string): boolean => /;\s*rel=modulepreload\b/u.test(hint);
const isLater = (hint: string): boolean => /;\s*fetchpriority=low\b/u.test(hint);

/** `</a.js>; rel=modulepreload` as a `preload` the browser gives to the module: they are asked for with CORS. */
const asPreload = (hint: string): string => `${hint.slice(0, hint.indexOf('>') + 1)}; rel=preload; as=script; crossorigin`;

export function withEarlyLinks(app: BuiltApp): BuiltApp {
  const withModules = app.links.filter((hints) => hints.some(isModule));
  const shared = (withModules[0] ?? []).filter((hint) => isModule(hint) && withModules.every((hints) => hints.includes(hint)));
  const modules = [...shared.filter((hint) => !isLater(hint)).map(asPreload), ...shared.filter(isLater)];
  const links = app.links.map((hints) => [...hints.filter((hint) => !isModule(hint)), ...(withModules.includes(hints) ? modules : [])]);
  return { ...app, links };
}
