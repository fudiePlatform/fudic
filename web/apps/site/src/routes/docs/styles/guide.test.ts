import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/styles/guide', async () => {
  const page = await visit('/en/docs/styles/guide');
  expect(page.status).toBe(200);
});
