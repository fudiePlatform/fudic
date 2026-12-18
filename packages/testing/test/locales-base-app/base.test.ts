import { expect, test } from 'vitest';
import { visit } from '../../src/index.js';

// An app with two locales served under a base its `vite.config.ts` names. Vitest serves every
// project at `/`, and a link to the app's own pages still takes its language after the base, as
// `fudic dev` and the build write it: `/sub/otra` is `/sub/es/otra`, not `/es/sub/otra`.
test('a link to the app takes its language after the base the app is served at', async () => {
  const page = await visit('/es/inicio');
  expect(page.status).toBe(200);
  expect(page.getByRole('link', { name: 'Escrito' })).toHaveAttribute('href', '/sub/es/otra');
  expect(page.getByRole('link', { name: 'Calculado' })).toHaveAttribute('href', '/sub/es/otra');
});
