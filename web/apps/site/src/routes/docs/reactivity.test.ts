import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/reactivity', async () => {
  const page = await visit('/en/docs/reactivity');
  expect(page.status).toBe(200);
});
