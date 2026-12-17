import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/di/providers', async () => {
  const page = await visit('/en/docs/di/providers');
  expect(page.status).toBe(200);
});
