import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/new', async () => {
  const page = await visit('/en/tools/new');
  expect(page.status).toBe(200);
});
