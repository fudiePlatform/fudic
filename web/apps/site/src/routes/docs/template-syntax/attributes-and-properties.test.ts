import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/template-syntax/attributes-and-properties', async () => {
  const page = await visit('/en/docs/template-syntax/attributes-and-properties');
  expect(page.status).toBe(200);
});
