import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/template-syntax/components', async () => {
  const page = await visit('/en/docs/template-syntax/components');
  expect(page.status).toBe(200);
});
