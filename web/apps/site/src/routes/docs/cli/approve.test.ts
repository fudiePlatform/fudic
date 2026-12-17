import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/approve', async () => {
  const page = await visit('/en/docs/cli/approve');
  expect(page.status).toBe(200);
});
