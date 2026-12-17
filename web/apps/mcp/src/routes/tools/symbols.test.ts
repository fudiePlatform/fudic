import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/symbols', async () => {
  const page = await visit('/en/tools/symbols');
  expect(page.status).toBe(200);
});
