import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /docs/cli/generate/middleware', async () => {
  const page = await visit('/docs/cli/generate/middleware');
  expect(page.status).toBe(200);
});
