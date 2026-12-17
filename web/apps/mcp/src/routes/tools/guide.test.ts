import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/guide', async () => {
  const page = await visit('/en/tools/guide');
  expect(page.status).toBe(200);
});
