import { afterEach, expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import * as UiLang from './ui-lang.fud';
import fixture from './ui-lang.fixture.js';

afterEach(() => {
  for (const link of document.head.querySelectorAll('link[rel="alternate"]')) link.remove();
  history.replaceState(null, '', '/');
});

/** The `<link rel="alternate" hreflang>` Fudic writes in the head of every version of a page. */
function version(lang: string, href: string): void {
  const link = document.createElement('link');
  link.rel = 'alternate';
  link.hreflang = lang;
  link.href = href;
  document.head.append(link);
}

/** Where the link of `lang`, written between the tags of the switcher, goes. */
const hrefOf = (host: Element, lang: string): string | null =>
  host.querySelector(`a[hreflang="${lang}"]`)!.getAttribute('href');

test('without the versions of the page, each link goes to the home of its language', async () => {
  const t = await mount(UiLang, { props: fixture.base });
  expect(hrefOf(t.host, 'en')).toBe('/en/');
  expect(hrefOf(t.host, 'es')).toBe('/es/');
});

test('each link goes to the same page in its language, at the section being read', async () => {
  const t = await mount(UiLang, { props: fixture.base });
  await t.settled();
  version('en', 'https://fudic.dev/en/docs/i18n/urls');
  version('es', 'https://fudic.dev/es/docs/i18n/urls');
  history.replaceState(null, '', '/en/docs/i18n/urls#links');
  // Connected again, as on a page that has its versions in the head when the switcher arrives.
  const parent = t.host.parentNode!;
  t.host.remove();
  parent.append(t.host);
  await t.settled();
  expect(hrefOf(t.host, 'en')).toBe('/en/docs/i18n/urls#links');
  expect(hrefOf(t.host, 'es')).toBe('/es/docs/i18n/urls#links');
});
