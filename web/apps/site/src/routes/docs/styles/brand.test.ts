import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /docs/styles/brand', async () => {
  const page = await visit('/docs/styles/brand');
  expect(page.status).toBe(200);
});
