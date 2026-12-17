import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/testing', async () => {
  const page = await visit('/en/docs/testing');
  expect(page.status).toBe(200);
});
