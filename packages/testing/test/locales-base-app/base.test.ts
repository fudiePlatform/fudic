import { expect, test } from 'vitest';
import { visit } from '../../src/index.js';

// An app with two locales served under a base its `vite.config.ts` names. Vitest serves every
// project at `/`, and a link to the app's own pages still takes its language after the base, as
// `fudic dev` and the build write it: `/sub/otra` is `/sub/en/otra`, not `/en/sub/otra`. In `es`,
// the first, served at the root, the link keeps its path.
test('a link to the app takes its language after the base the app is served at', async () => {
  const en = await visit('/en/inicio');
  expect(en.status).toBe(200);
  expect(en.getByRole('link', { name: 'Escrito' })).toHaveAttribute('href', '/sub/en/otra');
  expect(en.getByRole('link', { name: 'Calculado' })).toHaveAttribute('href', '/sub/en/otra');
  const es = await visit('/inicio');
  expect(es.getByRole('link', { name: 'Escrito' })).toHaveAttribute('href', '/sub/otra');
  expect(es.getByRole('link', { name: 'Calculado' })).toHaveAttribute('href', '/sub/otra');
});
