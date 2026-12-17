import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/generate/service', async () => {
  const page = await visit('/en/docs/cli/generate/service');
  expect(page.status).toBe(200);
});
