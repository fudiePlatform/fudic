import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/fmt', async () => {
  const page = await visit('/en/docs/cli/fmt');
  expect(page.status).toBe(200);
});
