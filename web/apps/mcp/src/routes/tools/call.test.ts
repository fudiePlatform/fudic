import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/call', async () => {
  const page = await visit('/en/tools/call');
  expect(page.status).toBe(200);
});
