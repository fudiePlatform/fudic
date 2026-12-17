import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/check', async () => {
  const page = await visit('/en/tools/check');
  expect(page.status).toBe(200);
});
