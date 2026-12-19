import { describe, expect, it } from 'vitest';
import { $href } from '../src/runtime/index.js';

/** `en` is served at the root, `es` under its prefix. */
const LOCALES = ['en', 'es'] as const;
const href = (value: unknown): unknown => $href(value, 'es', LOCALES);

describe('$href (§4.8)', () => {
  it.each([
    ['/about', '/es/about'],
    ['/', '/es'],
    ['/about?x=1#y', '/es/about?x=1#y'],
    ['/?x=1', '/es?x=1'],
    ['/blog/a', '/es/blog/a'],
    ['/a.b/c?x.y', '/es/a.b/c?x.y'],
    ['/about#a.b', '/es/about#a.b'],
    ['/esx/about', '/es/esx/about'],
    ['/english', '/es/english'],
    ['/_fudicx', '/es/_fudicx'],
  ])('%s → %s', (value, expected) => {
    expect(href(value)).toBe(expected);
  });

  it.each([
    ['a relative link', 'about'],
    ['another origin', '//cdn/x'],
    ['an absolute URL', 'https://example.com/about'],
    ['a framework URL', '/_fudic/x'],
    ['a link already in the page language', '/es/about'],
    ['the bare language prefix', '/es'],
    ['the bare language prefix with a query', '/es?x=1'],
    ['a file', '/doc.pdf'],
    ['a nested file', '/files/report.v2.pdf?dl=1'],
    ['an empty string', ''],
    ['a fragment', '#top'],
  ])('leaves %s as it is', (_case, value) => {
    expect(href(value)).toBe(value);
  });

  it.each([
    ['/en/about', '/about'],
    ['/en', '/'],
    ['/en/', '/'],
    ['/en?x=1#y', '/?x=1#y'],
  ])('a link to the root language (a switcher) is its URL without a prefix: %s → %s', (value, expected) => {
    expect(href(value)).toBe(expected);
    expect($href(value, 'en', LOCALES)).toBe(expected);
  });

  it('on a page of the root language, a link keeps its path; a link to another language too', () => {
    for (const value of ['/about', '/', '/about?x=1#y', '/es/about', '/es', '/doc.pdf']) {
      expect($href(value, 'en', LOCALES)).toBe(value);
    }
  });

  it('leaves what is not a string untouched, by reference', () => {
    const url = new URL('https://example.com/about');

    expect(href(url)).toBe(url);
    expect(href(42)).toBe(42);
    expect(href(null)).toBeNull();
    expect(href(undefined)).toBeUndefined();
  });

  describe('with the bases of the apps of one origin (finding 157)', () => {
    const BASES = ['/tutorials/', '/mcp/', '/'];
    const at = (value: string, locale = 'es'): string => $href(value, locale, LOCALES, BASES);

    it.each([
      ['/docs/x', '/es/docs/x'],
      ['/', '/es'],
      ['/mcp/tools', '/mcp/es/tools'],
      ['/mcp/', '/mcp/es'],
      ['/mcp', '/mcp/es'],
      ['/mcp?x=1', '/mcp/es?x=1'],
      ['/tutorials/signals#a', '/tutorials/es/signals#a'],
      ['/mcpx/a', '/es/mcpx/a'],
      ['/mcp/en/tools', '/mcp/tools'],
      ['/mcp/en', '/mcp/'],
    ])('%s → %s', (value, expected) => {
      expect(at(value)).toBe(expected);
    });

    it('in the root language, the home of an app is its base: `/mcp` is `/mcp/`', () => {
      expect(at('/mcp', 'en')).toBe('/mcp/');
      expect(at('/mcp/', 'en')).toBe('/mcp/');
      expect(at('/mcp/tools', 'en')).toBe('/mcp/tools');
    });

    it.each([
      ['a link that already has a language after its base', '/mcp/es/tools'],
      ['the framework URLs of an app', '/mcp/_fudic/x'],
      ['a file of an app', '/tutorials/a.zip'],
    ])('leaves %s as it is', (_case, value) => {
      expect(at(value)).toBe(value);
    });

    it('leaves a link under no base of the origin as it is', () => {
      expect($href('/docs/x', 'es', LOCALES, ['/mcp/'])).toBe('/docs/x');
    });
  });

  describe('with the site, an absolute URL of it (finding 164)', () => {
    const SITE = 'https://example.com';

    it('takes the language on its path, as a path does', () => {
      expect($href(`${SITE}/about?x#y`, 'es', LOCALES, ['/'], SITE)).toBe(`${SITE}/es/about?x#y`);
      expect($href(SITE, 'es', LOCALES, ['/'], SITE)).toBe(`${SITE}/es`);
      expect($href(`${SITE}/mcp/tools`, 'es', LOCALES, ['/mcp/', '/'], SITE)).toBe(`${SITE}/mcp/es/tools`);
      expect($href(`${SITE}/about`, 'en', LOCALES, ['/'], SITE)).toBe(`${SITE}/about`);
    });

    it('leaves another origin, what only begins like the site, and a file as they are', () => {
      for (const value of ['https://other.org/about', `${SITE}.evil/about`, `${SITE}/a.png`, `${SITE}/es/about`]) {
        expect($href(value, 'es', LOCALES, ['/'], SITE)).toBe(value);
      }
      expect($href(`${SITE}/about`, 'es', LOCALES)).toBe(`${SITE}/about`);
    });
  });

  describe('with prefixFirst, every language has its prefix', () => {
    const first = (value: string, locale = 'en'): string => $href(value, locale, LOCALES, ['/'], undefined, true);

    it.each([
      ['/about', '/en/about'],
      ['/', '/en'],
      ['/en/about', '/en/about'],
      ['/es/about', '/es/about'],
    ])('%s → %s', (value, expected) => {
      expect(first(value)).toBe(expected);
    });

    it('takes it on an absolute URL of the site too', () => {
      const SITE = 'https://example.com';
      expect($href(SITE, 'en', LOCALES, ['/'], SITE, true)).toBe(`${SITE}/en`);
    });
  });

  it('uses the locales it is given', () => {
    expect($href('/fr/about', 'en', ['en', 'fr'])).toBe('/fr/about');
    expect($href('/fr/about', 'es', ['es'])).toBe('/es/fr/about');
  });
});
