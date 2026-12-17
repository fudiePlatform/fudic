import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/generate/form', async () => {
  const page = await visit('/en/docs/cli/generate/form');
  expect(page.status).toBe(200);
});
