/**
 * The language of a URL, as the server answers it (SDD-58 §4.5): the prefix a page carries, the
 * redirect of one asked without it, and the locale its error page is painted in.
 *
 * With two or more locales the first one is served at the root, without a prefix (`/about`), and
 * every other one under its own (`/es/about`). `prefixFirst` — `prefixFirstLocale` in `fudic.json`
 * — gives the first one its prefix too (`/en/about`), and then a URL without one is no page: it is
 * sent to the language that fits the browser.
 */

/**
 * The locale served without a prefix: the first one, unless `prefixFirst` gives it its own or the
 * app has fewer than two (then nothing carries a prefix, and nothing needs telling apart).
 */
export function rootLocale(locales: readonly string[] | undefined, prefixFirst = false): string | undefined {
  return locales === undefined || locales.length < 2 || prefixFirst ? undefined : locales[0];
}

/**
 * `/about` in `es` with two or more locales: `/es/about`; `/` is `/es`. The root locale's is the
 * pattern as it is, and so is every one with one locale.
 */
export function prefixPattern(pattern: string, locale: string, locales: readonly string[], prefixFirst = false): string {
  if (locales.length < 2 || locale === rootLocale(locales, prefixFirst)) return pattern;
  return pattern === '/' ? `/${locale}` : `/${locale}${pattern}`;
}

/**
 * The locale whose prefix opens `pathname` (`/es/about` → `es`), or none. The root locale has no
 * prefix: `/en/about` names no locale when `en` is served at the root.
 */
function prefixOf(pathname: string, locales: readonly string[], prefixFirst: boolean): string | undefined {
  if (locales.length < 2) return undefined;
  const first = pathname.split('/')[1];
  const root = rootLocale(locales, prefixFirst);
  return locales.find((l) => l === first && l !== root);
}

/**
 * The locale a URL is in: the one its prefix names (`/es/about` → `es`), the root locale for a URL
 * without one, and the only one with one locale. None for an app without `locales`, or a URL
 * without a prefix when every locale carries one.
 */
export function localeOfPath(pathname: string, locales: readonly string[] | undefined, prefixFirst = false): string | undefined {
  if (locales === undefined || locales.length < 2) return locales?.[0];
  return prefixOf(pathname, locales, prefixFirst) ?? rootLocale(locales, prefixFirst);
}

/**
 * The locale `_error.fud` is asked in at `pathname` (§4.5): its prefix's
 * (`/es/_fudic/error/404`), else that of the page the browser comes from — `errorPages` sends a
 * failed call to `/_fudic/error/404`, which has none — else the root locale. `refererPath` is that
 * page's path, base already stripped.
 */
export function errorLocaleOf(
  pathname: string,
  refererPath: string | undefined,
  locales: readonly string[] | undefined,
  prefixFirst = false,
): string | undefined {
  if (locales === undefined || locales.length < 2) return locales?.[0];
  return (
    prefixOf(pathname, locales, prefixFirst) ??
    (refererPath === undefined ? undefined : prefixOf(refererPath, locales, prefixFirst)) ??
    rootLocale(locales, prefixFirst)
  );
}

/** `pathname` without the locale prefix it opens with: `/es/_fudic/error/404` → `/_fudic/error/404`. */
export function withoutLocalePrefix(pathname: string, locales: readonly string[] | undefined, prefixFirst = false): string {
  const locale = locales === undefined ? undefined : prefixOf(pathname, locales, prefixFirst);
  return locale === undefined ? pathname : pathname.slice(locale.length + 1) || '/';
}

/**
 * The locale of the `Accept-Language` header that best fits `locales` (§4.5): the same tag,
 * else the same base language, else the first of the list.
 */
export function negotiate(header: string | undefined, locales: readonly string[]): string {
  const wanted = (header ?? '')
    .split(',')
    .map((part, i) => {
      const [tag, ...params] = part.trim().split(';') as [string, ...string[]];
      const q = params.map((p) => /^\s*q=([\d.]+)/u.exec(p)?.[1]).find((v) => v !== undefined);
      return { tag: tag.trim().toLowerCase(), q: q === undefined ? 1 : Number(q), i };
    })
    .filter((w) => w.tag !== '' && w.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i);
  const lower = locales.map((l) => l.toLowerCase());
  for (const w of wanted) {
    const exact = lower.indexOf(w.tag);
    if (exact !== -1) return locales[exact]!;
    const base = w.tag.split('-')[0]!;
    const same = lower.findIndex((l) => l.split('-')[0] === base);
    if (same !== -1) return locales[same]!;
  }
  return locales[0]!;
}

/**
 * Where a request with no locale prefix is sent (§4.5), relative to `base`, when every locale
 * carries one (`prefixFirst`): `/` and every page of the app asked without its prefix go to the
 * same page in the language that fits `Accept-Language`, `/` to `es` and `/about` to `es/about`.
 * That URL is the page's `x-default`. `false` for everything else — a URL with a prefix decides by
 * itself, a file or the framework's own URLs are not pages, and with the first locale at the root
 * a URL without a prefix is already a page.
 */
export function localeRedirect(
  pathname: string,
  acceptLanguage: string | undefined,
  locales: readonly string[] | undefined,
  isPage: (pathname: string) => boolean,
  prefixFirst = false,
): string | false {
  if (!prefixFirst || locales === undefined || locales.length < 2 || prefixOf(pathname, locales, true) !== undefined) return false;
  if (pathname !== '/') {
    if (pathname.startsWith('/_fudic/') || pathname.startsWith('/@') || /\.[^/]*$/u.test(pathname)) return false;
    if (!isPage(`/${locales[0]!}${pathname}`)) return false;
  }
  const locale = negotiate(acceptLanguage, locales);
  return pathname === '/' ? locale : `${locale}${pathname}`;
}
