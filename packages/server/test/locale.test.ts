/** The language of a URL as the server answers it (SDD-58 §4.5). */

import { describe, expect, it } from 'vitest';
import { errorLocaleOf, localeOfPath, localeRedirect, negotiate, prefixPattern, rootLocale, withoutLocalePrefix } from '../src/index.js';

/** `es` is served at the root, `en` under its prefix; with `prefixFirst`, both under theirs. */
const TWO = ['es', 'en'] as const;

describe('rootLocale', () => {
  it('the first of two or more, unless it carries its prefix; none with one or none', () => {
    expect(rootLocale(TWO)).toBe('es');
    expect(rootLocale(TWO, true)).toBeUndefined();
    expect(rootLocale(['es'])).toBeUndefined();
    expect(rootLocale(undefined)).toBeUndefined();
  });
});

describe('prefixPattern', () => {
  it('prefixes every locale but the root one, `/` included; leaves it with one', () => {
    expect(prefixPattern('/about', 'en', TWO)).toBe('/en/about');
    expect(prefixPattern('/', 'en', TWO)).toBe('/en');
    expect(prefixPattern('/about', 'es', TWO)).toBe('/about');
    expect(prefixPattern('/', 'es', TWO)).toBe('/');
    expect(prefixPattern('/about', 'es', ['es'])).toBe('/about');
  });

  it('with prefixFirst, the first one too', () => {
    expect(prefixPattern('/about', 'es', TWO, true)).toBe('/es/about');
    expect(prefixPattern('/', 'es', TWO, true)).toBe('/es');
  });
});

describe('localeOfPath', () => {
  it('the prefix, else the root one; the only one with one, none without', () => {
    expect(localeOfPath('/en/about', TWO)).toBe('en');
    expect(localeOfPath('/about', TWO)).toBe('es');
    expect(localeOfPath('/fr/about', TWO)).toBe('es');
    // The root locale has no prefix: its name opens a path like any other word.
    expect(localeOfPath('/es/about', TWO)).toBe('es');
    expect(localeOfPath('/about', ['es'])).toBe('es');
    expect(localeOfPath('/about', [])).toBeUndefined();
    expect(localeOfPath('/about', undefined)).toBeUndefined();
  });

  it('with prefixFirst, none for a URL without a prefix', () => {
    expect(localeOfPath('/es/about', TWO, true)).toBe('es');
    expect(localeOfPath('/about', TWO, true)).toBeUndefined();
  });
});

describe('errorLocaleOf / withoutLocalePrefix', () => {
  it('the URL’s prefix, else the page it comes from, else the root one', () => {
    expect(errorLocaleOf('/en/_fudic/error/404', '/x', TWO)).toBe('en');
    expect(errorLocaleOf('/_fudic/error/404', '/en/x', TWO)).toBe('en');
    expect(errorLocaleOf('/_fudic/error/404', '/x', TWO)).toBe('es');
    expect(errorLocaleOf('/_fudic/error/404', undefined, TWO)).toBe('es');
    expect(errorLocaleOf('/_fudic/error/404', undefined, ['es'])).toBe('es');
    expect(errorLocaleOf('/_fudic/error/404', undefined, undefined)).toBeUndefined();
  });

  it('with prefixFirst, none without a prefix to read', () => {
    expect(errorLocaleOf('/_fudic/error/404', '/es/x', TWO, true)).toBe('es');
    expect(errorLocaleOf('/_fudic/error/404', undefined, TWO, true)).toBeUndefined();
  });

  it('takes the prefix off, and leaves `/` for a bare one', () => {
    expect(withoutLocalePrefix('/en/_fudic/error/404', TWO)).toBe('/_fudic/error/404');
    expect(withoutLocalePrefix('/en', TWO)).toBe('/');
    expect(withoutLocalePrefix('/about', TWO)).toBe('/about');
    expect(withoutLocalePrefix('/es/about', TWO)).toBe('/es/about');
    expect(withoutLocalePrefix('/es/about', TWO, true)).toBe('/about');
    expect(withoutLocalePrefix('/en/about', ['en'])).toBe('/en/about');
    expect(withoutLocalePrefix('/en/about', undefined)).toBe('/en/about');
  });
});

describe('negotiate', () => {
  it('the same tag first, by quality; then the same base language', () => {
    expect(negotiate('es;q=0.5, en;q=0.9', TWO)).toBe('en');
    expect(negotiate('en-GB', ['es', 'en-US'])).toBe('en-US');
    expect(negotiate('EN', TWO)).toBe('en');
  });

  it('in the order written when the quality ties, never what q=0 refuses, a parameter that is not q ignored', () => {
    expect(negotiate('en, es', TWO)).toBe('en');
    expect(negotiate('en;q=0, es', TWO)).toBe('es');
    expect(negotiate('en;level=1;q=0.4, es;q=0.3', TWO)).toBe('en');
  });

  it('the first locale when nothing fits, or there is no header', () => {
    expect(negotiate('fr, ,de', TWO)).toBe('es');
    expect(negotiate(undefined, TWO)).toBe('es');
  });
});

describe('localeRedirect', () => {
  const isPage = (path: string): boolean => path === '/es/about';

  it('with prefixFirst, `/` and a page asked without its prefix go to it in the language that fits', () => {
    expect(localeRedirect('/', 'en', TWO, isPage, true)).toBe('en');
    expect(localeRedirect('/about', 'en', TWO, isPage, true)).toBe('en/about');
  });

  it('a prefixed URL, a file, the framework’s own, Vite’s and a URL that is no page are left alone', () => {
    expect(localeRedirect('/en/about', 'en', TWO, isPage, true)).toBe(false);
    expect(localeRedirect('/about.css', 'en', TWO, () => true, true)).toBe(false);
    expect(localeRedirect('/_fudic/data/about', 'en', TWO, () => true, true)).toBe(false);
    expect(localeRedirect('/@vite/client', 'en', TWO, () => true, true)).toBe(false);
    expect(localeRedirect('/nope', 'en', TWO, isPage, true)).toBe(false);
  });

  it('with the first locale at the root, a URL without a prefix is its page: no redirect', () => {
    expect(localeRedirect('/', 'en', TWO, isPage)).toBe(false);
    expect(localeRedirect('/about', 'en', TWO, () => true)).toBe(false);
  });

  it('with fewer than two locales there is no prefix to send anyone to', () => {
    expect(localeRedirect('/', 'en', ['es'], isPage, true)).toBe(false);
    expect(localeRedirect('/', 'en', undefined, isPage, true)).toBe(false);
  });
});
