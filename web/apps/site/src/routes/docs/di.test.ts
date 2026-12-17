import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/di', async () => {
  const page = await visit('/en/docs/di');
  expect(page.status).toBe(200);
});
