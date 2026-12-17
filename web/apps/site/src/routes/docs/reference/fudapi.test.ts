import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/reference/fudapi', async () => {
  const page = await visit('/en/docs/reference/fudapi');
  expect(page.status).toBe(200);
});
