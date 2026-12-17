import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/fix', async () => {
  const page = await visit('/en/tools/fix');
  expect(page.status).toBe(200);
});
