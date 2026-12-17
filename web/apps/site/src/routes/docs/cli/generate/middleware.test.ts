import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/generate/middleware', async () => {
  const page = await visit('/en/docs/cli/generate/middleware');
  expect(page.status).toBe(200);
});
