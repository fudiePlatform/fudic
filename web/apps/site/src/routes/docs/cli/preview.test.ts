import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/preview', async () => {
  const page = await visit('/en/docs/cli/preview');
  expect(page.status).toBe(200);
});
