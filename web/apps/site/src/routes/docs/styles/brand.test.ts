import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/styles/brand', async () => {
  const page = await visit('/en/docs/styles/brand');
  expect(page.status).toBe(200);
});
