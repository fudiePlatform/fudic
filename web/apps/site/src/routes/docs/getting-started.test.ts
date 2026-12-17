import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/getting-started', async () => {
  const page = await visit('/en/docs/getting-started');
  expect(page.status).toBe(200);
});
