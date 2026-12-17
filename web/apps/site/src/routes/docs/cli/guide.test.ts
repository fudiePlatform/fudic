import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/guide', async () => {
  const page = await visit('/en/docs/cli/guide');
  expect(page.status).toBe(200);
});
