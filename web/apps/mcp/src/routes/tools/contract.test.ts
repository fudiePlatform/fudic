import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/contract', async () => {
  const page = await visit('/en/tools/contract');
  expect(page.status).toBe(200);
});
