import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/configuration/fields', async () => {
  const page = await visit('/en/docs/configuration/fields');
  expect(page.status).toBe(200);
});
