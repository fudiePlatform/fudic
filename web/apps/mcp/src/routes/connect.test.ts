import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/connect', async () => {
  const page = await visit('/en/connect');
  expect(page.status).toBe(200);
});
