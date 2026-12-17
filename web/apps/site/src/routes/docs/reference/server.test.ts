import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/reference/server', async () => {
  const page = await visit('/en/docs/reference/server');
  expect(page.status).toBe(200);
});
