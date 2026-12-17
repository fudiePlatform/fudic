import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/coming-from/vue', async () => {
  const page = await visit('/en/docs/coming-from/vue');
  expect(page.status).toBe(200);
});
