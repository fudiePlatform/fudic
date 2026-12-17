import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/template-syntax/ref-and-raw', async () => {
  const page = await visit('/en/docs/template-syntax/ref-and-raw');
  expect(page.status).toBe(200);
});
