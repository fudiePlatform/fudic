import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/status', async () => {
  const page = await visit('/en/tools/status');
  expect(page.status).toBe(200);
});
