import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/record', async () => {
  const page = await visit('/en/tools/record');
  expect(page.status).toBe(200);
});
