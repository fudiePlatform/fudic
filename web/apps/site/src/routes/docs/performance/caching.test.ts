import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/performance/caching', async () => {
  const page = await visit('/en/docs/performance/caching');
  expect(page.status).toBe(200);
});
