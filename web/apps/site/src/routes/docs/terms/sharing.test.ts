import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/terms/sharing', async () => {
  const page = await visit('/en/docs/terms/sharing');
  expect(page.status).toBe(200);
});
