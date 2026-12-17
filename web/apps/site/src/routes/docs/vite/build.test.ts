import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/vite/build', async () => {
  const page = await visit('/en/docs/vite/build');
  expect(page.status).toBe(200);
});
