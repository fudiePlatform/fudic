import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/test', async () => {
  const page = await visit('/en/tools/test');
  expect(page.status).toBe(200);
});
