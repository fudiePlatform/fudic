import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/editors/reference', async () => {
  const page = await visit('/en/docs/editors/reference');
  expect(page.status).toBe(200);
});
