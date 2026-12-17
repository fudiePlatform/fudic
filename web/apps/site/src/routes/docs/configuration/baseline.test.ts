import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/configuration/baseline', async () => {
  const page = await visit('/en/docs/configuration/baseline');
  expect(page.status).toBe(200);
});
