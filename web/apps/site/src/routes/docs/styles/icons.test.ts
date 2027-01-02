import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /docs/styles/icons', async () => {
  const page = await visit('/docs/styles/icons');
  expect(page.status).toBe(200);
  // Its icon comes from the sprite the page asks for.
  expect(page.query('head link[data-fud-icons]')).toHaveAttribute('href', expect.stringMatching(/\/icons-[\w-]+\.svg$/u));
});
