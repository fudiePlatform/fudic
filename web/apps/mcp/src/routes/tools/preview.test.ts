import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/preview', async () => {
  const page = await visit('/en/tools/preview');
  expect(page.status).toBe(200);
});
