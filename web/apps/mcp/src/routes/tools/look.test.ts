import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/look', async () => {
  const page = await visit('/en/tools/look');
  expect(page.status).toBe(200);
});
