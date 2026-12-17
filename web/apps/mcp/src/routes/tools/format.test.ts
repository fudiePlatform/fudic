import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/format', async () => {
  const page = await visit('/en/tools/format');
  expect(page.status).toBe(200);
});
