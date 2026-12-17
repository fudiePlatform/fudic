import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/vite/dev', async () => {
  const page = await visit('/en/docs/vite/dev');
  expect(page.status).toBe(200);
});
