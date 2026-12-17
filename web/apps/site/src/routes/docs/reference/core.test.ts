import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/reference/core', async () => {
  const page = await visit('/en/docs/reference/core');
  expect(page.status).toBe(200);
});
