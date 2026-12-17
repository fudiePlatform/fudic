import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/phases', async () => {
  const page = await visit('/en/phases');
  expect(page.status).toBe(200);
});
