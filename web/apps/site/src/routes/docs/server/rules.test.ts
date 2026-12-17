import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/server/rules', async () => {
  const page = await visit('/en/docs/server/rules');
  expect(page.status).toBe(200);
});
