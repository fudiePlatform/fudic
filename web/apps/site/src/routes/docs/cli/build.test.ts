import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /docs/cli/build', async () => {
  const page = await visit('/docs/cli/build');
  expect(page.status).toBe(200);
});
