import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/routing', async () => {
  const page = await visit('/en/docs/routing');
  expect(page.status).toBe(200);
});
