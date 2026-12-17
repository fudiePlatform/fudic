import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/reference/dom', async () => {
  const page = await visit('/en/docs/reference/dom');
  expect(page.status).toBe(200);
});
