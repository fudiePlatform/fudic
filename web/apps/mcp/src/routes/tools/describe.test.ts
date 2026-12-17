import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/describe', async () => {
  const page = await visit('/en/tools/describe');
  expect(page.status).toBe(200);
});
