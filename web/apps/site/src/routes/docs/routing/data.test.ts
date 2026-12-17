import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/routing/data', async () => {
  const page = await visit('/en/docs/routing/data');
  expect(page.status).toBe(200);
});
