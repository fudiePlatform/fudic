import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/testing/pages-and-flows', async () => {
  const page = await visit('/en/docs/testing/pages-and-flows');
  expect(page.status).toBe(200);
});
