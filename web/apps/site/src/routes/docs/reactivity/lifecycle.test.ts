import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/reactivity/lifecycle', async () => {
  const page = await visit('/en/docs/reactivity/lifecycle');
  expect(page.status).toBe(200);
});
