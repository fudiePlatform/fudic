import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/template-syntax/expressions', async () => {
  const page = await visit('/en/docs/template-syntax/expressions');
  expect(page.status).toBe(200);
});
