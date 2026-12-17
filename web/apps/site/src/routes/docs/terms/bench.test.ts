import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/terms/bench', async () => {
  const page = await visit('/en/docs/terms/bench');
  expect(page.status).toBe(200);
});
