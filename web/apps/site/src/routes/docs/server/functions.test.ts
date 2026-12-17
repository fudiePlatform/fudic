import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/server/functions', async () => {
  const page = await visit('/en/docs/server/functions');
  expect(page.status).toBe(200);
});
