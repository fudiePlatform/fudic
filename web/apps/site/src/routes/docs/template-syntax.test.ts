import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/template-syntax', async () => {
  const page = await visit('/en/docs/template-syntax');
  expect(page.status).toBe(200);
});
