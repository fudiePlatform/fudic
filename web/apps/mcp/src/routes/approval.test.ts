import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/approval', async () => {
  const page = await visit('/en/approval');
  expect(page.status).toBe(200);
});
