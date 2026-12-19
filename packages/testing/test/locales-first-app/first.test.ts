import { expect, test } from 'vitest';
import { visit } from '../../src/index.js';

// An app with two locales and `prefixFirstLocale`: every locale carries its prefix, and a page
// asked without one is sent to the first, as the dev server does with no `Accept-Language`.
test('a page asked without its prefix redirects to the first locale, as the dev server does (finding 88)', async () => {
  await expect(visit('/contador')).rejects.toThrow("visit('/contador'): redirected with 302 to /es/contador — visit that URL instead");
  expect((await visit('/es/contador')).status).toBe(200);
  // The home of a language without a trailing slash: the URL its page is served at (finding 171).
  await expect(visit('/')).rejects.toThrow("visit('/'): redirected with 302 to /es — visit that URL instead");
  expect((await visit('/es')).status).toBe(200);
  // What is no page in any locale, with its prefix or without, is a 404.
  expect((await visit('/nada')).status).toBe(404);
  expect((await visit('/en/nada')).status).toBe(404);
});
