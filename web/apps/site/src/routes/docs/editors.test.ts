import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/editors', async () => {
  const page = await visit('/en/docs/editors');
  expect(page.status).toBe(200);
});
