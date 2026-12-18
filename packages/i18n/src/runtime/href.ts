/**
 * `$href` — the language prefix of a link (SDD-58 §4.8).
 *
 * With two or more languages, `<a href="/about">` on an `/en/…` page goes to `/en/about`. The
 * compiler applies the rule to a static `href` while it compiles, by calling this same
 * function, and wraps a dynamic one in a call to it — so both follow one rule, written once.
 *
 * The prefix goes right after the base of the app the link goes to. The apps that go out together
 * to one origin are served each at its base, and each puts its languages after it: `/mcp/x` is
 * `/mcp/en/x`, and `/docs/x`, of the app at `/`, is `/en/docs/x`. `bases` are those apps' bases,
 * longest first; `['/']` for an app alone at the root.
 *
 * An absolute URL of `site`, the origin the app is published at, follows the same rule on its
 * path: `https://example.com/about` is `https://example.com/en/about`. That is how a `<meta>`
 * whose value is a URL of the app is written (`og:url`), and a link written that way too.
 *
 * Left as they are:
 * - what does not start with `/`, or starts with `//` (another origin), unless it starts with
 *   `site`;
 * - what is under no base of `bases`: no app of the origin serves it;
 * - what already has a configured language after its base: that is how a language switcher is
 *   written;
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
): T {
  if (typeof value !== 'string') return value;
  // `https://example.com/about` is its path's rule with the origin in front; the origin alone is `/`.
  if (site !== undefined && (value === site || value.startsWith(`${site}/`))) {
    return `${site}${$href(value.slice(site.length) || '/', locale, locales, bases)}` as T;
  }
  if (!value.startsWith('/') || value.startsWith('//')) return value;
  const cut = value.search(/[?#]/u);
  const path = cut === -1 ? value : value.slice(0, cut);
  // `/mcp` is the app at `/mcp/` as much as `/mcp/` is.
  const base = bases.find((b) => path.startsWith(b) || path === b.slice(0, -1));
  if (base === undefined) return value;
  const rest = path.slice(base.length);
  const first = rest.split('/')[0]!;
  if (locales.includes(first) || first === RUNTIME_DIR) return value;
  if (rest.slice(rest.lastIndexOf('/') + 1).includes('.')) return value;
  // `/` becomes `/en/`, `/about?x#y` becomes `/en/about?x#y`, `/mcp` becomes `/mcp/en/`.
  return `${base}${locale}/${rest}${cut === -1 ? '' : value.slice(cut)}` as T;
}
