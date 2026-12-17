import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/history', async () => {
  const page = await visit('/en/docs/cli/history');
  expect(page.status).toBe(200);
});
