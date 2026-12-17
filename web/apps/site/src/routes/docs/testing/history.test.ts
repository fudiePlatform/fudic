import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/testing/history', async () => {
  const page = await visit('/en/docs/testing/history');
  expect(page.status).toBe(200);
});
