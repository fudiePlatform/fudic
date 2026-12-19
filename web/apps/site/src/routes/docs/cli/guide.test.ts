import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /docs/cli/guide', async () => {
  const page = await visit('/docs/cli/guide');
  expect(page.status).toBe(200);
});
