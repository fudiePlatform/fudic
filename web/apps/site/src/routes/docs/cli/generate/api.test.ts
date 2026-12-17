import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/generate/api', async () => {
  const page = await visit('/en/docs/cli/generate/api');
  expect(page.status).toBe(200);
});
