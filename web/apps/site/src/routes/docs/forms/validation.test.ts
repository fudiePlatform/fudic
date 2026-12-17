import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/forms/validation', async () => {
  const page = await visit('/en/docs/forms/validation');
  expect(page.status).toBe(200);
});
