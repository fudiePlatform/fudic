import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/forms', async () => {
  const page = await visit('/en/docs/forms');
  expect(page.status).toBe(200);
});
