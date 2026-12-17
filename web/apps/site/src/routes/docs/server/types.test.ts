import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/server/types', async () => {
  const page = await visit('/en/docs/server/types');
  expect(page.status).toBe(200);
});
