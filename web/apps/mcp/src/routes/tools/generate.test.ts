import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/generate', async () => {
  const page = await visit('/en/tools/generate');
  expect(page.status).toBe(200);
});
