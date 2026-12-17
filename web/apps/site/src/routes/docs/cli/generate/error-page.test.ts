import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/generate/error-page', async () => {
  const page = await visit('/en/docs/cli/generate/error-page');
  expect(page.status).toBe(200);
});
