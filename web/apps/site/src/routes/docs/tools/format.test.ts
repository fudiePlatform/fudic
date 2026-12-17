import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/tools/format', async () => {
  const page = await visit('/en/docs/tools/format');
  expect(page.status).toBe(200);
});
