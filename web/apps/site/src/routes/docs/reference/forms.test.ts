import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/reference/forms', async () => {
  const page = await visit('/en/docs/reference/forms');
  expect(page.status).toBe(200);
});
