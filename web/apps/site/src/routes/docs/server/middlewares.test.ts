import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/server/middlewares', async () => {
  const page = await visit('/en/docs/server/middlewares');
  expect(page.status).toBe(200);
});
