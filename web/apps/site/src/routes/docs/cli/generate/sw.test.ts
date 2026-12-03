import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /docs/cli/generate/sw', async () => {
  const page = await visit('/docs/cli/generate/sw');
  expect(page.status).toBe(200);
});
