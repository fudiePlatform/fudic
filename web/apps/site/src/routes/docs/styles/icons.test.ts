import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /docs/styles/icons', async () => {
  const page = await visit('/docs/styles/icons');
  expect(page.status).toBe(200);
});
