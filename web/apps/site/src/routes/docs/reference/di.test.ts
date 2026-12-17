import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/reference/di', async () => {
  const page = await visit('/en/docs/reference/di');
  expect(page.status).toBe(200);
});
