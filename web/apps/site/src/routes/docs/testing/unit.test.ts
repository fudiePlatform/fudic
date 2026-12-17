import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/testing/unit', async () => {
  const page = await visit('/en/docs/testing/unit');
  expect(page.status).toBe(200);
});
