import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/service-worker', async () => {
  const page = await visit('/en/docs/service-worker');
  expect(page.status).toBe(200);
});
