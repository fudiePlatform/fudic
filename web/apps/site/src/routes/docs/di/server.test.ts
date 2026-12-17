import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/di/server', async () => {
  const page = await visit('/en/docs/di/server');
  expect(page.status).toBe(200);
});
