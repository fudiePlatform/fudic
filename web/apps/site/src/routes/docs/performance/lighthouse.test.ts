import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/performance/lighthouse', async () => {
  const page = await visit('/en/docs/performance/lighthouse');
  expect(page.status).toBe(200);
});
