import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/render', async () => {
  const page = await visit('/en/tools/render');
  expect(page.status).toBe(200);
});
