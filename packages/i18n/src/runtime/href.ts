/**
 * `$href` — the language prefix of a link (SDD-58 §4.8).
 *
 * With two or more languages the first one is served at the root and every other under its
 * prefix: `<a href="/about">` stays `/about` on an English page and goes to `/es/about` on a
 * Spanish one. With `prefixFirst` (`prefixFirstLocale` in `fudic.json`) the first one carries its
 * prefix too, `/en/about`. The compiler applies the rule to a static `href` while it compiles, by
 * calling this same function, and wraps a dynamic one in a call to it — so both follow one rule,
 * written once.
 *
 * The prefix goes right after the base of the app the link goes to. The apps that go out together
 * to one origin are served each at its base, and each puts its languages after it: `/mcp/x` is
 * `/mcp/es/x`, and `/docs/x`, of the app at `/`, is `/es/docs/x`. `bases` are those apps' bases,
 * longest first; `['/']` for an app alone at the root. A language's home has no trailing slash,
 * `/es` and `/mcp/es`: the URL its page is served at.
 *
 * An absolute URL of `site`, the origin the app is published at, follows the same rule on its
 * path: `https://example.com/about` is `https://example.com/es/about`. That is how a `<meta>`
 * whose value is a URL of the app is written (`og:url`), and a link written that way too.
 *
 * A link that names a language after its base goes to that language: that is how a language
 * switcher is written. `/es/about` is left as it is, and `/en/about`, when `en` is served at the
 * root, is `/about`.
 *
 * Left as they are, besides:
 * - what does not start with `/`, or starts with `//` (another origin), unless it starts with
 *   `site`;
 * - what is under no base of `bases`: no app of the origin serves it;
 * - what has `_fudic/` after its base: the framework's own URLs;
 * - what has a file extension in its last segment (`/doc.pdf`).
 */

import { RUNTIME_DIR } from '@fudic/conventions';

/** `value` with the prefix of `locale` when the rule asks for one; anything else untouched. */
export function $href<T>(
  value: T,
  locale: string,
  locales: readonly string[],
  bases: readonly string[] = ['/'],
  site?: string,
  prefixFirst = false,
): T {
  if (typeof value !== 'string') return value;
  // `https://example.com/about` is its path's rule with the origin in front; the origin alone is `/`.
  if (site !== undefined && (value === site || value.startsWith(`${site}/`))) {
    return `${site}${$href(value.slice(site.length) || '/', locale, locales, bases, undefined, prefixFirst)}` as T;
  }
  if (!value.startsWith('/') || value.startsWith('//')) return value;
  const cut = value.search(/[?#]/u);
  const path = cut === -1 ? value : value.slice(0, cut);
  const tail = cut === -1 ? '' : value.slice(cut);
  // `/mcp` is the app at `/mcp/` as much as `/mcp/` is.
  const base = bases.find((b) => path.startsWith(b) || path === b.slice(0, -1));
  if (base === undefined) return value;
  const rest = path.slice(base.length);
  const first = rest.split('/')[0]!;
  const root = locales.length < 2 || prefixFirst ? undefined : locales[0];
  // The language served at the root, named: its URL is the one without a prefix.
  if (first === root) return `${base}${rest.slice(first.length + 1)}${tail}` as T;
  if (locales.includes(first) || first === RUNTIME_DIR) return value;
  if (rest.slice(rest.lastIndexOf('/') + 1).includes('.')) return value;
  // The root language's link is the path as it is; `/mcp` is the home of its app, `/mcp/`.
  if (locale === root) return `${base}${rest}${tail}` as T;
  // `/` becomes `/es`, `/about?x#y` becomes `/es/about?x#y`, `/mcp` becomes `/mcp/es`.
  return `${base}${locale}${rest === '' ? '' : `/${rest}`}${tail}` as T;
}
