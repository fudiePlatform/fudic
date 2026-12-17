import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/server', async () => {
  const page = await visit('/en/docs/server');
  expect(page.status).toBe(200);
});
