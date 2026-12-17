import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/server/running', async () => {
  const page = await visit('/en/docs/server/running');
  expect(page.status).toBe(200);
});
