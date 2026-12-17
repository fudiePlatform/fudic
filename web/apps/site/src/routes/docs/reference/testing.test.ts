import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/reference/testing', async () => {
  const page = await visit('/en/docs/reference/testing');
  expect(page.status).toBe(200);
});
