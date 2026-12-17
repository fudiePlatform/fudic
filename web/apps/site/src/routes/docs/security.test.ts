import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/security', async () => {
  const page = await visit('/en/docs/security');
  expect(page.status).toBe(200);
});
