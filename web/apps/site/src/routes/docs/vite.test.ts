import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/vite', async () => {
  const page = await visit('/en/docs/vite');
  expect(page.status).toBe(200);
});
