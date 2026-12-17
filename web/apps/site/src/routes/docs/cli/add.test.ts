import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/add', async () => {
  const page = await visit('/en/docs/cli/add');
  expect(page.status).toBe(200);
});
