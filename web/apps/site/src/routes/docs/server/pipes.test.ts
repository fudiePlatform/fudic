import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/server/pipes', async () => {
  const page = await visit('/en/docs/server/pipes');
  expect(page.status).toBe(200);
});
