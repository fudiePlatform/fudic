import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/write', async () => {
  const page = await visit('/en/tools/write');
  expect(page.status).toBe(200);
});
