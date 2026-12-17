import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/terms', async () => {
  const page = await visit('/en/docs/terms');
  expect(page.status).toBe(200);
});
