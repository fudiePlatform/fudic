import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/forms/submitting', async () => {
  const page = await visit('/en/docs/forms/submitting');
  expect(page.status).toBe(200);
});
