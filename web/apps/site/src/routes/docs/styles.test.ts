import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/styles', async () => {
  const page = await visit('/en/docs/styles');
  expect(page.status).toBe(200);
});
