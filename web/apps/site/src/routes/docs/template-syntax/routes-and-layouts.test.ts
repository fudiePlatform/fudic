import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/template-syntax/routes-and-layouts', async () => {
  const page = await visit('/en/docs/template-syntax/routes-and-layouts');
  expect(page.status).toBe(200);
});
