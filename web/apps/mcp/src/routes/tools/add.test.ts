import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/add', async () => {
  const page = await visit('/en/tools/add');
  expect(page.status).toBe(200);
});
