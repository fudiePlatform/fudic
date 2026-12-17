import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/read', async () => {
  const page = await visit('/en/tools/read');
  expect(page.status).toBe(200);
});
