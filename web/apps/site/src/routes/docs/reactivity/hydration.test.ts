import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/reactivity/hydration', async () => {
  const page = await visit('/en/docs/reactivity/hydration');
  expect(page.status).toBe(200);
});
