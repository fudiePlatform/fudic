import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/styles/delivery', async () => {
  const page = await visit('/en/docs/styles/delivery');
  expect(page.status).toBe(200);
});
