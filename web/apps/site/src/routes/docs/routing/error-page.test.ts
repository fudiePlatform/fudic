import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/routing/error-page', async () => {
  const page = await visit('/en/docs/routing/error-page');
  expect(page.status).toBe(200);
});
