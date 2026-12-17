import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/fudic', async () => {
  const page = await visit('/en/fudic');
  expect(page.status).toBe(200);
});
