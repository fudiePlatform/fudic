import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/reference', async () => {
  const page = await visit('/en/docs/reference');
  expect(page.status).toBe(200);
});
